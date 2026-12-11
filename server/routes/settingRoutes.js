const express = require("express");
const router = express.Router();
const Setting = require("../models/Setting");
const { requireAuth, requireRoles } = require("../middleware/authMiddleware");
const { getEffectiveSmtpConfig, encryptSmtpSecret, normalizeSmtpPassword } = require("../config/authConfig");
const { sendEmail, verifySmtpConnection } = require("../utils/mailer");

router.use(requireAuth);

function sanitizeSettingForClient(doc) {
    if (!doc) return doc;
    const obj = typeof doc.toObject === "function" ? doc.toObject() : Object.assign({}, doc);
    delete obj.smtpPassEncrypted;
    delete obj.smtpUser;
    delete obj.smtpHost;
    delete obj.smtpPort;
    delete obj.smtpSecure;
    delete obj.smtpFrom;
    return obj;
}

// @route   GET /api/settings
// @desc    Get non-sensitive centre branding/system settings
router.get("/", async (req, res) => {
    try {
        let setting = await Setting.findOne();
        if (!setting) {
            setting = await Setting.create({
                centreName: "AI Training Centre Monitor",
                centreCode: "TC-DEL-95",
                address: "Downtown Campus, Block A, Tech Innovation Zone",
                phone: "+91 98765 01010",
                email: "compliance@aitraininghub.edu"
            });
        }
        return res.status(200).json({ success: true, data: sanitizeSettingForClient(setting) });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
});

// @route   PUT /api/settings
// @desc    Update centre branding settings (never overwrites SMTP secrets)
router.put("/", requireRoles("Super Admin", "Admin"), async (req, res) => {
    try {
        const updateData = Object.assign({}, req.body || {});
        delete updateData._id;
        delete updateData.smtpHost;
        delete updateData.smtpPort;
        delete updateData.smtpSecure;
        delete updateData.smtpUser;
        delete updateData.smtpPass;
        delete updateData.smtpPassEncrypted;
        delete updateData.smtpFrom;

        const setting = await Setting.findOneAndUpdate(
            {},
            { $set: updateData },
            { new: true, upsert: true }
        );

        return res.status(200).json({
            success: true,
            message: "Settings saved to MongoDB",
            data: sanitizeSettingForClient(setting)
        });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
});

// @route   GET /api/settings/email-config
// @desc    Admin-only read of SMTP status & non-secret configuration
router.get("/email-config", requireRoles("Super Admin", "Admin"), async (req, res) => {
    try {
        const eff = await getEffectiveSmtpConfig();
        const doc = await Setting.findOne();
        return res.status(200).json({
            success: true,
            data: {
                configured: eff.configured,
                source: eff.source,
                smtpHost: eff.source === "env" ? eff.host : ((doc && doc.smtpHost) || ""),
                smtpPort: eff.source === "env" ? eff.port : ((doc && doc.smtpPort) || 587),
                smtpSecure: eff.source === "env" ? eff.secure : Boolean(doc && doc.smtpSecure),
                smtpUser: eff.source === "env" ? eff.user : ((doc && doc.smtpUser) || ""),
                smtpFrom: eff.source === "env" ? eff.from : ((doc && doc.smtpFrom) || ""),
                hasPassword: eff.configured || Boolean(doc && doc.smtpPassEncrypted)
            }
        });
    } catch (err) {
        return res.status(500).json({ success: false, message: "Failed to load email config." });
    }
});

// @route   PUT /api/settings/email-config
// @desc    Admin-only save SMTP configuration in MongoDB (password encrypted at rest)
router.put("/email-config", requireRoles("Super Admin", "Admin"), async (req, res) => {
    try {
        const { smtpHost, smtpPort, smtpSecure, smtpUser, smtpPass, smtpFrom } = req.body || {};
        const host = typeof smtpHost === "string" ? smtpHost.trim() : "";
        const user = typeof smtpUser === "string" ? smtpUser.trim() : "";
        const port = Number(smtpPort || 587);
        const from = typeof smtpFrom === "string" ? smtpFrom.trim() : user;

        if (!host || !user || !port) {
            return res.status(400).json({
                success: false,
                message: "SMTP host, port, and sender username/email are required."
            });
        }

        const existing = await Setting.findOne();
        const rawPass = typeof smtpPass === "string" ? smtpPass : "";
        if (!rawPass && (!existing || !existing.smtpPassEncrypted)) {
            return res.status(400).json({
                success: false,
                message: "SMTP password / App Password is required for initial setup."
            });
        }

        const updateFields = {
            smtpHost: host,
            smtpPort: port,
            smtpSecure: Boolean(smtpSecure) || port === 465,
            smtpUser: user,
            smtpFrom: from || user
        };
        const candidatePass = normalizeSmtpPassword(host, rawPass);
        if (candidatePass) {
            // Verify live SMTP connection & authentication before persisting credentials
            const verifyRes = await verifySmtpConnection({
                configured: true,
                source: "db",
                host,
                port,
                secure: updateFields.smtpSecure,
                user,
                pass: candidatePass,
                from: updateFields.smtpFrom
            });
            if (!verifyRes.ok) {
                return res.status(400).json({
                    success: false,
                    message: "SMTP connection or authentication failed: " + (verifyRes.error || "Check host, port, and App Password.")
                });
            }
            updateFields.smtpPassEncrypted = encryptSmtpSecret(candidatePass);
        }

        await Setting.findOneAndUpdate({}, { $set: updateFields }, { new: true, upsert: true });

        return res.status(200).json({
            success: true,
            message: "SMTP connection verified and email delivery settings saved securely."
        });
    } catch (err) {
        return res.status(500).json({ success: false, message: "Error saving email settings: " + err.message });
    }
});

// @route   POST /api/settings/test-email
// @desc    Admin-only send test email to verify SMTP delivery end-to-end
router.post("/test-email", requireRoles("Super Admin", "Admin"), async (req, res) => {
    try {
        const to = String((req.body && req.body.to) || req.user.email || "").trim();
        if (!to || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
            return res.status(400).json({
                success: false,
                message: "Please provide a valid recipient email address for the test email."
            });
        }

        const eff = await getEffectiveSmtpConfig();
        if (!eff.configured) {
            return res.status(400).json({
                success: false,
                message: "SMTP email is not configured yet. Save SMTP host, email, and password first."
            });
        }

        const result = await sendEmail({
            to,
            smtpConfig: eff,
            subject: "AI Centre Monitor - Test Email Delivery",
            text: `Hello,\n\nThis is a live test email from your AI Centre Monitor platform confirming that password-recovery email delivery is working cleanly.\n\nTimestamp: ${new Date().toISOString()}`
        });

        if (!result.sent) {
            return res.status(502).json({
                success: false,
                message: "SMTP delivery failed: " + (result.error || result.reason || "Check host, port, and App Password.")
            });
        }

        return res.status(200).json({
            success: true,
            message: `Test email sent successfully to ${to} (${result.transport}).`
        });
    } catch (err) {
        return res.status(500).json({ success: false, message: "Test email error: " + err.message });
    }
});

module.exports = router;
