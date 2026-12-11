const express = require("express");
const router = express.Router();
const AcademicClass = require("../models/AcademicClass");
const Teacher = require("../models/Teacher");
const { requireAuth, requireRoles } = require("../middleware/authMiddleware");

router.use(requireAuth);

// ---------------- CLASSES / BATCHES ----------------
router.get("/classes", async (req, res) => {
    try {
        const classes = await AcademicClass.find().sort({ id: 1 });
        return res.status(200).json({ success: true, count: classes.length, data: classes });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
});

router.post("/classes", requireRoles("Super Admin", "Admin", "Principal", "Faculty", "Trainer", "Teacher"), async (req, res) => {
    try {
        const data = req.body;
        if (!data.className) {
            return res.status(400).json({ success: false, message: "Class name is required" });
        }
        if (!data.id) {
            const count = await AcademicClass.countDocuments();
            data.id = `CLS-${String(count + 1).padStart(3, "0")}`;
        }
        // Prevent duplicate class IDs
        const existing = await AcademicClass.findOne({ id: data.id });
        if (existing) {
            return res.status(400).json({ success: false, message: `Class with ID ${data.id} already exists` });
        }
        const cls = new AcademicClass(data);
        await cls.save();
        return res.status(201).json({ success: true, message: "Class added to MongoDB", data: cls });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
});

router.put("/classes/:id", requireRoles("Super Admin", "Admin", "Principal", "Faculty", "Trainer", "Teacher"), async (req, res) => {
    try {
        delete req.body._id;
        const cls = await AcademicClass.findOneAndUpdate({ id: req.params.id }, { $set: req.body }, { new: true });
        if (!cls) return res.status(404).json({ success: false, message: "Class not found" });
        return res.status(200).json({ success: true, data: cls });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
});

router.delete("/classes/:id", requireRoles("Super Admin", "Admin", "Principal"), async (req, res) => {
    try {
        const cls = await AcademicClass.findOneAndDelete({ id: req.params.id });
        if (!cls) return res.status(404).json({ success: false, message: "Class not found" });
        return res.status(200).json({ success: true, message: "Class deleted from MongoDB" });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
});

// ---------------- TRAINERS / TEACHERS ----------------
router.get("/teachers", async (req, res) => {
    try {
        const teachers = await Teacher.find().sort({ id: 1 });
        return res.status(200).json({ success: true, count: teachers.length, data: teachers });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
});

router.post("/teachers", requireRoles("Super Admin", "Admin", "Principal"), async (req, res) => {
    try {
        const data = req.body;
        if (!data.name) {
            return res.status(400).json({ success: false, message: "Faculty/Trainer name is required" });
        }
        if (!data.id) {
            const count = await Teacher.countDocuments();
            data.id = `TCH-${String(count + 1).padStart(3, "0")}`;
        }
        // Prevent duplicate faculty records
        const existing = await Teacher.findOne({ id: data.id });
        if (existing) {
            return res.status(400).json({ success: false, message: `Faculty member with ID ${data.id} already exists` });
        }
        const teacher = new Teacher(data);
        await teacher.save();
        return res.status(201).json({ success: true, message: "Faculty member added to MongoDB", data: teacher });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
});

router.put("/teachers/:id", requireRoles("Super Admin", "Admin", "Principal"), async (req, res) => {
    try {
        delete req.body._id;
        const teacher = await Teacher.findOneAndUpdate({ id: req.params.id }, { $set: req.body }, { new: true });
        if (!teacher) return res.status(404).json({ success: false, message: "Faculty member not found with ID: " + req.params.id });
        return res.status(200).json({ success: true, data: teacher });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
});

router.delete("/teachers/:id", requireRoles("Super Admin", "Admin", "Principal"), async (req, res) => {
    try {
        const teacher = await Teacher.findOneAndDelete({ id: req.params.id });
        if (!teacher) return res.status(404).json({ success: false, message: "Faculty member not found with ID: " + req.params.id });
        return res.status(200).json({ success: true, message: "Faculty member deleted from MongoDB" });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
});

module.exports = router;
