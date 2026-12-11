const express = require("express");
const router = express.Router();
const Fee = require("../models/Fee");
const Student = require("../models/Student");
const { requireAuth, requireRoles } = require("../middleware/authMiddleware");

router.use(requireAuth);

// @route   GET /api/fees
// @desc    Get all fee accounts with summary metrics
router.get("/", requireRoles("Super Admin", "Admin", "Principal", "Accountant", "Auditor"), async (req, res) => {
    try {
        const fees = await Fee.find().sort({ studentId: 1 });
        return res.status(200).json({
            success: true,
            count: fees.length,
            data: fees
        });
    } catch (err) {
        console.error("[Fee API] Get error:", err);
        return res.status(500).json({ success: false, message: "Error fetching fees: " + err.message });
    }
});

// @route   GET /api/fees/:studentId
// @desc    Get fee account for a specific student
router.get("/:studentId", requireRoles("Super Admin", "Admin", "Principal", "Accountant", "Auditor"), async (req, res) => {
    try {
        let fee = await Fee.findOne({ studentId: req.params.studentId });
        if (!fee) {
            // Verify student exists
            const studentExists = await Student.findOne({ id: req.params.studentId });
            if (!studentExists) {
                return res.status(404).json({ success: false, message: "Student not found with ID: " + req.params.studentId });
            }
            // Return empty structure without auto-inserting unwanted dummy data
            return res.status(200).json({
                success: true,
                data: {
                    studentId: req.params.studentId,
                    totalFees: 0,
                    category: "Tuition Fee",
                    dueDate: "",
                    academicYear: "2026-2027",
                    remarks: "",
                    feeItems: [],
                    payments: []
                }
            });
        }
        return res.status(200).json({ success: true, data: fee });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
});

// @route   POST /api/fees
// @desc    Create or update fee structure for a student
router.post("/", requireRoles("Super Admin", "Admin", "Accountant"), async (req, res) => {
    try {
        const { studentId, totalFees, category, dueDate, academicYear, remarks, feeItems } = req.body;

        if (!studentId) {
            return res.status(400).json({ success: false, message: "Student ID is required" });
        }

        const fee = await Fee.findOneAndUpdate(
            { studentId },
            {
                $set: {
                    totalFees: totalFees !== undefined ? Number(totalFees) : 0,
                    category: category || "Tuition Fee",
                    dueDate: dueDate || "",
                    academicYear: academicYear || "2026-2027",
                    remarks: remarks || "",
                    ...(feeItems ? { feeItems } : {})
                }
            },
            { upsert: true, new: true }
        );

        return res.status(200).json({
            success: true,
            message: "Fee ledger updated in MongoDB",
            data: fee
        });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
});

// @route   POST /api/fees/:studentId/payment
// @desc    Record a new payment transaction with receipt number
router.post("/:studentId/payment", requireRoles("Super Admin", "Admin", "Accountant"), async (req, res) => {
    try {
        const { amount, method, notes, collectedBy, date, category, totalFees } = req.body;

        if (!amount || isNaN(amount) || Number(amount) <= 0) {
            return res.status(400).json({ success: false, message: "Valid payment amount is required" });
        }

        let fee = await Fee.findOne({ studentId: req.params.studentId });
        if (!fee) {
            fee = new Fee({
                studentId: req.params.studentId,
                totalFees: totalFees !== undefined ? Number(totalFees) : Number(amount),
                category: category || "Tuition Fee",
                payments: []
            });
        }

        const d = new Date();
        const dateStr = date || `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
        const pId = "PAY-" + Date.now();
        const txnId = "TXN-" + Math.floor(100000 + Math.random() * 900000);
        const receiptNo = "REC-2026-" + String(fee.payments.length + 1).padStart(3, "0");

        const newPayment = {
            id: pId,
            transactionId: txnId,
            receiptNo,
            amount: Number(amount),
            date: dateStr,
            method: method || "UPI",
            status: "Paid",
            category: category || "Tuition Fee",
            collectedBy: collectedBy || "Admin",
            notes: notes || "Payment recorded via portal"
        };

        fee.payments.push(newPayment);
        await fee.save();

        return res.status(201).json({
            success: true,
            message: `Payment of ₹${amount} recorded successfully. Receipt #${receiptNo}`,
            data: newPayment,
            feeAccount: fee
        });
    } catch (err) {
        console.error("[Fee API] Payment error:", err);
        return res.status(500).json({ success: false, message: "Error recording payment: " + err.message });
    }
});

// @route   DELETE /api/fees/:studentId/payment/:paymentId
// @desc    Delete a payment transaction
router.delete("/:studentId/payment/:paymentId", requireRoles("Super Admin", "Admin", "Accountant"), async (req, res) => {
    try {
        const fee = await Fee.findOne({ studentId: req.params.studentId });
        if (!fee) {
            return res.status(404).json({ success: false, message: "Fee account not found" });
        }

        fee.payments = fee.payments.filter(p => p.id !== req.params.paymentId);
        await fee.save();

        return res.status(200).json({
            success: true,
            message: "Payment removed from ledger",
            data: fee
        });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
});

module.exports = router;
