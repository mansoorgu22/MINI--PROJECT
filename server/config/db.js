/**
 * Reusable MongoDB Database Connection Module
 * Handles local MongoDB and MongoDB Atlas connections for the Express server
 * with promise caching, auto-reconnect, and lifecycle monitoring.
 */

const mongoose = require("mongoose");

let isConnected = false;
let connectingPromise = null;

const connectDB = async (options = {}) => {
    const throwOnError = Boolean(options && options.throwOnError);
    if (mongoose.connection.readyState === 1) {
        isConnected = true;
        return mongoose.connection;
    }

    if (connectingPromise) {
        return connectingPromise;
    }

    const mongoUri = (process.env.MONGODB_URI || "").trim() || "mongodb://127.0.0.1:27017/ai_centre_monitor";

    const connectionOptions = {
        serverSelectionTimeoutMS: 5000,
        socketTimeoutMS: 45000,
        maxPoolSize: 10,
        autoIndex: true
    };

    connectingPromise = (async () => {
        try {
            console.log(`[MongoDB] Connecting to database: ${mongoUri.replace(/:([^:@]{3,})@/, ":***@")}`);
            await mongoose.connect(mongoUri, connectionOptions);
            isConnected = true;
            console.log(`[MongoDB] Successfully connected to database: ${mongoose.connection.name} (Host: ${mongoose.connection.host}:${mongoose.connection.port || "default"})`);
            return mongoose.connection;
        } catch (err) {
            isConnected = false;
            console.error(`[MongoDB] Connection error: ${err.message}`);
            if (throwOnError) {
                err.status = err.status || 503;
                throw err;
            }
            console.log("[MongoDB] Retrying connection in 5 seconds...");
            setTimeout(() => { connectDB().catch(() => {}); }, 5000);
            return null;
        } finally {
            connectingPromise = null;
        }
    })();

    return connectingPromise;
};

// Lifecycle Event Listeners
mongoose.connection.on("connected", () => {
    isConnected = true;
    console.log("[MongoDB] Connection state: Connected");
});

mongoose.connection.on("error", (err) => {
    isConnected = false;
    console.error(`[MongoDB] Runtime connection error: ${err.message}`);
});

mongoose.connection.on("disconnected", () => {
    isConnected = false;
    console.warn("[MongoDB] Connection state: Disconnected");
});

mongoose.connection.on("reconnected", () => {
    isConnected = true;
    console.log("[MongoDB] Connection state: Reconnected successfully");
});

// Graceful Application Shutdown for standalone Node process
const gracefulExit = async () => {
    if (isConnected) {
        try {
            await mongoose.connection.close();
            console.log("[MongoDB] Connection closed through app termination");
        } catch (e) {
            console.error("[MongoDB] Error during disconnect:", e.message);
        }
    }
    process.exit(0);
};

process.on("SIGINT", gracefulExit);
process.on("SIGTERM", gracefulExit);

const getConnectionStatus = () => {
    const states = ["disconnected", "connected", "connecting", "disconnecting"];
    const readyState = mongoose.connection.readyState;
    return {
        connected: readyState === 1,
        state: states[readyState] || "unknown",
        host: mongoose.connection.host || null,
        port: mongoose.connection.port || null,
        dbName: mongoose.connection.name || null
    };
};

module.exports = {
    connectDB,
    isConnected: () => mongoose.connection.readyState === 1 || isConnected,
    getConnectionStatus
};
