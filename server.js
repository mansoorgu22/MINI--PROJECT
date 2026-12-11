/**
 * Smart School ERP / AI Training Centre Monitoring System (PS-95)
 * Main Application & Backend Server with MongoDB Integration
 */

const path = require("path");
require("dotenv").config({ path: path.join(__dirname, ".env") });
const express = require("express");
const cors = require("cors");
const { connectDB, getConnectionStatus } = require("./server/config/db");
const seedDatabase = require("./server/seed");
const { cookieParser, protectHtmlPages } = require("./server/middleware/authMiddleware");
const { verifySmtpConnection } = require("./server/utils/mailer");

// Import Route Handlers
const authRoutes = require("./server/routes/authRoutes");
const studentRoutes = require("./server/routes/studentRoutes");
const attendanceRoutes = require("./server/routes/attendanceRoutes");
const infraRoutes = require("./server/routes/infraRoutes");
const feeRoutes = require("./server/routes/feeRoutes");
const notificationRoutes = require("./server/routes/notificationRoutes");
const academicRoutes = require("./server/routes/academicRoutes");
const settingRoutes = require("./server/routes/settingRoutes");
const statsRoutes = require("./server/routes/statsRoutes");
const centreRoutes = require("./server/routes/centreRoutes");

const app = express();
const PORT = process.env.PORT || 5000;

app.set("trust proxy", 1);

// Security & Parsing Middleware (supports credentials: true for HttpOnly cookies)
const normalizeOrigin = (val) => String(val || "").trim().replace(/\/+$/, "").toLowerCase();

const allowedOrigins = (process.env.CORS_ORIGIN || "")
    .split(",")
    .map(normalizeOrigin)
    .filter(s => s && s !== "*");

app.use(cors({
    origin: function (origin, callback) {
        if (!origin) return callback(null, true);
        const cleanOrigin = normalizeOrigin(origin);
        if (
            allowedOrigins.length === 0 ||
            allowedOrigins.includes(cleanOrigin) ||
            /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(cleanOrigin)
        ) {
            return callback(null, true);
        }
        return callback(new Error("CORS origin not allowed"));
    },
    credentials: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization", "X-Requested-With", "X-Reset-Session"]
}));

app.use(cookieParser);
app.use(express.json({ limit: "50mb" }));
app.use(express.urlencoded({ extended: true, limit: "50mb" }));

// Lazy runtime DB initialization guard (idempotent fast path once ready)
let appReadyPromise = null;
let appSeeded = false;

async function ensureAppReady() {
    if (getConnectionStatus().connected && appSeeded) {
        return true;
    }
    if (!appReadyPromise) {
        appReadyPromise = (async () => {
            await connectDB();
            if (getConnectionStatus().connected && !appSeeded) {
                await seedDatabase();
                appSeeded = true;
            }
            return true;
        })().finally(() => {
            appReadyPromise = null;
        });
    }
    return appReadyPromise;
}

app.use("/api", async (req, res, next) => {
    if (req.path === "/health") {
        await ensureAppReady().catch(() => {});
        return next();
    }
    try {
        await ensureAppReady();
        if (!getConnectionStatus().connected) {
            return res.status(503).json({
                success: false,
                code: "DB_UNAVAILABLE",
                message: "Database connection unavailable. Please verify MONGODB_URI configuration."
            });
        }
        return next();
    } catch (err) {
        return res.status(err.status || 503).json({
            success: false,
            code: "DB_UNAVAILABLE",
            message: err.message || "Database connection unavailable."
        });
    }
});

// Request Logger (Development Mode)
if (process.env.NODE_ENV !== "production") {
    app.use((req, res, next) => {
        res.on("finish", () => {
            const p = (req.path || "").toLowerCase();
            if (p.startsWith("/api") || p === "/" || p.endsWith(".html")) {
                const hasCookie = Boolean(req.cookies && req.cookies.erp_session);
                console.log(`[HTTP ${res.statusCode}] ${req.method} ${req.path} (cookie=${hasCookie})`);
            }
        });
        next();
    });
}

// ---------------- API ROUTES ----------------
app.use("/api/auth", authRoutes);
app.use("/api/students", studentRoutes);
app.use("/api/attendance", attendanceRoutes);
app.use("/api/infrastructure", infraRoutes);
app.use("/api/fees", feeRoutes);
app.use("/api/notifications", notificationRoutes);
app.use("/api/academics", academicRoutes);
app.use("/api/settings", settingRoutes);
app.use("/api/stats", statsRoutes);
app.use("/api/centres", centreRoutes);

// Health & Database Status Probe (non-sensitive connectivity status only)
app.get("/api/health", (req, res) => {
    const dbStatus = getConnectionStatus();
    res.status(dbStatus.connected ? 200 : 503).json({
        status: dbStatus.connected ? "UP" : "DEGRADED",
        service: "AI Training Centre Monitoring System (PS-95)",
        timestamp: new Date().toISOString(),
        uptimeSeconds: Math.floor(process.uptime()),
        database: {
            connected: dbStatus.connected,
            state: dbStatus.state
        }
    });
});

// Server-side HTML Page & Role Guard before serving static pages
app.use(protectHtmlPages);

// Serve Frontend Static Files cleanly without stale HTML/script caching
app.use(express.static(__dirname, {
    etag: true,
    lastModified: true,
    setHeaders: function (res, filePath) {
        if (/\.html$/i.test(filePath)) {
            res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, private");
            res.setHeader("Pragma", "no-cache");
            res.setHeader("Expires", "0");
        } else if (/\.(js|css)$/i.test(filePath)) {
            res.setHeader("Cache-Control", "no-cache, must-revalidate");
        }
    }
}));

// Fallback for SPA routing if needed
app.get("/", (req, res) => {
    res.sendFile(path.join(__dirname, "index.html"));
});

// API 404 Handler
app.use("/api/*", (req, res) => {
    res.status(404).json({ success: false, message: `API Endpoint Not Found: ${req.originalUrl}` });
});

// Global Error Handler
app.use((err, req, res, next) => {
    console.error("[Server Error]", err.stack || err);
    res.status(err.status || 500).json({
        success: false,
        message: err.message || "Internal Server Error"
    });
});

// Process-level resilience handlers
process.on("unhandledRejection", (reason, promise) => {
    console.error("[Server] Unhandled Rejection at:", promise, "reason:", reason);
});

process.on("uncaughtException", (err) => {
    console.error("[Server] Uncaught Exception:", err);
});

// Initialize Database & Start Server
const startServer = async (port = PORT) => {
    try {
        console.log("==================================================");
        console.log("  AI TRAINING CENTRE MONITORING PLATFORM (PS-95)  ");
        console.log("==================================================");

        // 1. Connect to MongoDB & verify baseline seed state
        await ensureAppReady();

        // 3. Validate & log SMTP Email OTP delivery readiness
        const smtpStatus = await verifySmtpConnection();
        if (smtpStatus.ok) {
            console.log(`[Email Service] Verified SMTP connection (${smtpStatus.host}:${smtpStatus.port}, source: ${smtpStatus.source}, transport: ${smtpStatus.transport})`);
        } else if (!smtpStatus.configured) {
            console.warn("[Email Service] WARN: SMTP credentials not configured in .env or MongoDB Settings. Email OTP delivery will remain unavailable until configured.");
        } else {
            console.error(`[Email Service] ERROR: SMTP verification failed (${smtpStatus.host}:${smtpStatus.port}): ${smtpStatus.error}`);
        }

        // 4. Listen on configured port
        return new Promise((resolve) => {
            const server = app.listen(port, () => {
                console.log(`[Server] Application Server running on http://localhost:${port}`);
                console.log(`[Server] REST API endpoints available at http://localhost:${port}/api/`);
                console.log(`[Server] Healthcheck: http://localhost:${port}/api/health`);
                console.log("==================================================");
                resolve(server);
            });
        });
    } catch (err) {
        console.error("[Server] Fatal startup error:", err);
        process.exit(1);
    }
};

module.exports = { app, startServer, ensureAppReady };

if (require.main === module) {
    startServer();
}
