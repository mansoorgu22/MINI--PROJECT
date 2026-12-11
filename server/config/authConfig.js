const crypto = require("crypto");

let ephemeralFallbackSecret = null;

function getJwtSecret() {
    const envSecret = (process.env.JWT_SECRET || "").trim();
    if (envSecret && envSecret !== "your_jwt_secret_key_here" && envSecret.length >= 24) {
        return envSecret;
    }
    if (!ephemeralFallbackSecret) {
        ephemeralFallbackSecret = crypto.randomBytes(48).toString("hex");
        console.warn("[Security Warning] JWT_SECRET missing or placeholder in .env; generated ephemeral runtime secret.");
    }
    return ephemeralFallbackSecret;
}

const COOKIE_NAME = "erp_session";

function isHttpsRequest(req) {
    if (process.env.NODE_ENV === "production") return true;
    if (!req) return false;
    if (req.secure) return true;
    const forwardedProto = String((req.headers && req.headers["x-forwarded-proto"]) || "").toLowerCase();
    if (forwardedProto.includes("https")) return true;
    const origin = String((req.headers && req.headers.origin) || "").toLowerCase();
    return origin.startsWith("https://");
}

function isCrossSiteRequest(req) {
    if (!req || !req.headers || !req.headers.origin) return false;
    try {
        const originHost = new URL(req.headers.origin).host.toLowerCase();
        const requestHost = String(req.headers["x-forwarded-host"] || req.headers.host || "").split(",")[0].trim().toLowerCase();
        return Boolean(originHost && requestHost && originHost !== requestHost);
    } catch (e) {
        return false;
    }
}

function getCookieOptions(rememberMe, req) {
    const secure = isHttpsRequest(req);
    const crossSite = isCrossSiteRequest(req);
    const opts = {
        httpOnly: true,
        secure: crossSite && secure ? true : secure,
        sameSite: crossSite && secure ? "none" : "lax",
        path: "/"
    };
    if (rememberMe) {
        opts.maxAge = 7 * 24 * 60 * 60 * 1000; // 7 days
    }
    return opts;
}

function getClearCookieOptions(req) {
    const secure = isHttpsRequest(req);
    const crossSite = isCrossSiteRequest(req);
    return {
        httpOnly: true,
        secure: crossSite && secure ? true : secure,
        sameSite: crossSite && secure ? "none" : "lax",
        path: "/"
    };
}

function getSmtpKey() {
    return crypto.createHash("sha256").update(getJwtSecret()).digest();
}

function encryptSmtpSecret(plainText) {
    if (!plainText) return "";
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv("aes-256-gcm", getSmtpKey(), iv);
    const enc = Buffer.concat([cipher.update(String(plainText), "utf8"), cipher.final()]);
    const tag = cipher.getAuthTag();
    return `${iv.toString("hex")}:${tag.toString("hex")}:${enc.toString("hex")}`;
}

function decryptSmtpSecret(payload) {
    if (!payload || typeof payload !== "string") return "";
    const parts = payload.split(":");
    if (parts.length !== 3) return "";
    try {
        const iv = Buffer.from(parts[0], "hex");
        const tag = Buffer.from(parts[1], "hex");
        const enc = Buffer.from(parts[2], "hex");
        const decipher = crypto.createDecipheriv("aes-256-gcm", getSmtpKey(), iv);
        decipher.setAuthTag(tag);
        return Buffer.concat([decipher.update(enc), decipher.final()]).toString("utf8");
    } catch (e) {
        return "";
    }
}

const PLACEHOLDER_VALUES = new Set([
    "smtp.example.com",
    "noreply@example.com",
    "your-email@gmail.com",
    "your_smtp_password",
    "your_16_char_google_app_password"
]);

function readEnvStr(...keys) {
    for (const k of keys) {
        const val = process.env[k];
        if (typeof val === "string" && val.trim()) {
            return val.trim();
        }
    }
    return "";
}

function normalizeSmtpPassword(host, rawPass) {
    const pass = typeof rawPass === "string" ? rawPass.trim() : "";
    if (!pass) return "";
    // Google App Passwords are often copied as 4 space-separated 4-char blocks
    if (String(host || "").toLowerCase().includes("gmail.com") && /^[a-z0-9]{4}(?:\s+[a-z0-9]{4}){3}$/i.test(pass)) {
        return pass.replace(/\s+/g, "");
    }
    return pass;
}

function readEnvSmtpConfig() {
    const host = readEnvStr("SMTP_HOST", "EMAIL_HOST", "MAIL_HOST");
    const portRaw = readEnvStr("SMTP_PORT", "EMAIL_PORT", "MAIL_PORT") || "587";
    const secureRaw = readEnvStr("SMTP_SECURE", "EMAIL_SECURE");
    const user = readEnvStr("SMTP_USER", "EMAIL_USER", "MAIL_USER");
    const rawPass = readEnvStr("SMTP_PASS", "SMTP_PASSWORD", "EMAIL_PASS", "EMAIL_PASSWORD", "MAIL_PASS");
    const from = readEnvStr("SMTP_FROM", "EMAIL_FROM", "MAIL_FROM") || user;

    if (!host || !user || !rawPass) return null;
    if (
        PLACEHOLDER_VALUES.has(host.toLowerCase()) ||
        PLACEHOLDER_VALUES.has(user.toLowerCase()) ||
        PLACEHOLDER_VALUES.has(rawPass.toLowerCase())
    ) {
        return null;
    }

    const port = Number(portRaw);
    if (!Number.isInteger(port) || port < 1 || port > 65535) return null;

    const pass = normalizeSmtpPassword(host, rawPass);
    if (!pass) return null;

    const secure = secureRaw
        ? secureRaw.toLowerCase() === "true"
        : port === 465;

    return {
        configured: true,
        source: "env",
        host,
        port,
        secure,
        user,
        pass,
        from: from || user
    };
}

function isEmailConfigured() {
    return Boolean(readEnvSmtpConfig());
}

// Resolve effective SMTP config from environment variables first, then MongoDB Setting
async function getEffectiveSmtpConfig() {
    const envCfg = readEnvSmtpConfig();
    if (envCfg) return envCfg;

    try {
        const Setting = require("../models/Setting");
        const doc = await Setting.findOne();
        if (doc && doc.smtpHost && doc.smtpUser && doc.smtpPassEncrypted) {
            const rawPass = decryptSmtpSecret(doc.smtpPassEncrypted);
            const pass = normalizeSmtpPassword(doc.smtpHost, rawPass);
            const port = Number(doc.smtpPort || 587);
            if (pass && Number.isInteger(port) && port >= 1 && port <= 65535) {
                return {
                    configured: true,
                    source: "db",
                    host: String(doc.smtpHost).trim(),
                    port,
                    secure: Boolean(doc.smtpSecure) || port === 465,
                    user: String(doc.smtpUser).trim(),
                    pass,
                    from: String(doc.smtpFrom || doc.smtpUser).trim()
                };
            }
        }
    } catch (err) {
        console.warn("[AuthConfig] Failed reading DB SMTP config:", err.message);
    }

    return {
        configured: false,
        source: "none",
        host: "",
        port: 587,
        secure: false,
        user: "",
        pass: "",
        from: ""
    };
}

module.exports = {
    getJwtSecret,
    COOKIE_NAME,
    RESET_COOKIE_NAME: "erp_pw_reset",
    getCookieOptions,
    getClearCookieOptions,
    isEmailConfigured,
    getEffectiveSmtpConfig,
    encryptSmtpSecret,
    decryptSmtpSecret,
    normalizeSmtpPassword,
    SESSION_SHORT_TTL: process.env.JWT_SHORT_EXPIRES_IN || "12h",
    SESSION_REMEMBER_TTL: process.env.JWT_EXPIRES_IN || "7d",
    OTP_TTL_MS: 5 * 60 * 1000, // 5 minutes
    OTP_COOLDOWN_MS: 60 * 1000, // 60 seconds
    OTP_MAX_ATTEMPTS: 5,
    RESET_SESSION_TTL_MS: 10 * 60 * 1000 // 10 minutes after OTP verification
};
