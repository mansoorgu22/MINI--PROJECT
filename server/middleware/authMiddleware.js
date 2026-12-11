const jwt = require("jsonwebtoken");
const User = require("../models/User");
const { getJwtSecret, COOKIE_NAME, getClearCookieOptions } = require("../config/authConfig");
const { canAccessPage, getDefaultRouteForRole } = require("../config/rbac");

// Parse HTTP Cookie header safely without extra dependencies
function cookieParser(req, res, next) {
    req.cookies = {};
    const header = req.headers && req.headers.cookie;
    if (header && typeof header === "string") {
        const pairs = header.split(";");
        for (let i = 0; i < pairs.length; i++) {
            const idx = pairs[i].indexOf("=");
            if (idx > 0) {
                const key = pairs[i].slice(0, idx).trim();
                const val = pairs[i].slice(idx + 1).trim();
                try {
                    req.cookies[key] = decodeURIComponent(val);
                } catch (e) {
                    req.cookies[key] = val;
                }
            }
        }
    }
    next();
}

function extractToken(req) {
    if (req.cookies && req.cookies[COOKIE_NAME]) {
        return req.cookies[COOKIE_NAME];
    }
    const authHeader = req.headers && req.headers.authorization;
    if (authHeader && authHeader.startsWith("Bearer ")) {
        return authHeader.slice(7).trim();
    }
    return null;
}

// Verify session token against MongoDB user state (active & tokenVersion)
async function resolveAuthenticatedUser(req) {
    const token = extractToken(req);
    if (!token) return null;

    let decoded;
    try {
        decoded = jwt.verify(token, getJwtSecret());
    } catch (err) {
        return { error: err.name === "TokenExpiredError" ? "SESSION_EXPIRED" : "INVALID_TOKEN" };
    }

    if (!decoded || !decoded.id) {
        return { error: "INVALID_TOKEN" };
    }

    const user = await User.findById(decoded.id);
    if (!user) {
        return { error: "USER_NOT_FOUND" };
    }

    if (!user.isAccountActive()) {
        return { error: "ACCOUNT_INACTIVE" };
    }

    // Reject tokens invalidated via logout, password change/reset, or admin revocation
    const currentTv = typeof user.tokenVersion === "number" ? user.tokenVersion : 0;
    const tokenTv = typeof decoded.tv === "number" ? decoded.tv : 0;
    if (tokenTv !== currentTv) {
        return { error: "SESSION_REVOKED" };
    }

    return { user, decoded };
}

// Require authenticated user for API routes
async function requireAuth(req, res, next) {
    try {
        const resolved = await resolveAuthenticatedUser(req);
        if (!resolved || resolved.error || !resolved.user) {
            const code = (resolved && resolved.error) || "UNAUTHORIZED";
            const msg = code === "SESSION_EXPIRED"
                ? "Your session has expired. Please log in again."
                : code === "ACCOUNT_INACTIVE"
                    ? "Your account is inactive or suspended."
                    : "Authentication required. Please log in.";
            return res.status(401).json({ success: false, code, message: msg });
        }

        req.user = resolved.user;
        req.auth = resolved.decoded;
        return next();
    } catch (err) {
        console.error("[Auth Middleware] Error:", err);
        return res.status(500).json({ success: false, message: "Authentication verification failed." });
    }
}

// Enforce role authorization on backend routes
function requireRoles(...allowedRoles) {
    return function (req, res, next) {
        if (!req.user) {
            return res.status(401).json({ success: false, message: "Authentication required." });
        }
        if (!allowedRoles.includes(req.user.role)) {
            return res.status(403).json({
                success: false,
                code: "FORBIDDEN",
                message: `Access denied. Role '${req.user.role}' is not authorized for this action.`
            });
        }
        return next();
    };
}

// Server-side protection for static HTML pages (blocks direct URL tampering)
async function protectHtmlPages(req, res, next) {
    if (req.method !== "GET" && req.method !== "HEAD") return next();

    const cleanPath = (req.path || "/").toLowerCase();
    // Skip API routes and non-HTML assets (CSS/JS/images/fonts)
    if (cleanPath.startsWith("/api")) return next();
    const isRoot = cleanPath === "/";
    const isHtml = cleanPath.endsWith(".html");
    if (!isRoot && !isHtml) return next();

    const targetPage = isRoot ? "index.html" : cleanPath.split("/").pop();
    if (targetPage === "login.html") {
        return next();
    }

    try {
        const resolved = await resolveAuthenticatedUser(req);
        if (!resolved || resolved.error || !resolved.user) {
            const reason = resolved && resolved.error === "SESSION_EXPIRED" ? "expired" : "auth_required";
            res.clearCookie(COOKIE_NAME, getClearCookieOptions(req));
            return res.redirect("/login.html?reason=" + encodeURIComponent(reason));
        }

        if (!canAccessPage(resolved.user.role, targetPage)) {
            const home = getDefaultRouteForRole(resolved.user.role);
            return res.redirect("/" + home + "?unauthorized=1");
        }

        return next();
    } catch (err) {
        console.error("[Page Guard Error]", err);
        return res.redirect("/login.html?reason=auth_required");
    }
}

// Sliding-window rate limiter to protect login & password reset endpoints
function createRateLimiter({ windowMs, maxAttempts, keyGenerator, message }) {
    const store = new Map();

    // Periodic cleanup of expired rate-limit windows
    const timer = setInterval(() => {
        const now = Date.now();
        for (const [k, entry] of store.entries()) {
            if (now > entry.resetAt) {
                store.delete(k);
            }
        }
    }, Math.max(30000, Math.floor(windowMs / 2)));
    if (timer.unref) timer.unref();

    function getEntry(key) {
        const now = Date.now();
        let entry = store.get(key);
        if (!entry || now > entry.resetAt) {
            entry = { count: 0, resetAt: now + windowMs };
            store.set(key, entry);
        }
        return entry;
    }

    const middleware = function (req, res, next) {
        const key = keyGenerator(req);
        const entry = getEntry(key);
        const now = Date.now();

        if (entry.count >= maxAttempts) {
            const retrySecs = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
            res.setHeader("Retry-After", String(retrySecs));
            return res.status(429).json({
                success: false,
                code: "RATE_LIMITED",
                retryAfterSeconds: retrySecs,
                message: message || `Too many attempts. Please try again in ${Math.ceil(retrySecs / 60)} minute(s).`
            });
        }

        res.on("finish", () => {
            if (res.statusCode === 401 || res.statusCode === 400 || res.statusCode === 403) {
                const current = getEntry(key);
                current.count += 1;
            } else if (res.statusCode >= 200 && res.statusCode < 300) {
                store.delete(key);
            }
        });

        next();
    };

    middleware._clearStore = () => store.clear();
    return middleware;
}

module.exports = {
    cookieParser,
    extractToken,
    resolveAuthenticatedUser,
    requireAuth,
    requireRoles,
    protectHtmlPages,
    createRateLimiter
};
