const mongoose = require("mongoose");

const CentreSchema = new mongoose.Schema({
    id: {
        type: String,
        required: true,
        unique: true,
        trim: true
    },
    name: {
        type: String,
        required: true,
        trim: true
    },
    location: {
        type: String,
        default: ""
    },
    head: {
        type: String,
        default: ""
    },
    contact: {
        type: String,
        default: ""
    },
    status: {
        type: String,
        enum: ["Active", "Inactive", "Audited"],
        default: "Active"
    }
}, {
    timestamps: true
});

module.exports = mongoose.model("Centre", CentreSchema);
