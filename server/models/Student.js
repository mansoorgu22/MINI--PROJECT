const mongoose = require("mongoose");

const StudentSchema = new mongoose.Schema({
    id: {
        type: String,
        required: [true, "Student/Candidate ID is required"],
        unique: true,
        trim: true,
        index: true
    },
    name: {
        type: String,
        required: [true, "Name is required"],
        trim: true
    },
    studentClass: {
        type: String,
        required: [true, "Batch/Department is required"],
        trim: true
    },
    section: {
        type: String,
        default: "Year 1",
        trim: true
    },
    rollNumber: {
        type: String,
        default: "",
        trim: true
    },
    course: {
        type: String,
        default: "AI & Data Science",
        trim: true
    },
    centreId: {
        type: String,
        default: "C001",
        trim: true
    },
    centreName: {
        type: String,
        default: "Downtown AI Tech Lab",
        trim: true
    },
    status: {
        type: String,
        enum: ["Active", "Inactive", "Suspended", "Completed", "On Leave", "Dropped", "Graduated"],
        default: "Active"
    },
    gender: {
        type: String,
        enum: ["Male", "Female", "Other"],
        default: "Male"
    },
    dob: {
        type: String,
        default: ""
    },
    mobile: {
        type: String,
        default: ""
    },
    email: {
        type: String,
        trim: true,
        lowercase: true,
        default: ""
    },
    parentName: {
        type: String,
        default: ""
    },
    parentContact: {
        type: String,
        default: ""
    },
    address: {
        type: String,
        default: ""
    },
    joiningDate: {
        type: String,
        default: ""
    },
    faceRegistered: {
        type: Boolean,
        default: false
    },
    descriptor: {
        type: [Number],
        default: []
    },
    photo: {
        type: String,
        default: ""
    }
}, {
    timestamps: true,
    strict: false
});

// Text index for search
StudentSchema.index({ name: "text", id: "text", rollNumber: "text", email: "text" });

module.exports = mongoose.model("Student", StudentSchema);
