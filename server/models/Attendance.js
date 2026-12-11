const mongoose = require("mongoose");

const AttendanceSchema = new mongoose.Schema({
    id: {
        type: String,
        required: true,
        unique: true,
        index: true
    },
    studentId: {
        type: String,
        required: [true, "Student/Candidate ID is required"],
        index: true,
        trim: true
    },
    name: {
        type: String,
        required: true,
        trim: true
    },
    date: {
        type: String,
        required: [true, "Date (YYYY-MM-DD) is required"],
        index: true,
        trim: true
    },
    time: {
        type: String,
        default: ""
    },
    status: {
        type: String,
        enum: ["Present", "Absent", "Late", "Excused", "Half-Day"],
        default: "Present"
    },
    source: {
        type: String,
        enum: ["AI Face Terminal", "AI Face Recognition", "Biometric", "Manual Regularization", "Admin Manual Sheet", "Manual Fallback", "RFID Card", "Web Kiosk"],
        default: "AI Face Terminal"
    },
    session: {
        type: String,
        default: "Regular Session",
        trim: true
    },
    centreId: {
        type: String,
        default: "C001",
        trim: true
    },
    centreName: {
        type: String,
        default: "Downtown AI Tech Lab"
    },
    confidence: {
        type: Number,
        default: 0.95
    },
    notes: {
        type: String,
        default: ""
    }
}, {
    timestamps: true
});

// Composite index for fast duplicate checking and daily/session queries
AttendanceSchema.index({ studentId: 1, date: 1, session: 1 });
AttendanceSchema.index({ date: 1, status: 1 });

module.exports = mongoose.model("Attendance", AttendanceSchema);
