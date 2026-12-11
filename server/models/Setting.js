const mongoose = require("mongoose");

const SettingSchema = new mongoose.Schema({
    centreName: {
        type: String,
        default: "AI Training Centre Monitor (Downtown AI Tech Lab)"
    },
    centreCode: {
        type: String,
        default: "TC-DEL-95"
    },
    address: {
        type: String,
        default: "Downtown Campus, Block A, Tech Innovation Zone"
    },
    phone: {
        type: String,
        default: "+91 98765 01010"
    },
    email: {
        type: String,
        default: "compliance@aitraininghub.edu"
    },
    aiConfidenceThreshold: {
        type: Number,
        default: 0.85
    },
    attendanceGracePeriod: {
        type: Number,
        default: 15
    },
    autoBackup: {
        type: Boolean,
        default: true
    },
    backupSchedule: {
        type: String,
        default: "Daily at 02:00 AM"
    },
    notificationsEnabled: {
        type: Boolean,
        default: true
    },
    themePreference: {
        type: String,
        default: "light"
    },
    smtpHost: {
        type: String,
        default: "",
        trim: true
    },
    smtpPort: {
        type: Number,
        default: 587
    },
    smtpSecure: {
        type: Boolean,
        default: false
    },
    smtpUser: {
        type: String,
        default: "",
        trim: true
    },
    smtpPassEncrypted: {
        type: String,
        default: ""
    },
    smtpFrom: {
        type: String,
        default: "",
        trim: true
    },
    isInitialized: {
        type: Boolean,
        default: true
    }
}, {
    timestamps: true
});

module.exports = mongoose.model("Setting", SettingSchema);
