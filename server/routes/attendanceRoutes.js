const express = require("express");
const router = express.Router();
const Attendance = require("../models/Attendance");
const Student = require("../models/Student");
const { requireAuth, requireRoles } = require("../middleware/authMiddleware");

router.use(requireAuth);

// Helper to format today's date canonical YYYY-MM-DD
const getTodayStr = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

// @route   GET /api/attendance
// @desc    Get attendance records with date, studentId, session, and status filters
router.get("/", requireRoles("Super Admin", "Admin", "Principal", "Faculty", "Trainer", "Teacher", "Auditor"), async (req, res) => {
    try {
        const { date, studentId, startDate, endDate, status, centreId, session, limit } = req.query;
        let query = {};

        if (date) {
            query.date = date;
        } else if (startDate || endDate) {
            query.date = {};
            if (startDate) query.date.$gte = startDate;
            if (endDate) query.date.$lte = endDate;
        }

        if (studentId) {
            query.studentId = studentId;
        }

        if (status && status !== "All") {
            query.status = status;
        }

        if (centreId) {
            query.centreId = centreId;
        }

        if (session && session !== "All") {
            query.session = session;
        }

        let queryBuilder = Attendance.find(query).sort({ date: -1, createdAt: -1 });
        if (limit) {
            queryBuilder = queryBuilder.limit(parseInt(limit, 10));
        }

        const records = await queryBuilder.exec();
        return res.status(200).json({
            success: true,
            count: records.length,
            data: records
        });
    } catch (err) {
        console.error("[Attendance API] Get error:", err);
        return res.status(500).json({ success: false, message: "Error fetching attendance: " + err.message });
    }
});

// @route   GET /api/attendance/today
// @desc    Get today's attendance summary and records
router.get("/today", requireRoles("Super Admin", "Admin", "Principal", "Faculty", "Trainer", "Teacher", "Auditor"), async (req, res) => {
    try {
        const todayStr = getTodayStr();
        const records = await Attendance.find({ date: todayStr });
        const totalStudents = await Student.countDocuments({ status: "Active" });

        const presentIds = new Set(
            records
                .filter(r => r.status === "Present" || r.status === "Late")
                .map(r => String(r.studentId || "").trim().toLowerCase())
                .filter(Boolean)
        );
        const presentCount = Math.min(presentIds.size, totalStudents || presentIds.size);
        const absentCount = totalStudents - presentCount;
        const attendanceRate = totalStudents > 0 ? Math.min(100, Math.round((presentCount / totalStudents) * 100)) : 0;

        return res.status(200).json({
            success: true,
            date: todayStr,
            totalStudents,
            presentCount,
            absentCount: absentCount > 0 ? absentCount : 0,
            attendanceRate,
            records
        });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
});

// @route   POST /api/attendance
// @desc    Record or regularize an attendance entry (from AI Face scan or manual entry)
router.post("/", requireRoles("Super Admin", "Admin", "Principal", "Faculty", "Trainer", "Teacher"), async (req, res) => {
    try {
        const data = req.body;

        if (!data.studentId && !data.id) {
            return res.status(400).json({ success: false, message: "Student ID is required" });
        }

        const sId = String(data.studentId || data.id).trim();
        const recordDate = String(data.date || getTodayStr()).trim();
        const sessionName = (data.session && String(data.session).trim()) || "Regular Session";
        const isAutomatedScan = /face/i.test(String(data.source || "")) && !data.allowOverwrite;

        // Enforce strict registration check: Only registered students can have attendance recorded
        const stu = await Student.findOne({ id: sId });
        if (!stu) {
            return res.status(400).json({
                success: false,
                message: `Attendance rejected: Student ${sId} is not registered in the system database.`
            });
        }

        // Check active eligibility on automated recognition scans
        const stuStatus = String(stu.status || "Active").toLowerCase();
        if (isAutomatedScan && ["inactive", "suspended", "dropped", "graduated"].includes(stuStatus)) {
            return res.status(403).json({
                success: false,
                message: `Student status is '${stu.status}' and is not eligible for active attendance.`
            });
        }

        const studentName = stu.name || data.name;
        const sessionSlug = sessionName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
        const generatedId = data.recordId || (
            sessionName === "Regular Session"
                ? `ATT-${recordDate}-${sId}`
                : `ATT-${recordDate}-${sId}-${sessionSlug}`
        );

        const sessionMatch = sessionName === "Regular Session"
            ? { $or: [{ session: "Regular Session" }, { session: { $exists: false } }, { session: "" }] }
            : { session: sessionName };

        // Check if attendance already marked for this student on this date and session
        const existing = await Attendance.findOne({
            $or: [
                { id: generatedId },
                { studentId: sId, date: recordDate, ...sessionMatch }
            ]
        });

        if (existing) {
            if (isAutomatedScan) {
                return res.status(200).json({
                    success: true,
                    duplicate: true,
                    alreadyMarked: true,
                    message: `Attendance already marked for ${studentName} on ${recordDate} (${sessionName})`,
                    data: existing
                });
            }

            // Explicit manual update / regularization
            existing.status = data.status || "Present";
            existing.time = data.time || existing.time || new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
            existing.source = data.source || existing.source || "AI Face Terminal";
            existing.session = sessionName;
            existing.confidence = data.confidence !== undefined ? data.confidence : existing.confidence;
            if (data.notes !== undefined) existing.notes = data.notes;
            await existing.save();

            return res.status(200).json({
                success: true,
                updated: true,
                message: `Attendance updated for ${studentName} on ${recordDate} (${sessionName})`,
                data: existing
            });
        }

        const newRecord = new Attendance({
            id: generatedId,
            studentId: sId,
            name: studentName,
            date: recordDate,
            time: data.time || new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
            status: data.status || "Present",
            source: data.source || "AI Face Terminal",
            session: sessionName,
            centreId: data.centreId || stu.centreId || "C001",
            centreName: data.centreName || stu.centreName || "Downtown AI Tech Lab",
            confidence: data.confidence !== undefined ? data.confidence : 0.95,
            notes: data.notes || ""
        });

        await newRecord.save();

        return res.status(201).json({
            success: true,
            message: `Attendance marked successfully for ${studentName} (${newRecord.status})`,
            data: newRecord
        });
    } catch (err) {
        console.error("[Attendance API] Create error:", err);
        return res.status(500).json({ success: false, message: "Error saving attendance: " + err.message });
    }
});

// @route   POST /api/attendance/bulk
// @desc    Bulk save attendance records (for manual attendance sheet or class batch)
router.post("/bulk", requireRoles("Super Admin", "Admin", "Principal", "Faculty", "Trainer", "Teacher"), async (req, res) => {
    try {
        const { records } = req.body;
        if (!Array.isArray(records) || records.length === 0) {
            return res.status(400).json({ success: false, message: "Records array is required" });
        }

        const saved = [];
        for (const item of records) {
            const sId = item.studentId || item.id;
            if (!sId) continue;

            // Only process attendance for registered students
            const stuExists = await Student.findOne({ id: sId });
            if (!stuExists) continue;

            const rDate = item.date || getTodayStr();
            const rSession = (item.session && String(item.session).trim()) || "Regular Session";
            const recId = item.id && item.id.startsWith("ATT-") ? item.id : `ATT-${rDate}-${sId}`;

            const updated = await Attendance.findOneAndUpdate(
                { id: recId },
                {
                    $set: {
                        id: recId,
                        studentId: sId,
                        name: stuExists.name || item.name,
                        date: rDate,
                        time: item.time || "09:00 AM",
                        status: item.status || "Present",
                        source: item.source || "Manual Regularization",
                        session: rSession,
                        centreId: item.centreId || stuExists.centreId || "C001",
                        notes: item.notes || ""
                    }
                },
                { upsert: true, new: true }
            );
            saved.push(updated);
        }

        return res.status(200).json({
            success: true,
            message: `Successfully processed ${saved.length} attendance records in MongoDB`,
            count: saved.length,
            data: saved
        });
    } catch (err) {
        console.error("[Attendance API] Bulk error:", err);
        return res.status(500).json({ success: false, message: "Error in bulk attendance: " + err.message });
    }
});

// @route   PUT /api/attendance/:id
// @desc    Update single attendance record
router.put("/:id", requireRoles("Super Admin", "Admin", "Principal", "Faculty", "Trainer", "Teacher"), async (req, res) => {
    try {
        const updated = await Attendance.findOneAndUpdate(
            { id: req.params.id },
            { $set: req.body },
            { new: true }
        );
        if (!updated) {
            return res.status(404).json({ success: false, message: "Attendance record not found" });
        }
        return res.status(200).json({ success: true, data: updated });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
});

// @route   DELETE /api/attendance/:id
// @desc    Delete attendance record
router.delete("/:id", requireRoles("Super Admin", "Admin", "Principal"), async (req, res) => {
    try {
        const deleted = await Attendance.findOneAndDelete({ id: req.params.id });
        if (!deleted) {
            return res.status(404).json({ success: false, message: "Record not found" });
        }
        return res.status(200).json({ success: true, message: "Attendance record deleted from MongoDB" });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
});

module.exports = router;
