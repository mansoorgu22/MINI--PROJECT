const mongoose = require("mongoose");

const InfrastructureSchema = new mongoose.Schema({
    id: {
        type: String,
        required: true,
        unique: true,
        trim: true,
        index: true
    },
    name: {
        type: String,
        required: [true, "Infrastructure asset name is required"],
        trim: true
    },
    type: {
        type: String,
        required: [true, "Asset type/category is required"],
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
    room: {
        type: String,
        default: ""
    },
    condition: {
        type: String,
        enum: ["Good", "Fair", "Poor", "Critical"],
        default: "Good"
    },
    status: {
        type: String,
        enum: ["Active", "Needs Attention", "Under Maintenance", "Inactive"],
        default: "Active"
    },
    lastInspection: {
        type: String,
        default: ""
    },
    notes: {
        type: String,
        default: ""
    },
    complianceScore: {
        type: Number,
        default: 100
    }
}, {
    timestamps: true
});

module.exports = mongoose.model("Infrastructure", InfrastructureSchema);
