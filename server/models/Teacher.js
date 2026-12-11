const mongoose = require("mongoose");

const TeacherSchema = new mongoose.Schema({
    id: {
        type: String,
        required: true,
        unique: true,
        trim: true
    },
    name: {
        type: String,
        required: [true, "Faculty/Trainer name is required"],
        trim: true
    },
    category: {
        type: String,
        enum: [
            "Faculty",
            "Trainer",
            "Lab Instructor",
            "Guest Lecturer",
            "Professor",
            "Associate Professor",
            "Assistant Professor",
            "Lecturer",
            "Senior Faculty"
        ],
        default: "Faculty"
    },
    subject: {
        type: String,
        default: ""
    },
    assignedClass: {
        type: String,
        default: ""
    },
    phone: {
        type: String,
        default: ""
    },
    email: {
        type: String,
        trim: true,
        lowercase: true,
        default: ""
    },
    status: {
        type: String,
        enum: ["Active", "On Leave", "Inactive"],
        default: "Active"
    }
}, {
    timestamps: true
});

module.exports = mongoose.model("Teacher", TeacherSchema);
