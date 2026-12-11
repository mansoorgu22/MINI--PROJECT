const mongoose = require("mongoose");

const NotificationSchema = new mongoose.Schema({
    id: {
        type: String,
        required: true,
        unique: true,
        index: true
    },
    title: {
        type: String,
        required: true,
        trim: true
    },
    message: {
        type: String,
        required: true,
        trim: true
    },
    category: {
        type: String,
        enum: ["system", "attendance", "infrastructure", "academics", "fees"],
        default: "system"
    },
    severity: {
        type: String,
        enum: ["info", "success", "warning", "danger"],
        default: "info"
    },
    timestamp: {
        type: Date,
        default: Date.now
    },
    read: {
        type: Boolean,
        default: false
    }
}, {
    timestamps: true
});

module.exports = mongoose.model("Notification", NotificationSchema);
