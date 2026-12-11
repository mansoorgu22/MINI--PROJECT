const express = require("express");
const router = express.Router();
const Student = require("../models/Student");
const Attendance = require("../models/Attendance");
const Fee = require("../models/Fee");
const { requireAuth, requireRoles } = require("../middleware/authMiddleware");

router.use(requireAuth);

// @route   GET /api/students
// @desc    Get all students with optional search, class, and status filters
router.get("/", requireRoles("Super Admin", "Admin", "Principal", "Accountant", "Faculty", "Trainer", "Teacher", "Auditor"), async (req, res) => {
    try {
        const { search, studentClass, status, centreId } = req.query;
        let query = {};

        if (studentClass && studentClass !== "All") {
            query.studentClass = studentClass;
        }

        if (status && status !== "All") {
            query.status = status;
        }

        if (centreId) {
            query.centreId = centreId;
        }

        if (search && search.trim()) {
            const s = search.trim();
            query.$or = [
                { name: { $regex: s, $options: "i" } },
                { id: { $regex: s, $options: "i" } },
                { rollNumber: { $regex: s, $options: "i" } },
                { email: { $regex: s, $options: "i" } },
                { course: { $regex: s, $options: "i" } }
            ];
        }

        const students = await Student.find(query).sort({ id: 1 });
        return res.status(200).json({
            success: true,
            count: students.length,
            data: students
        });
    } catch (err) {
        console.error("[Student API] Get error:", err);
        return res.status(500).json({ success: false, message: "Error fetching students: " + err.message });
    }
});

// @route   GET /api/students/:id
// @desc    Get single student by ID
router.get("/:id", requireRoles("Super Admin", "Admin", "Principal", "Accountant", "Faculty", "Trainer", "Teacher", "Auditor"), async (req, res) => {
    try {
        const student = await Student.findOne({ id: req.params.id });
        if (!student) {
            return res.status(404).json({ success: false, message: "Student not found with ID: " + req.params.id });
        }
        return res.status(200).json({ success: true, data: student });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
});

// @route   POST /api/students
// @desc    Create a new student
router.post("/", requireRoles("Super Admin", "Admin", "Principal"), async (req, res) => {
    try {
        const data = req.body;

        if (!data.name || !data.studentClass) {
            return res.status(400).json({ success: false, message: "Name and Batch/Department are required" });
        }

        // Auto-generate ID if omitted
        if (!data.id) {
            const count = await Student.countDocuments();
            data.id = `STU-2026-${String(count + 1).padStart(4, "0")}`;
        }

        // Check if student with this ID already exists
        const existing = await Student.findOne({ id: data.id });
        if (existing) {
            return res.status(400).json({ success: false, message: `Student with ID ${data.id} already exists` });
        }

        const student = new Student(data);
        await student.save();

        // Also initialize an empty fee account for this student if not already existing
        const feeExists = await Fee.findOne({ studentId: student.id });
        if (!feeExists) {
            await Fee.create({
                studentId: student.id,
                totalFees: 45000,
                category: "Tuition Fee",
                dueDate: "2026-11-30",
                academicYear: "2026-2027",
                remarks: "Initial Fee Account",
                feeItems: [{ id: "ITEM-" + Date.now(), category: "Tuition Fee", amount: 45000, addedAt: new Date().toISOString().slice(0, 10), remarks: "Semester 1 & 2" }],
                payments: []
            });
        }

        return res.status(201).json({
            success: true,
            message: "Student saved to MongoDB successfully",
            data: student
        });
    } catch (err) {
        console.error("[Student API] Create error:", err);
        return res.status(500).json({ success: false, message: "Error saving student: " + err.message });
    }
});

// @route   PUT /api/students/:id
// @desc    Update student details (including face registration & photo)
router.put("/:id", requireRoles("Super Admin", "Admin", "Principal", "Faculty", "Trainer", "Teacher"), async (req, res) => {
    try {
        let updateData = Object.assign({}, req.body);
        // Don't allow changing MongoDB _id
        delete updateData._id;

        // Restrict Faculty/Trainer/Teacher to biometric face registration updates only
        if (!["Super Admin", "Admin", "Principal"].includes(req.user.role)) {
            const allowedBiometric = {};
            ["descriptor", "faceRegistered", "faceConsent", "faceTemplateHash", "faceRegisteredAt"].forEach((k) => {
                if (updateData[k] !== undefined) allowedBiometric[k] = updateData[k];
            });
            if (Object.keys(allowedBiometric).length === 0) {
                return res.status(403).json({
                    success: false,
                    message: "Only Administrators or Principals can modify student profile details."
                });
            }
            updateData = allowedBiometric;
        }

        if (updateData.classSection && !updateData.studentClass) {
            updateData.studentClass = updateData.classSection;
        }

        const student = await Student.findOneAndUpdate(
            { id: req.params.id },
            { $set: updateData },
            { new: true, runValidators: true }
        );

        if (!student) {
            return res.status(404).json({ success: false, message: "Student not found with ID: " + req.params.id });
        }

        return res.status(200).json({
            success: true,
            message: "Student record updated in MongoDB successfully",
            data: student
        });
    } catch (err) {
        console.error("[Student API] Update error:", err);
        return res.status(500).json({ success: false, message: "Error updating student: " + err.message });
    }
});

// @route   DELETE /api/students/:id
// @desc    Delete student and optionally clean up their records
router.delete("/:id", requireRoles("Super Admin", "Admin", "Principal"), async (req, res) => {
    try {
        const student = await Student.findOneAndDelete({ id: req.params.id });
        if (!student) {
            return res.status(404).json({ success: false, message: "Student not found with ID: " + req.params.id });
        }

        // Clean up linked fee account
        await Fee.findOneAndDelete({ studentId: req.params.id });

        // Clean up linked attendance records
        await Attendance.deleteMany({ studentId: req.params.id });

        return res.status(200).json({
            success: true,
            message: `Student ${req.params.id} and associated records deleted from MongoDB`
        });
    } catch (err) {
        console.error("[Student API] Delete error:", err);
        return res.status(500).json({ success: false, message: "Error deleting student: " + err.message });
    }
});

module.exports = router;
