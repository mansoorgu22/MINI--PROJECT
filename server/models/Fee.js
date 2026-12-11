const mongoose = require("mongoose");

const FeePaymentSchema = new mongoose.Schema({
    id: {
        type: String,
        required: true
    },
    transactionId: {
        type: String,
        default: ""
    },
    receiptNo: {
        type: String,
        default: ""
    },
    amount: {
        type: Number,
        required: true,
        min: 0
    },
    date: {
        type: String,
        default: ""
    },
    method: {
        type: String,
        default: "UPI"
    },
    status: {
        type: String,
        default: "Paid"
    },
    category: {
        type: String,
        default: "Tuition Fee"
    },
    collectedBy: {
        type: String,
        default: "Admin"
    },
    notes: {
        type: String,
        default: ""
    }
}, { _id: false });

const FeeItemSchema = new mongoose.Schema({
    id: {
        type: String,
        required: true
    },
    category: {
        type: String,
        default: "Tuition Fee"
    },
    amount: {
        type: Number,
        default: 0
    },
    addedAt: {
        type: String,
        default: ""
    },
    remarks: {
        type: String,
        default: ""
    }
}, { _id: false });

const FeeSchema = new mongoose.Schema({
    studentId: {
        type: String,
        required: true,
        unique: true,
        index: true,
        trim: true
    },
    totalFees: {
        type: Number,
        default: 0
    },
    category: {
        type: String,
        default: "Tuition Fee"
    },
    dueDate: {
        type: String,
        default: ""
    },
    academicYear: {
        type: String,
        default: "2026-2027"
    },
    remarks: {
        type: String,
        default: ""
    },
    feeItems: {
        type: [FeeItemSchema],
        default: []
    },
    payments: {
        type: [FeePaymentSchema],
        default: []
    }
}, {
    timestamps: true
});

module.exports = mongoose.model("Fee", FeeSchema);
