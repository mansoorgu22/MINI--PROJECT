const express = require("express");
const crypto = require("crypto");
const jwt = require("jsonwebtoken");
const bcrypt = require("bcryptjs");
const router = express.Router();

const User = require("../models/User");
const {
    getJwtSecret,
    COOKIE_NAME,
    RESET_COOKIE_NAME,
    getCookieOptions,
    getClearCookieOptions,
    getEffectiveSmtpConfig,
    SESSION_SHORT_TTL,
    SESSION_REMEMBER_TTL,
    OTP_TTL_MS,
    OTP_COOLDOWN_MS,
    OTP_MAX_ATTEMPTS,
    RESET_SESSION_TTL_MS
} = require("../config/authConfig");
const {
    VALID_ROLES,
    getDefaultRouteForRole,
    getPermissionsForRole,
    getAllowedPagesForRole
} = require("../config/rbac");
const {
    requireAuth,
    requireRoles,
    resolveAuthenticatedUser,
    createRateLimiter
} = require("../middleware/authMiddleware");
const { sendOtpEmail } = require("../utils/mailer");

// Precomputed dummy bcrypt hash for timing-safe unknown user rejection
const DUMMY_BCRYPT_HASH = "$2a$10$CwTycUXWue0Thq9StjUM0uJ8l4aA8o4c6o2qG4aN6g9sB6q0qG4aK";

// ---------- Input Validation & Crypto Helpers ----------
function cleanStr(val) {
    return typeof val === "string" ? val.trim() : "";
}

function sanitizeIdentifier(val) {
    return cleanStr(val).toLowerCase();
}

function isValidUsername(u) {
    return /^[a-z0-9._-]{3,50}$/.test(u);
}

function isValidEmail(e) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
}

function normalizePhoneDigits(val) {
    return cleanStr(val).replace(/\D/g, "");
}

function maskContactDisplay(contact, channel) {
    const str = String(contact || "");
    if (channel === "email" && str.includes("@")) {
        const [local, domain] = str.split("@");
        if (local.length <= 2) return local[0] + "***@" + domain;
        return local.slice(0, 2) + "***" + local.slice(-1) + "@" + domain;
    }
    const digits = str.replace(/\D/g, "");
    if (digits.length >= 6) {
        return "*".repeat(digits.length - 4) + digits.slice(-4);
    }
    return str;
}

async function findUserByEmailOrMobile(rawInput) {
    const raw = cleanStr(rawInput);
    if (!raw) {
        return { error: "Please enter your registered email address or mobile number." };
    }

    if (raw.includes("@")) {
        const email = raw.toLowerCase();
        if (!isValidEmail(email)) {
            return { error: "Please enter a valid email address or mobile number." };
        }
        const user = await User.findOne({ email });
        return { user, channel: "email", normalizedContact: email };
    }

    const digits = normalizePhoneDigits(raw);
    if (digits.length < 10 || digits.length > 15) {
        return { error: "Please enter a valid registered email address or mobile number (10-15 digits)." };
    }

    // Check exact stored phone string first, then normalized digits match
    let user = await User.findOne({ phone: raw });
    if (!user) {
        const withPhone = await User.find({ phone: { $exists: true, $ne: "" } });
        const exactDigitMatches = withPhone.filter((u) => normalizePhoneDigits(u.phone) === digits);
        if (exactDigitMatches.length === 1) {
            user = exactDigitMatches[0];
        } else if (exactDigitMatches.length === 0) {
            const last10Matches = withPhone.filter((u) => {
                const uDigits = normalizePhoneDigits(u.phone);
                return uDigits.length >= 10 && uDigits.slice(-10) === digits.slice(-10);
            });
            if (last10Matches.length === 1) {
                user = last10Matches[0];
            }
        }
    }

    return { user, channel: "mobile", normalizedContact: digits };
}

function validatePasswordStrength(pw) {
    if (typeof pw !== "string" || pw.length < 8 || pw.length > 128) {
        return "Password must be between 8 and 128 characters.";
    }
    if (!/[a-zA-Z]/.test(pw) || !/[0-9]/.test(pw)) {
        return "Password must contain at least one letter and one number.";
    }
    return null;
}

function sha256Hex(raw) {
    return crypto.createHash("sha256").update(String(raw)).digest("hex");
}

function hmacOtpHex(userId, otp) {
    return crypto
        .createHmac("sha256", getJwtSecret())
        .update(String(userId) + ":" + String(otp))
        .digest("hex");
}

function timingSafeHexEqual(hexA, hexB) {
    if (!hexA || !hexB || hexA.length !== hexB.length) return false;
    return crypto.timingSafeEqual(Buffer.from(hexA, "hex"), Buffer.from(hexB, "hex"));
}

function signSessionToken(user, rememberMe) {
    return jwt.sign(
        {
            id: String(user._id),
            userId: user.userId || String(user._id),
            username: user.username,
            role: user.role,
            tv: typeof user.tokenVersion === "number" ? user.tokenVersion : 0
        },
        getJwtSecret(),
        { expiresIn: rememberMe ? SESSION_REMEMBER_TTL : SESSION_SHORT_TTL }
    );
}

function buildAuthPayload(user) {
    return {
        user: {
            id: String(user._id),
            userId: user.userId || String(user._id),
            username: user.username,
            name: user.name,
            email: user.email,
            phone: user.phone || "",
            role: user.role,
            status: user.status || (user.active ? "Active" : "Inactive"),
            active: user.active !== false,
            centreId: user.centreId || "C001",
            lastLogin: user.lastLogin
        },
        redirectTo: getDefaultRouteForRole(user.role),
        permissions: getPermissionsForRole(user.role),
        allowedPages: getAllowedPagesForRole(user.role)
    };
}

function getClientIp(req) {
    return (
        req.ip ||
        (req.headers && req.headers["x-forwarded-for"]) ||
        req.socket?.remoteAddress ||
        "unknown"
    )
        .toString()
        .split(",")[0]
        .trim();
}

// Rate Limiters
const loginAccountLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    maxAttempts: 5,
    keyGenerator: (req) => getClientIp(req) + "::" + sanitizeIdentifier(req.body && (req.body.username || req.body.identifier)),
    message: "Too many failed login attempts for this account. Please wait 15 minutes before trying again."
});

const loginIpLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    maxAttempts: 25,
    keyGenerator: (req) => "ip::" + getClientIp(req),
    message: "Too many login requests from your IP address. Please wait before trying again."
});

const otpSendIpLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    maxAttempts: 25,
    keyGenerator: (req) => "otp-send-ip::" + getClientIp(req),
    message: "Too many OTP requests from your IP address. Please wait before trying again."
});

const otpVerifyLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    maxAttempts: 25,
    keyGenerator: (req) => "otp-verify::" + getClientIp(req) + "::" + sanitizeIdentifier(req.body && (req.body.contact || req.body.email || req.body.identifier)),
    message: "Too many OTP verification attempts. Please try again later."
});

// Expose limiter reset helper strictly for test automation if needed
router._resetRateLimiters = () => {
    loginAccountLimiter._clearStore();
    loginIpLimiter._clearStore();
    otpSendIpLimiter._clearStore();
    otpVerifyLimiter._clearStore();
};

// ==========================================================
// PUBLIC SETUP STATUS & FIRST-RUN ADMIN BOOTSTRAP
// ==========================================================

// @route   GET /api/auth/setup-status
// @desc    Check if database has zero users (initial setup needed) and whether email reset is configured
router.get("/setup-status", async (req, res) => {
    try {
        const userCount = await User.countDocuments();
        const smtpCfg = await getEffectiveSmtpConfig();
        return res.status(200).json({
            success: true,
            needsInitialSetup: userCount === 0,
            emailConfigured: smtpCfg.configured
        });
    } catch (err) {
        return res.status(500).json({ success: false, message: "Error checking setup status." });
    }
});

// @route   POST /api/auth/setup-admin
// @desc    Create initial Super Admin ONLY when database has zero user accounts
router.post("/setup-admin", async (req, res) => {
    try {
        const userCount = await User.countDocuments();
        if (userCount > 0) {
            return res.status(403).json({
                success: false,
                message: "Initial setup is locked because user accounts already exist."
            });
        }

        const name = cleanStr(req.body.name);
        const username = sanitizeIdentifier(req.body.username);
        const email = sanitizeIdentifier(req.body.email);
        const password = typeof req.body.password === "string" ? req.body.password : "";

        if (!name || !isValidUsername(username) || !isValidEmail(email)) {
            return res.status(400).json({
                success: false,
                message: "Valid full name, username (3-50 chars: a-z, 0-9, ._-), and email are required."
            });
        }

        const pwErr = validatePasswordStrength(password);
        if (pwErr) {
            return res.status(400).json({ success: false, message: pwErr });
        }

        const adminUser = new User({
            name,
            username,
            email,
            password,
            role: "Super Admin",
            status: "Active",
            active: true
        });
        await adminUser.save();

        return res.status(201).json({
            success: true,
            message: "Initial Super Admin account created in MongoDB. Please sign in.",
            user: adminUser.toJSON()
        });
    } catch (err) {
        if (err && err.code === 11000) {
            return res.status(409).json({ success: false, message: "Username or email already exists." });
        }
        return res.status(500).json({ success: false, message: "Setup error: " + err.message });
    }
});

// ==========================================================
// LOGIN, LOGOUT & SESSION VERIFICATION
// ==========================================================

// @route   POST /api/auth/login
// @desc    Authenticate user via MongoDB + bcrypt and issue HttpOnly session cookie
router.post("/login", loginIpLimiter, loginAccountLimiter, async (req, res) => {
    try {
        const rawIdentifier = req.body && (req.body.username || req.body.email || req.body.identifier);
        const password = req.body && req.body.password;
        const rememberMe = Boolean(req.body && req.body.rememberMe);

        const identifier = sanitizeIdentifier(rawIdentifier);
        if (!identifier || typeof password !== "string" || !password) {
            return res.status(400).json({
                success: false,
                message: "Please enter both username/email and password."
            });
        }

        const user = await User.findOne({
            $or: [{ username: identifier }, { email: identifier }]
        });

        // Constant-time mitigation when account does not exist
        if (!user) {
            await bcrypt.compare(password, DUMMY_BCRYPT_HASH);
            return res.status(401).json({
                success: false,
                message: "Invalid username/email or password."
            });
        }

        const isMatch = await user.matchPassword(password);
        if (!isMatch) {
            return res.status(401).json({
                success: false,
                message: "Invalid username/email or password."
            });
        }

        // Check active account status ONLY after credentials verify (prevents enumeration)
        if (!user.isAccountActive()) {
            return res.status(403).json({
                success: false,
                message: "Your account is inactive or suspended. Contact your Administrator."
            });
        }

        user.lastLogin = new Date();
        await user.save({ validateBeforeSave: false });

        const token = signSessionToken(user, rememberMe);
        res.cookie(COOKIE_NAME, token, getCookieOptions(rememberMe, req));

        return res.status(200).json(Object.assign({
            success: true,
            message: `Login successful! Welcome, ${user.name}.`
        }, buildAuthPayload(user)));
    } catch (err) {
        console.error("[Auth API] Login error:", err);
        return res.status(500).json({
            success: false,
            message: "Authentication service error. Please try again."
        });
    }
});

// @route   POST /api/auth/logout
// @desc    Invalidate current session server-side and clear HttpOnly session cookie
router.post("/logout", async (req, res) => {
    try {
        const resolved = await resolveAuthenticatedUser(req);
        if (resolved && resolved.user) {
            resolved.user.tokenVersion = (resolved.user.tokenVersion || 0) + 1;
            await resolved.user.save({ validateBeforeSave: false });
        }
    } catch (err) {
        console.warn("[Auth API] Logout revoke warning:", err && err.message);
    }

    res.clearCookie(COOKIE_NAME, getClearCookieOptions(req));

    return res.status(200).json({
        success: true,
        message: "Signed out and session invalidated."
    });
});

// @route   GET /api/auth/session
// @desc    Non-erroring session state check for login/shell bootstrap
router.get("/session", async (req, res) => {
    try {
        const smtpCfg = await getEffectiveSmtpConfig();
        const resolved = await resolveAuthenticatedUser(req);
        if (!resolved || resolved.error || !resolved.user) {
            if (resolved && resolved.error) {
                res.clearCookie(COOKIE_NAME, getClearCookieOptions(req));
            }
            return res.status(200).json({
                success: true,
                authenticated: false,
                reason: (resolved && resolved.error) || "UNAUTHENTICATED",
                emailConfigured: smtpCfg.configured
            });
        }

        return res.status(200).json(Object.assign({
            success: true,
            authenticated: true,
            emailConfigured: smtpCfg.configured
        }, buildAuthPayload(resolved.user)));
    } catch (err) {
        return res.status(500).json({ success: false, message: "Session check failed." });
    }
});

// @route   GET /api/auth/me
// @desc    Strictly require authenticated session and return user + RBAC details
router.get("/me", requireAuth, (req, res) => {
    return res.status(200).json(Object.assign({ success: true }, buildAuthPayload(req.user)));
});

// ==========================================================
// SELF-SERVICE PROFILE & PASSWORD CHANGE (NO ROLE ESCALATION)
// ==========================================================

// @route   PUT /api/auth/profile
// @desc    Update own non-privileged profile details (name, email, phone only)
router.put("/profile", requireAuth, async (req, res) => {
    try {
        const name = cleanStr(req.body.name);
        const email = sanitizeIdentifier(req.body.email);
        const phone = cleanStr(req.body.phone);

        if (!name) {
            return res.status(400).json({ success: false, message: "Full name is required." });
        }
        if (email && !isValidEmail(email)) {
            return res.status(400).json({ success: false, message: "Please provide a valid email address." });
        }

        if (email && email !== req.user.email) {
            const dupEmail = await User.findOne({ email, _id: { $ne: req.user._id } });
            if (dupEmail) {
                return res.status(409).json({ success: false, message: "Email address is already in use by another account." });
            }
            req.user.email = email;
        }

        req.user.name = name;
        if (phone !== undefined) req.user.phone = phone;
        await req.user.save();

        return res.status(200).json(Object.assign({
            success: true,
            message: "Profile updated successfully."
        }, buildAuthPayload(req.user)));
    } catch (err) {
        return res.status(500).json({ success: false, message: "Failed to update profile." });
    }
});

// @route   POST /api/auth/change-password
// @desc    Change own password after verifying current password; rotates session token
router.post("/change-password", requireAuth, async (req, res) => {
    try {
        const { currentPassword, newPassword } = req.body || {};
        if (typeof currentPassword !== "string" || !currentPassword) {
            return res.status(400).json({ success: false, message: "Current password is required." });
        }

        const isMatch = await req.user.matchPassword(currentPassword);
        if (!isMatch) {
            return res.status(401).json({ success: false, message: "Current password is incorrect." });
        }

        const pwErr = validatePasswordStrength(newPassword);
        if (pwErr) {
            return res.status(400).json({ success: false, message: pwErr });
        }

        req.user.password = newPassword;
        req.user.tokenVersion = (req.user.tokenVersion || 0) + 1;
        req.user.otpHash = null;
        req.user.otpExpires = null;
        req.user.otpAttempts = 0;
        req.user.otpLastSentAt = null;
        req.user.resetSessionHash = null;
        req.user.resetSessionExpires = null;
        await req.user.save();

        const freshToken = signSessionToken(req.user, false);
        res.cookie(COOKIE_NAME, freshToken, getCookieOptions(false, req));

        return res.status(200).json({
            success: true,
            message: "Password updated successfully. Other sessions have been invalidated."
        });
    } catch (err) {
        return res.status(500).json({ success: false, message: "Failed to change password." });
    }
});

// ==========================================================
// FORGOT PASSWORD & 6-DIGIT OTP VERIFICATION FLOW
// (No external SMTP/SMS service required; DEMO MODE strictly non-production)
// ==========================================================

// @route   POST /api/auth/forgot-password
// @desc    Step 1: Verify existing email/mobile in MongoDB & generate 6-digit OTP (5 min TTL)
router.post("/forgot-password", otpSendIpLimiter, async (req, res) => {
    try {
        const rawContact = req.body && (req.body.contact || req.body.email || req.body.phone || req.body.mobile || req.body.identifier);
        const lookup = await findUserByEmailOrMobile(rawContact);
        if (lookup.error) {
            return res.status(400).json({
                success: false,
                message: lookup.error
            });
        }

        const { user, channel, normalizedContact } = lookup;
        if (!user) {
            return res.status(404).json({
                success: false,
                code: "USER_NOT_FOUND",
                message: "No registered account found with that email address or mobile number."
            });
        }

        if (!user.isAccountActive()) {
            return res.status(403).json({
                success: false,
                code: "ACCOUNT_INACTIVE",
                message: "Your account is inactive or suspended. Contact your System Administrator."
            });
        }

        const now = Date.now();
        const otp = String(crypto.randomInt(100000, 1000000));
        user.otpHash = hmacOtpHex(user._id, otp);
        user.otpExpires = new Date(now + OTP_TTL_MS);
        user.otpAttempts = 0;
        user.otpLastSentAt = new Date(now);
        user.resetSessionHash = null;
        user.resetSessionExpires = null;
        await user.save({ validateBeforeSave: false });

        const smtpCfg = await getEffectiveSmtpConfig();
        const isProduction = String(process.env.NODE_ENV || "").toLowerCase() === "production";
        let emailSent = false;

        if (channel === "email" && smtpCfg.configured) {
            const mailRes = await sendOtpEmail({
                to: user.email,
                name: user.name,
                otp,
                expiryMinutes: 5,
                smtpConfig: smtpCfg
            });
            emailSent = Boolean(mailRes && mailRes.sent);
            if (!emailSent && isProduction) {
                return res.status(502).json({
                    success: false,
                    message: "Failed to deliver verification email: " + ((mailRes && mailRes.error) || "SMTP delivery error.")
                });
            }
        } else if (isProduction && !smtpCfg.configured) {
            return res.status(503).json({
                success: false,
                message: "Email OTP service is not configured. Please ask an Administrator to configure SMTP settings."
            });
        }

        const showDemoOtp = !emailSent && !isProduction;
        const responsePayload = {
            success: true,
            channel,
            maskedContact: maskContactDisplay(normalizedContact, channel),
            expiryMinutes: 5,
            maxAttempts: OTP_MAX_ATTEMPTS,
            cooldownSeconds: 30,
            emailSent,
            demoMode: showDemoOtp,
            message: emailSent
                ? "Verification code sent to your registered email address."
                : "Verification code sent successfully"
        };

        // Never expose OTP in production mode or server logs
        if (showDemoOtp) {
            responsePayload.demoOtp = otp;
        }

        return res.status(200).json(responsePayload);
    } catch (err) {
        console.error("[Auth API] Send OTP error:", err.message);
        return res.status(500).json({ success: false, message: "Unable to process Forgot Password request." });
    }
});

// @route   POST /api/auth/verify-otp
// @desc    Step 2: Verify 6-digit OTP (5 min expiry, max 5 attempts) & issue HttpOnly reset session
router.post("/verify-otp", otpVerifyLimiter, async (req, res) => {
    try {
        const rawContact = req.body && (req.body.contact || req.body.email || req.body.phone || req.body.mobile || req.body.identifier);
        const otp = cleanStr(req.body && req.body.otp);

        const lookup = await findUserByEmailOrMobile(rawContact);
        if (lookup.error || !/^\d{6}$/.test(otp)) {
            return res.status(400).json({
                success: false,
                message: "Please enter your registered email/mobile and a valid 6-digit verification code."
            });
        }

        const { user } = lookup;
        if (!user || !user.isAccountActive() || !user.otpHash || !user.otpExpires) {
            return res.status(400).json({
                success: false,
                code: "INVALID_OTP",
                message: "No active verification code found. Please request a new OTP."
            });
        }

        const now = Date.now();
        if (user.otpExpires.getTime() < now) {
            user.otpHash = null;
            user.otpExpires = null;
            user.otpAttempts = 0;
            user.otpLastSentAt = null;
            await user.save({ validateBeforeSave: false });
            return res.status(400).json({
                success: false,
                code: "OTP_EXPIRED",
                message: "Verification code has expired (5-minute limit). Please request a new OTP."
            });
        }

        if ((user.otpAttempts || 0) >= OTP_MAX_ATTEMPTS) {
            user.otpHash = null;
            user.otpExpires = null;
            user.otpLastSentAt = null;
            await user.save({ validateBeforeSave: false });
            return res.status(429).json({
                success: false,
                code: "OTP_MAX_ATTEMPTS",
                attemptsRemaining: 0,
                message: "Maximum of 5 verification attempts exceeded. Please request a new OTP."
            });
        }

        const expectedHash = hmacOtpHex(user._id, otp);
        const isMatch = timingSafeHexEqual(expectedHash, user.otpHash);

        if (!isMatch) {
            user.otpAttempts = (user.otpAttempts || 0) + 1;
            const remaining = Math.max(0, OTP_MAX_ATTEMPTS - user.otpAttempts);
            if (remaining === 0) {
                user.otpHash = null;
                user.otpExpires = null;
                user.otpLastSentAt = null;
                await user.save({ validateBeforeSave: false });
                return res.status(429).json({
                    success: false,
                    code: "OTP_MAX_ATTEMPTS",
                    attemptsRemaining: 0,
                    message: "Maximum of 5 verification attempts exceeded. This OTP is now invalid — please request a new OTP."
                });
            }

            await user.save({ validateBeforeSave: false });
            return res.status(400).json({
                success: false,
                code: "INVALID_OTP",
                attemptsRemaining: remaining,
                message: `Incorrect OTP. ${remaining} verification attempt(s) remaining.`
            });
        }

        // Valid OTP: consume immediately (single-use) & grant server-side verified reset session
        const rawResetSessionId = crypto.randomBytes(32).toString("hex");
        user.otpHash = null;
        user.otpExpires = null;
        user.otpAttempts = 0;
        user.otpLastSentAt = null;
        user.resetSessionHash = sha256Hex(rawResetSessionId);
        user.resetSessionExpires = new Date(now + RESET_SESSION_TTL_MS);
        await user.save({ validateBeforeSave: false });

        const resetJwt = jwt.sign(
            {
                id: String(user._id),
                sid: rawResetSessionId,
                purpose: "password_reset"
            },
            getJwtSecret(),
            { expiresIn: Math.floor(RESET_SESSION_TTL_MS / 1000) }
        );

        res.cookie(RESET_COOKIE_NAME, resetJwt, Object.assign({}, getClearCookieOptions(req), {
            maxAge: RESET_SESSION_TTL_MS
        }));

        return res.status(200).json({
            success: true,
            verified: true,
            resetSessionToken: resetJwt,
            message: "OTP verified successfully. Please set your new password."
        });
    } catch (err) {
        console.error("[Auth API] Verify OTP error:", err.message);
        return res.status(500).json({ success: false, message: "OTP verification failed. Please try again." });
    }
});

// @route   POST /api/auth/reset-password
// @desc    Step 3: Reset password ONLY after server-side OTP verification
router.post("/reset-password", otpVerifyLimiter, async (req, res) => {
    try {
        const headerToken = req.headers && typeof req.headers["x-reset-session"] === "string"
            ? req.headers["x-reset-session"].trim()
            : "";
        const bodyToken = req.body && typeof req.body.resetSessionToken === "string"
            ? req.body.resetSessionToken.trim()
            : "";
        const cookieToken = req.cookies && req.cookies[RESET_COOKIE_NAME]
            ? String(req.cookies[RESET_COOKIE_NAME]).trim()
            : "";
        const rawResetToken = cookieToken || headerToken || bodyToken;

        if (!rawResetToken) {
            return res.status(401).json({
                success: false,
                code: "OTP_VERIFICATION_REQUIRED",
                message: "OTP verification is required before resetting your password."
            });
        }

        let decoded;
        try {
            decoded = jwt.verify(rawResetToken, getJwtSecret());
        } catch (err) {
            res.clearCookie(RESET_COOKIE_NAME, getClearCookieOptions(req));
            return res.status(401).json({
                success: false,
                code: "RESET_SESSION_EXPIRED",
                message: "Your OTP verification session has expired. Please verify a new OTP."
            });
        }

        if (!decoded || !decoded.id || !decoded.sid || decoded.purpose !== "password_reset") {
            return res.status(401).json({
                success: false,
                code: "INVALID_RESET_SESSION",
                message: "Invalid password reset session."
            });
        }

        const user = await User.findById(decoded.id);
        if (
            !user ||
            !user.isAccountActive() ||
            !user.resetSessionHash ||
            !user.resetSessionExpires ||
            user.resetSessionExpires.getTime() < Date.now() ||
            !timingSafeHexEqual(sha256Hex(decoded.sid), user.resetSessionHash)
        ) {
            res.clearCookie(RESET_COOKIE_NAME, getClearCookieOptions(req));
            return res.status(401).json({
                success: false,
                code: "INVALID_RESET_SESSION",
                message: "Password reset session is invalid or already used. Please verify a new OTP."
            });
        }

        const newPassword = req.body && req.body.newPassword;
        const confirmPassword = req.body && req.body.confirmPassword;

        const pwErr = validatePasswordStrength(newPassword);
        if (pwErr) {
            return res.status(400).json({ success: false, message: pwErr });
        }

        if (confirmPassword !== undefined && newPassword !== confirmPassword) {
            return res.status(400).json({ success: false, message: "New password and confirm password do not match." });
        }

        user.password = newPassword;
        user.otpHash = null;
        user.otpExpires = null;
        user.otpAttempts = 0;
        user.otpLastSentAt = null;
        user.resetSessionHash = null;
        user.resetSessionExpires = null;
        user.tokenVersion = (user.tokenVersion || 0) + 1;
        await user.save();

        res.clearCookie(RESET_COOKIE_NAME, getClearCookieOptions(req));
        res.clearCookie(COOKIE_NAME, getClearCookieOptions(req));

        return res.status(200).json({
            success: true,
            message: "Password reset successful. You can now sign in with your new password."
        });
    } catch (err) {
        console.error("[Auth API] Reset password error:", err.message);
        return res.status(500).json({ success: false, message: "Failed to reset password." });
    }
});

// ==========================================================
// ADMIN-CONTROLLED USER REGISTRATION & MANAGEMENT
// ==========================================================

// @route   GET /api/auth/users
// @desc    Admin-only list of user accounts (never returns hashes or tokens)
router.get("/users", requireAuth, requireRoles("Super Admin", "Admin"), async (req, res) => {
    try {
        const users = await User.find().sort({ createdAt: -1 });
        const safeList = users.map((u) => u.toJSON());
        return res.status(200).json({ success: true, count: safeList.length, data: safeList });
    } catch (err) {
        return res.status(500).json({ success: false, message: "Error loading user accounts." });
    }
});

async function createAccountHandler(req, res) {
    try {
        const name = cleanStr(req.body.name);
        const username = sanitizeIdentifier(req.body.username);
        const email = sanitizeIdentifier(req.body.email);
        const password = typeof req.body.password === "string" ? req.body.password : "";
        const requestedRole = cleanStr(req.body.role) || "Teacher";
        const phone = cleanStr(req.body.phone);
        const centreId = cleanStr(req.body.centreId) || "C001";
        const status = cleanStr(req.body.status) || "Active";

        if (!name || !username || !email || !password) {
            return res.status(400).json({
                success: false,
                message: "Full name, username, email, and password are required."
            });
        }

        if (!isValidUsername(username)) {
            return res.status(400).json({
                success: false,
                message: "Username must be 3-50 characters using letters, numbers, dots, underscores, or hyphens."
            });
        }

        if (!isValidEmail(email)) {
            return res.status(400).json({ success: false, message: "Please enter a valid email address." });
        }

        const pwErr = validatePasswordStrength(password);
        if (pwErr) {
            return res.status(400).json({ success: false, message: pwErr });
        }

        if (!VALID_ROLES.includes(requestedRole)) {
            return res.status(400).json({ success: false, message: "Invalid user role specified." });
        }

        // Prevent privilege escalation: only Super Admin may create another Super Admin
        if (requestedRole === "Super Admin" && req.user.role !== "Super Admin") {
            return res.status(403).json({
                success: false,
                message: "Only a Super Admin can create Super Admin accounts."
            });
        }

        const duplicate = await User.findOne({
            $or: [{ username }, { email }]
        });
        if (duplicate) {
            const conflictField = duplicate.username === username ? "Username" : "Email address";
            return res.status(409).json({
                success: false,
                message: `${conflictField} is already registered.`
            });
        }

        const isActive = status === "Active";
        const newUser = new User({
            name,
            username,
            email,
            password,
            role: requestedRole,
            phone,
            centreId,
            status: ["Active", "Inactive", "Suspended"].includes(status) ? status : "Active",
            active: isActive
        });

        await newUser.save();

        return res.status(201).json({
            success: true,
            message: `User account '${newUser.username}' (${newUser.role}) created in MongoDB.`,
            user: newUser.toJSON()
        });
    } catch (err) {
        if (err && err.code === 11000) {
            return res.status(409).json({ success: false, message: "Duplicate username or email address." });
        }
        console.error("[Auth API] Create user error:", err);
        return res.status(500).json({ success: false, message: "Failed to create user account." });
    }
}

// @route   POST /api/auth/users & /api/auth/register
// @desc    Admin-controlled account registration (requires Admin / Super Admin)
router.post("/users", requireAuth, requireRoles("Super Admin", "Admin"), createAccountHandler);
router.post("/register", requireAuth, requireRoles("Super Admin", "Admin"), createAccountHandler);

// @route   PUT /api/auth/users/:id
// @desc    Admin update user details, role, or status
router.put("/users/:id", requireAuth, requireRoles("Super Admin", "Admin"), async (req, res) => {
    try {
        const target = await User.findById(req.params.id);
        if (!target) {
            return res.status(404).json({ success: false, message: "User account not found." });
        }

        // Only Super Admin may modify a Super Admin account
        if (target.role === "Super Admin" && req.user.role !== "Super Admin") {
            return res.status(403).json({ success: false, message: "Only a Super Admin can modify Super Admin accounts." });
        }

        const isSelf = String(target._id) === String(req.user._id);
        const name = req.body.name !== undefined ? cleanStr(req.body.name) : target.name;
        const email = req.body.email !== undefined ? sanitizeIdentifier(req.body.email) : target.email;
        const phone = req.body.phone !== undefined ? cleanStr(req.body.phone) : target.phone;
        const centreId = req.body.centreId !== undefined ? cleanStr(req.body.centreId) : target.centreId;
        const nextRole = req.body.role !== undefined ? cleanStr(req.body.role) : target.role;

        if (!name) {
            return res.status(400).json({ success: false, message: "Full name cannot be empty." });
        }
        if (email && !isValidEmail(email)) {
            return res.status(400).json({ success: false, message: "Invalid email format." });
        }
        if (email && email !== target.email) {
            const dup = await User.findOne({ email, _id: { $ne: target._id } });
            if (dup) {
                return res.status(409).json({ success: false, message: "Email address is already in use." });
            }
            target.email = email;
        }

        if (!VALID_ROLES.includes(nextRole)) {
            return res.status(400).json({ success: false, message: "Invalid role." });
        }
        if (nextRole === "Super Admin" && req.user.role !== "Super Admin") {
            return res.status(403).json({ success: false, message: "Only a Super Admin can assign the Super Admin role." });
        }
        if (isSelf && nextRole !== target.role) {
            return res.status(400).json({ success: false, message: "You cannot change your own role." });
        }

        let nextStatus = target.status;
        if (req.body.status !== undefined) {
            if (!["Active", "Inactive", "Suspended"].includes(req.body.status)) {
                return res.status(400).json({ success: false, message: "Invalid account status." });
            }
            nextStatus = req.body.status;
        } else if (req.body.active !== undefined) {
            nextStatus = req.body.active ? "Active" : "Inactive";
        }

        if (isSelf && nextStatus !== "Active") {
            return res.status(400).json({ success: false, message: "You cannot deactivate your own active session." });
        }

        // Prevent demoting or deactivating the last active Admin/Super Admin
        const targetWasAdmin = target.role === "Admin" || target.role === "Super Admin";
        const willBeActiveAdmin = (nextRole === "Admin" || nextRole === "Super Admin") && nextStatus === "Active";
        if (targetWasAdmin && !willBeActiveAdmin) {
            const otherActiveAdmins = await User.countDocuments({
                _id: { $ne: target._id },
                role: { $in: ["Admin", "Super Admin"] },
                active: true
            });
            if (otherActiveAdmins === 0) {
                return res.status(400).json({
                    success: false,
                    message: "Cannot demote or deactivate the last active Administrator account."
                });
            }
        }

        const roleOrStatusChanged = (target.role !== nextRole) || (target.status !== nextStatus);
        target.name = name;
        target.phone = phone;
        target.centreId = centreId || "C001";
        target.role = nextRole;
        target.status = nextStatus;
        target.active = nextStatus === "Active";
        if (roleOrStatusChanged) {
            target.tokenVersion = (target.tokenVersion || 0) + 1;
        }

        await target.save();
        return res.status(200).json({
            success: true,
            message: `User '${target.username}' updated successfully.`,
            user: target.toJSON()
        });
    } catch (err) {
        if (err && err.code === 11000) {
            return res.status(409).json({ success: false, message: "Duplicate email or username." });
        }
        return res.status(500).json({ success: false, message: "Error updating user: " + err.message });
    }
});

// @route   PATCH /api/auth/users/:id/status
// @desc    Activate / deactivate user account
router.patch("/users/:id/status", requireAuth, requireRoles("Super Admin", "Admin"), async (req, res) => {
    try {
        const target = await User.findById(req.params.id);
        if (!target) {
            return res.status(404).json({ success: false, message: "User account not found." });
        }
        if (target.role === "Super Admin" && req.user.role !== "Super Admin") {
            return res.status(403).json({ success: false, message: "Only a Super Admin can modify Super Admin status." });
        }
        if (String(target._id) === String(req.user._id)) {
            return res.status(400).json({ success: false, message: "You cannot deactivate your own account." });
        }

        const nextActive = typeof req.body.active === "boolean"
            ? req.body.active
            : (cleanStr(req.body.status) === "Active");
        const nextStatus = cleanStr(req.body.status) || (nextActive ? "Active" : "Inactive");

        if ((target.role === "Admin" || target.role === "Super Admin") && !nextActive) {
            const otherActiveAdmins = await User.countDocuments({
                _id: { $ne: target._id },
                role: { $in: ["Admin", "Super Admin"] },
                active: true
            });
            if (otherActiveAdmins === 0) {
                return res.status(400).json({ success: false, message: "Cannot deactivate the last active Administrator." });
            }
        }

        target.active = nextActive;
        target.status = ["Active", "Inactive", "Suspended"].includes(nextStatus) ? nextStatus : (nextActive ? "Active" : "Inactive");
        target.tokenVersion = (target.tokenVersion || 0) + 1;
        await target.save({ validateBeforeSave: false });

        return res.status(200).json({
            success: true,
            message: `Account '${target.username}' is now ${target.status}.`,
            user: target.toJSON()
        });
    } catch (err) {
        return res.status(500).json({ success: false, message: "Error changing account status." });
    }
});

// @route   POST /api/auth/users/:id/reset-password
// @desc    Admin directly resets user password in MongoDB and revokes active sessions
router.post("/users/:id/reset-password", requireAuth, requireRoles("Super Admin", "Admin"), async (req, res) => {
    try {
        const target = await User.findById(req.params.id);
        if (!target) {
            return res.status(404).json({ success: false, message: "User not found." });
        }
        if (target.role === "Super Admin" && req.user.role !== "Super Admin") {
            return res.status(403).json({ success: false, message: "Only a Super Admin can reset a Super Admin password." });
        }

        const newPassword = req.body && req.body.newPassword;
        const pwErr = validatePasswordStrength(newPassword);
        if (pwErr) {
            return res.status(400).json({ success: false, message: pwErr });
        }

        target.password = newPassword;
        target.otpHash = null;
        target.otpExpires = null;
        target.otpAttempts = 0;
        target.otpLastSentAt = null;
        target.resetSessionHash = null;
        target.resetSessionExpires = null;
        target.tokenVersion = (target.tokenVersion || 0) + 1;
        await target.save();

        return res.status(200).json({
            success: true,
            message: `Password reset for '${target.username}'. Active sessions have been invalidated.`
        });
    } catch (err) {
        return res.status(500).json({ success: false, message: "Failed to reset password." });
    }
});

// @route   DELETE /api/auth/users/:id
// @desc    Admin deletes user account (cannot delete self or last active Admin)
router.delete("/users/:id", requireAuth, requireRoles("Super Admin", "Admin"), async (req, res) => {
    try {
        const target = await User.findById(req.params.id);
        if (!target) {
            return res.status(404).json({ success: false, message: "User not found." });
        }
        if (target.role === "Super Admin" && req.user.role !== "Super Admin") {
            return res.status(403).json({ success: false, message: "Only a Super Admin can delete Super Admin accounts." });
        }
        if (String(target._id) === String(req.user._id)) {
            return res.status(400).json({ success: false, message: "You cannot delete your own account while signed in." });
        }

        if (target.role === "Admin" || target.role === "Super Admin") {
            const otherAdmins = await User.countDocuments({
                _id: { $ne: target._id },
                role: { $in: ["Admin", "Super Admin"] },
                active: true
            });
            if (otherAdmins === 0) {
                return res.status(400).json({ success: false, message: "Cannot delete the last active Administrator account." });
            }
        }

        await User.deleteOne({ _id: target._id });
        return res.status(200).json({ success: true, message: `User '${target.username}' removed.` });
    } catch (err) {
        return res.status(500).json({ success: false, message: "Failed to delete user account." });
    }
});

module.exports = router;
