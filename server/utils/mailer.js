const net = require("net");
const tls = require("tls");
const crypto = require("crypto");
const { getEffectiveSmtpConfig, isEmailConfigured } = require("../config/authConfig");

// Line reader for stateful SMTP command/response exchange
function createSmtpLineReader(socket) {
    let buffer = "";
    const queue = [];
    const waiters = [];

    function flush() {
        while (waiters.length > 0 && queue.length > 0) {
            const waiter = waiters.shift();
            waiter.resolve(queue.shift());
        }
    }

    socket.on("data", (chunk) => {
        buffer += chunk.toString("utf8");
        let idx;
        while ((idx = buffer.indexOf("\n")) !== -1) {
            const line = buffer.slice(0, idx).replace(/\r$/, "");
            buffer = buffer.slice(idx + 1);
            if (line.length > 0) {
                queue.push(line);
            }
        }
        flush();
    });

    function onCloseOrErr(err) {
        while (waiters.length > 0) {
            const waiter = waiters.shift();
            waiter.reject(err || new Error("SMTP connection closed unexpectedly."));
        }
    }

    socket.on("error", onCloseOrErr);
    socket.on("close", () => onCloseOrErr(new Error("SMTP socket closed.")));

    async function readLine() {
        if (queue.length > 0) return queue.shift();
        return new Promise((resolve, reject) => {
            waiters.push({ resolve, reject });
        });
    }

    async function readResponse() {
        const lines = [];
        let code = 0;
        while (true) {
            const line = await readLine();
            lines.push(line);
            const m = line.match(/^(\d{3})([ -])(.*)$/);
            if (m) {
                code = Number(m[1]);
                if (m[2] === " ") break;
            } else {
                break;
            }
        }
        return { code, lines, text: lines.join("\n") };
    }

    return { readResponse };
}

function escapeHtml(str) {
    return String(str == null ? "" : str)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
}

function cleanHeaderValue(val) {
    return String(val || "").replace(/[\r\n]+/g, " ").trim();
}

// Open authenticated SMTP session (supports port 465 implicit TLS and port 587 STARTTLS)
async function openAuthenticatedSmtpSession(cfg) {
    const port = Number(cfg.port || 587);
    const useImplicitTls = Boolean(cfg.secure) || port === 465;

    let socket = await new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
            reject(new Error(`SMTP connection timed out (${cfg.host}:${port}).`));
        }, 15000);

        const s = useImplicitTls
            ? tls.connect({ host: cfg.host, port, servername: cfg.host }, () => {
                clearTimeout(timer);
                resolve(s);
            })
            : net.connect({ host: cfg.host, port }, () => {
                clearTimeout(timer);
                resolve(s);
            });

        s.once("error", (err) => {
            clearTimeout(timer);
            reject(err);
        });
    });

    socket.setTimeout(15000, () => {
        socket.destroy(new Error("SMTP socket timed out."));
    });

    let reader = createSmtpLineReader(socket);

    const cmd = async (line, expectedCodes) => {
        if (line !== null) {
            socket.write(line + "\r\n", "utf8");
        }
        const res = await reader.readResponse();
        if (!expectedCodes.includes(res.code)) {
            throw new Error(`SMTP error (${res.code}): ${res.text}`);
        }
        return res;
    };

    try {
        await cmd(null, [220]);
        let ehloRes = await cmd("EHLO ai-centre-monitor.local", [250]);

        if (!useImplicitTls && /STARTTLS/i.test(ehloRes.text)) {
            await cmd("STARTTLS", [220]);
            socket.removeAllListeners("data");
            socket.removeAllListeners("error");
            socket.removeAllListeners("close");

            socket = await new Promise((resolve, reject) => {
                const tlsSock = tls.connect({ socket, servername: cfg.host }, () => resolve(tlsSock));
                tlsSock.once("error", reject);
            });
            socket.setTimeout(15000, () => {
                socket.destroy(new Error("SMTP TLS socket timed out."));
            });
            reader = createSmtpLineReader(socket);
            ehloRes = await cmd("EHLO ai-centre-monitor.local", [250]);
        }

        if (/AUTH/i.test(ehloRes.text) && cfg.user && cfg.pass) {
            if (/\bLOGIN\b/i.test(ehloRes.text)) {
                await cmd("AUTH LOGIN", [334]);
                await cmd(Buffer.from(cfg.user, "utf8").toString("base64"), [334]);
                await cmd(Buffer.from(cfg.pass, "utf8").toString("base64"), [235]);
            } else {
                const token = Buffer.from(`\u0000${cfg.user}\u0000${cfg.pass}`, "utf8").toString("base64");
                await cmd(`AUTH PLAIN ${token}`, [235]);
            }
        }

        return { socket, reader, cmd };
    } catch (err) {
        try { socket.destroy(); } catch (e) {}
        throw err;
    }
}

async function sendViaNativeSmtp(cfg, { to, subject, text, html }) {
    const session = await openAuthenticatedSmtpSession(cfg);
    const { socket, reader, cmd } = session;

    try {
        const fromAddr = cleanHeaderValue(cfg.from || cfg.user).replace(/[<>]/g, "").trim();
        const toAddr = cleanHeaderValue(to).replace(/[<>]/g, "").trim();
        const safeSubject = cleanHeaderValue(subject);

        await cmd(`MAIL FROM:<${fromAddr}>`, [250]);
        await cmd(`RCPT TO:<${toAddr}>`, [250, 251]);
        await cmd("DATA", [354]);

        const msgId = `<${crypto.randomBytes(12).toString("hex")}@aicentremonitor.local>`;
        const dotStuff = (str) => String(str || "").replace(/\r?\n/g, "\r\n").replace(/^\./gm, "..");

        let rawMessage;
        if (html) {
            const boundary = "b_" + crypto.randomBytes(12).toString("hex");
            rawMessage = [
                `From: "AI Centre Monitor" <${fromAddr}>`,
                `To: <${toAddr}>`,
                `Subject: ${safeSubject}`,
                `Date: ${new Date().toUTCString()}`,
                `Message-ID: ${msgId}`,
                `MIME-Version: 1.0`,
                `Content-Type: multipart/alternative; boundary="${boundary}"`,
                ``,
                `--${boundary}`,
                `Content-Type: text/plain; charset=UTF-8`,
                `Content-Transfer-Encoding: 8bit`,
                ``,
                dotStuff(text),
                ``,
                `--${boundary}`,
                `Content-Type: text/html; charset=UTF-8`,
                `Content-Transfer-Encoding: 8bit`,
                ``,
                dotStuff(html),
                ``,
                `--${boundary}--`,
                `.`
            ].join("\r\n");
        } else {
            rawMessage = [
                `From: "AI Centre Monitor" <${fromAddr}>`,
                `To: <${toAddr}>`,
                `Subject: ${safeSubject}`,
                `Date: ${new Date().toUTCString()}`,
                `Message-ID: ${msgId}`,
                `MIME-Version: 1.0`,
                `Content-Type: text/plain; charset=UTF-8`,
                ``,
                dotStuff(text),
                `.`
            ].join("\r\n");
        }

        socket.write(rawMessage + "\r\n", "utf8");
        const dataEnd = await reader.readResponse();
        if (dataEnd.code !== 250) {
            throw new Error(`SMTP DATA rejected (${dataEnd.code}): ${dataEnd.text}`);
        }

        try { await cmd("QUIT", [221, 250]); } catch (e) {}
    } finally {
        try { socket.end(); } catch (e) {}
    }
}

async function verifySmtpConnection(smtpConfig) {
    const cfg = smtpConfig || await getEffectiveSmtpConfig();
    if (!cfg || !cfg.configured) {
        return {
            ok: false,
            configured: false,
            reason: "EMAIL_NOT_CONFIGURED",
            error: "SMTP host, sender email, and password/App Password are not configured in .env or Settings."
        };
    }

    try {
        const nodemailer = require("nodemailer");
        const transporter = nodemailer.createTransport({
            host: cfg.host,
            port: Number(cfg.port || 587),
            secure: Boolean(cfg.secure),
            auth: { user: cfg.user, pass: cfg.pass }
        });
        await transporter.verify();
        return { ok: true, configured: true, source: cfg.source, host: cfg.host, port: cfg.port, transport: "nodemailer" };
    } catch (e) {
        if (e && e.code !== "MODULE_NOT_FOUND") {
            return { ok: false, configured: true, source: cfg.source, host: cfg.host, port: cfg.port, reason: "VERIFY_FAILED", error: e.message };
        }
    }

    try {
        const session = await openAuthenticatedSmtpSession(cfg);
        try { await session.cmd("QUIT", [221, 250]); } catch (e) {}
        try { session.socket.end(); } catch (e) {}
        return { ok: true, configured: true, source: cfg.source, host: cfg.host, port: cfg.port, transport: "native-smtp" };
    } catch (err) {
        return { ok: false, configured: true, source: cfg.source, host: cfg.host, port: cfg.port, reason: "VERIFY_FAILED", error: err.message };
    }
}

async function sendEmail({ to, subject, text, html, smtpConfig }) {
    const cfg = smtpConfig || await getEffectiveSmtpConfig();
    if (!cfg || !cfg.configured || !to) {
        return { sent: false, reason: "EMAIL_NOT_CONFIGURED" };
    }

    try {
        const nodemailer = require("nodemailer");
        const transporter = nodemailer.createTransport({
            host: cfg.host,
            port: Number(cfg.port || 587),
            secure: Boolean(cfg.secure),
            auth: { user: cfg.user, pass: cfg.pass }
        });
        await transporter.sendMail({
            from: `"AI Centre Monitor" <${cfg.from || cfg.user}>`,
            to,
            subject,
            text,
            html
        });
        return { sent: true, transport: "nodemailer" };
    } catch (e) {
        if (e && e.code !== "MODULE_NOT_FOUND") {
            console.error("[Mailer] Nodemailer delivery error:", e.message);
            return { sent: false, reason: "SEND_FAILED", error: e.message };
        }
    }

    try {
        await sendViaNativeSmtp(cfg, { to, subject, text, html });
        return { sent: true, transport: "native-smtp" };
    } catch (err) {
        console.error("[Mailer] SMTP send error:", err.message);
        return { sent: false, reason: "SEND_FAILED", error: err.message };
    }
}

async function sendOtpEmail({ to, name, otp, expiryMinutes = 5, smtpConfig }) {
    const safeName = escapeHtml(name || "User");
    const safeOtp = escapeHtml(otp);
    const subject = "AI Centre Monitor - Password Recovery Verification Code";

    const text = [
        `AI Centre Monitor - Password Recovery`,
        ``,
        `Hello ${name || "User"},`,
        ``,
        `We received a password recovery request for your AI Centre Monitor account.`,
        ``,
        `Your 6-Digit Verification Code: ${otp}`,
        `Expires in: ${expiryMinutes} minutes`,
        ``,
        `Security Notice: Never share this code with anyone. AI Centre Monitor administrators or support staff will never ask you for this code.`,
        ``,
        `If you did not request a password reset, you can safely ignore this email.`,
        `-- AI Centre Monitor Security Team`
    ].join("\n");

    const html = `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Password Recovery Verification</title>
</head>
<body style="margin:0;padding:0;background:#f1f5f9;font-family:Arial,Helvetica,sans-serif;color:#1e293b;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding:24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;background:#ffffff;border-radius:14px;overflow:hidden;border:1px solid #e2e8f0;">
          <tr>
            <td style="background:linear-gradient(135deg,#172554,#2563eb);padding:22px 24px;color:#ffffff;">
              <div style="font-size:18px;font-weight:700;letter-spacing:0.2px;">AI Centre Monitor</div>
              <div style="font-size:12px;opacity:0.88;margin-top:4px;">Password Recovery Verification</div>
            </td>
          </tr>
          <tr>
            <td style="padding:24px;">
              <p style="margin:0 0 12px;font-size:15px;">Hello <strong>${safeName}</strong>,</p>
              <p style="margin:0 0 18px;font-size:14px;line-height:1.6;color:#475569;">
                Use the following 6-digit verification code to verify your email address and reset your password:
              </p>
              <div style="background:#eff6ff;border:1px solid #bfdbfe;border-radius:10px;padding:18px 12px;text-align:center;margin-bottom:18px;">
                <div style="font-size:30px;font-weight:800;letter-spacing:8px;color:#1d4ed8;font-family:'Courier New',monospace;">${safeOtp}</div>
                <div style="font-size:12px;color:#334155;margin-top:8px;">Valid for <strong>${expiryMinutes} minutes</strong> &middot; Single use</div>
              </div>
              <div style="background:#fffbeb;border:1px solid #fde68a;border-radius:8px;padding:10px 12px;margin-bottom:16px;font-size:12.5px;line-height:1.5;color:#92400e;">
                <strong>Do not share this code with anyone.</strong> Administrators and support staff will never ask you for your verification code.
              </div>
              <p style="margin:0;font-size:13px;line-height:1.5;color:#64748b;">
                If you did not request a password reset, you can safely ignore this email. Your password will remain unchanged.
              </p>
            </td>
          </tr>
          <tr>
            <td style="background:#f8fafc;padding:14px 24px;border-top:1px solid #e2e8f0;font-size:11.5px;color:#64748b;text-align:center;">
              &copy; 2026 AI Centre Monitor &middot; Automated Security Notification
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`.trim();

    return sendEmail({ to, subject, text, html, smtpConfig });
}

module.exports = {
    sendEmail,
    sendOtpEmail,
    verifySmtpConnection,
    isEmailConfigured,
    getEffectiveSmtpConfig
};
