const mongoose = require("mongoose");

const AcademicClassSchema = new mongoose.Schema({
    id: {
        type: String,
        required: true,
        unique: true,
        trim: true
    },
    className: {
        type: String,
        required: true,
        trim: true
    },
    section: {
        type: String,
        default: ""
    },
    room: {
        type: String,
        default: ""
    },
    faculty: {
        type: String,
        default: ""
    },
    totalStudents: {
        type: Number,
        default: 0
    },
    subjects: {
        type: [String],
        default: []
    },
    schedule: {
        type: String,
        default: ""
    }
}, {
    timestamps: true
});

module.exports = mongoose.model("AcademicClass", AcademicClassSchema);
