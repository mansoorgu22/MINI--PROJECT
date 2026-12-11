/**
 * Database Initialization Verification Module
 * Note: Never inserts demo users, hardcoded passwords, or dummy operational records.
 * Preserves all existing legitimate user accounts in MongoDB.
 */

const Setting = require("./models/Setting");

const seedDatabase = async () => {
    try {
        console.log("[MongoDB Seed] Checking database initialization status...");

        const existingSetting = await Setting.findOne();
        if (existingSetting) {
            console.log("[MongoDB Seed] Database already initialized. Automatic user, student, and record insertion is disabled.");
            return;
        }

        // Initialize baseline institution settings record only if settings collection is completely empty
        await Setting.create({
            centreName: "AI Training Centre Monitor",
            centreCode: "TC-DEL-95",
            address: "Downtown Campus, Block A, Tech Innovation Zone",
            phone: "+91 98765 01010",
            email: "compliance@aitraininghub.edu",
            aiConfidenceThreshold: 0.85,
            attendanceGracePeriod: 15,
            autoBackup: true,
            backupSchedule: "Daily at 02:00 AM",
            notificationsEnabled: true,
            themePreference: "light",
            isInitialized: true
        });

        console.log("[MongoDB Seed] Baseline settings verified. Demo account auto-creation is permanently disabled.");
    } catch (err) {
        console.error("[MongoDB Seed] Error during initialization:", err);
    }
};

module.exports = seedDatabase;
