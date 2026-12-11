const express = require("express");
const router = express.Router();
const { requireAuth, requireRoles } = require("../middleware/authMiddleware");
const Student = require("../models/Student");
const Attendance = require("../models/Attendance");
const Infrastructure = require("../models/Infrastructure");
const Fee = require("../models/Fee");
const Notification = require("../models/Notification");
const Teacher = require("../models/Teacher");
const AcademicClass = require("../models/AcademicClass");
const Centre = require("../models/Centre");

const getTodayStr = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

router.use(requireAuth);

// @route   GET /api/stats/dashboard
// @desc    Calculate real-time executive dashboard metrics from MongoDB records
router.get("/dashboard", requireRoles("Super Admin", "Admin", "Principal", "Auditor"), async (req, res) => {
    try {
        const todayStr = getTodayStr();

        // 1. Students / Trainees
        const totalStudents = await Student.countDocuments();
        const activeStudents = await Student.countDocuments({ status: "Active" });
        const registeredFacesCount = await Student.countDocuments({ faceRegistered: true });

        // 2. Faculty / Teachers & Classes
        const totalTeachers = await Teacher.countDocuments();
        const activeTeachers = await Teacher.countDocuments({ status: "Active" });
        const totalClasses = await AcademicClass.countDocuments();

        // 3. Attendance Today (distinct active/registered students)
        const todayRecords = await Attendance.find({ date: todayStr });
        const presentIds = new Set(
            todayRecords
                .filter(r => r.status === "Present" || r.status === "Late")
                .map(r => String(r.studentId || "").trim().toLowerCase())
                .filter(Boolean)
        );
        const presentToday = Math.min(presentIds.size, activeStudents || presentIds.size);
        const absentToday = activeStudents > presentToday ? activeStudents - presentToday : 0;
        const attendanceRate = activeStudents > 0 ? Math.min(100, Math.round((presentToday / activeStudents) * 100)) : 0;

        // 3. Infrastructure Compliance & Centres
        const totalCentres = await Centre.countDocuments();
        const activeCentres = await Centre.countDocuments({ status: "Active" });
        const infraItems = await Infrastructure.find();
        const totalInfra = infraItems.length;
        const activeInfra = infraItems.filter(i => i.status === "Active").length;
        const attentionInfra = infraItems.filter(i => i.status === "Needs Attention" || i.status === "Under Maintenance").length;
        const infraCompliance = totalInfra > 0 ? Math.round((activeInfra / totalInfra) * 100) : 0;

        // 4. Financial & Fee Ledgers
        const feeAccounts = await Fee.find();
        let totalFeeExpected = 0;
        let totalFeeCollected = 0;

        feeAccounts.forEach(f => {
            totalFeeExpected += Number(f.totalFees) || 0;
            if (Array.isArray(f.payments)) {
                f.payments.forEach(p => {
                    totalFeeCollected += Number(p.amount) || 0;
                });
            }
        });
        const totalFeePending = totalFeeExpected > totalFeeCollected ? totalFeeExpected - totalFeeCollected : 0;

        // 5. 7-Day Attendance Trend
        const now = new Date();
        const trendDates = [];
        for (let offset = 6; offset >= 0; offset--) {
            const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - offset);
            trendDates.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`);
        }

        const pastRecords = await Attendance.find({ date: { $in: trendDates } });
        const trendMap = {};
        trendDates.forEach(dt => { trendMap[dt] = 0; });
        pastRecords.forEach(r => {
            if (r.status === "Present" && trendMap[r.date] !== undefined) {
                trendMap[r.date]++;
            }
        });

        const weeklyTrends = trendDates.map(dt => {
            const dateObj = new Date(dt);
            const dayLabel = dateObj.toLocaleDateString("en-IN", { weekday: "short" });
            return {
                date: dt,
                day: dayLabel,
                presentCount: trendMap[dt] || 0
            };
        });

        // 6. Batch Distribution
        const allStudents = await Student.find({}, "studentClass");
        const batchMap = {};
        allStudents.forEach(s => {
            const b = s.studentClass || "Other";
            batchMap[b] = (batchMap[b] || 0) + 1;
        });

        // 7. Recent AI Face Terminal Logs (latest 6)
        const recentFaceLogs = await Attendance.find().sort({ createdAt: -1, date: -1 }).limit(6);

        // 8. Active Alerts
        const unreadAlertsCount = await Notification.countDocuments({ read: false });

        return res.status(200).json({
            success: true,
            timestamp: new Date(),
            metrics: {
                totalStudents,
                activeStudents,
                registeredFacesCount,
                totalTeachers,
                activeTeachers,
                totalClasses,
                totalCentres,
                activeCentres,
                attendanceToday: {
                    date: todayStr,
                    present: presentToday,
                    absent: absentToday,
                    rate: attendanceRate
                },
                infrastructure: {
                    total: totalInfra,
                    active: activeInfra,
                    needsAttention: attentionInfra,
                    complianceRate: infraCompliance
                },
                finances: {
                    expected: totalFeeExpected,
                    collected: totalFeeCollected,
                    pending: totalFeePending
                },
                weeklyTrends,
                batchDistribution: batchMap,
                unreadAlertsCount,
                recentFaceLogs
            }
        });
    } catch (err) {
        console.error("[Stats API] Dashboard metrics error:", err);
        return res.status(500).json({ success: false, message: "Error calculating stats: " + err.message });
    }
});

module.exports = router;
