const express = require("express");
const router = express.Router();
const Infrastructure = require("../models/Infrastructure");
const { requireAuth, requireRoles } = require("../middleware/authMiddleware");

router.use(requireAuth);

// @route   GET /api/infrastructure
// @desc    Get all infrastructure assets with optional filters
router.get("/", requireRoles("Super Admin", "Admin", "Principal", "Auditor"), async (req, res) => {
    try {
        const { type, condition, status, centreId, search } = req.query;
        let query = {};

        if (type && type !== "All") query.type = type;
        if (condition && condition !== "All") query.condition = condition;
        if (status && status !== "All") query.status = status;
        if (centreId) query.centreId = centreId;

        if (search && search.trim()) {
            const s = search.trim();
            query.$or = [
                { name: { $regex: s, $options: "i" } },
                { id: { $regex: s, $options: "i" } },
                { room: { $regex: s, $options: "i" } },
                { notes: { $regex: s, $options: "i" } }
            ];
        }

        const items = await Infrastructure.find(query).sort({ id: 1 });
        return res.status(200).json({
            success: true,
            count: items.length,
            data: items
        });
    } catch (err) {
        console.error("[Infra API] Get error:", err);
        return res.status(500).json({ success: false, message: "Error fetching infrastructure: " + err.message });
    }
});

// @route   GET /api/infrastructure/summary/compliance
// @desc    Calculate real-time infrastructure compliance score and breakdown
router.get("/summary/compliance", requireRoles("Super Admin", "Admin", "Principal", "Auditor"), async (req, res) => {
    try {
        const items = await Infrastructure.find();
        const total = items.length;

        if (total === 0) {
            return res.status(200).json({
                success: true,
                total: 0,
                complianceScore: 100,
                activeCount: 0,
                maintenanceCount: 0,
                breakdown: {}
            });
        }

        const activeCount = items.filter(i => i.status === "Active").length;
        const maintenanceCount = items.filter(i => i.status === "Needs Attention" || i.status === "Under Maintenance").length;
        const goodConditionCount = items.filter(i => i.condition === "Good").length;

        // Compliance calculation based on active assets and condition
        const complianceScore = Math.round((activeCount / total) * 100);

        // Group by type
        const breakdown = {};
        items.forEach(i => {
            if (!breakdown[i.type]) {
                breakdown[i.type] = { total: 0, active: 0, good: 0 };
            }
            breakdown[i.type].total++;
            if (i.status === "Active") breakdown[i.type].active++;
            if (i.condition === "Good") breakdown[i.type].good++;
        });

        return res.status(200).json({
            success: true,
            total,
            activeCount,
            maintenanceCount,
            complianceScore,
            goodConditionCount,
            breakdown
        });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
});

// @route   GET /api/infrastructure/:id
// @desc    Get single asset by ID
router.get("/:id", requireRoles("Super Admin", "Admin", "Principal", "Auditor"), async (req, res) => {
    try {
        const item = await Infrastructure.findOne({ id: req.params.id });
        if (!item) {
            return res.status(404).json({ success: false, message: "Asset not found: " + req.params.id });
        }
        return res.status(200).json({ success: true, data: item });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
});

// @route   POST /api/infrastructure
// @desc    Add a new infrastructure asset to MongoDB
router.post("/", requireRoles("Super Admin", "Admin", "Principal"), async (req, res) => {
    try {
        const data = req.body;

        if (!data.name || !data.type) {
            return res.status(400).json({ success: false, message: "Asset name and type are required" });
        }

        if (!data.id) {
            const count = await Infrastructure.countDocuments();
            data.id = `INF-${count + 101}`;
        }

        const existing = await Infrastructure.findOne({ id: data.id });
        if (existing) {
            return res.status(400).json({ success: false, message: `Asset ID ${data.id} already exists` });
        }

        const newItem = new Infrastructure(data);
        await newItem.save();

        return res.status(201).json({
            success: true,
            message: "Infrastructure asset registered in MongoDB",
            data: newItem
        });
    } catch (err) {
        console.error("[Infra API] Create error:", err);
        return res.status(500).json({ success: false, message: "Error saving asset: " + err.message });
    }
});

// @route   PUT /api/infrastructure/:id
// @desc    Update infrastructure status, condition, or inspection notes
router.put("/:id", requireRoles("Super Admin", "Admin", "Principal"), async (req, res) => {
    try {
        const updateData = req.body;
        delete updateData._id;

        const updated = await Infrastructure.findOneAndUpdate(
            { id: req.params.id },
            { $set: updateData },
            { new: true, runValidators: true }
        );

        if (!updated) {
            return res.status(404).json({ success: false, message: "Asset not found: " + req.params.id });
        }

        return res.status(200).json({
            success: true,
            message: "Asset updated in MongoDB successfully",
            data: updated
        });
    } catch (err) {
        console.error("[Infra API] Update error:", err);
        return res.status(500).json({ success: false, message: "Error updating asset: " + err.message });
    }
});

// @route   DELETE /api/infrastructure/:id
// @desc    Delete infrastructure asset
router.delete("/:id", requireRoles("Super Admin", "Admin", "Principal"), async (req, res) => {
    try {
        const deleted = await Infrastructure.findOneAndDelete({ id: req.params.id });
        if (!deleted) {
            return res.status(404).json({ success: false, message: "Asset not found: " + req.params.id });
        }
        return res.status(200).json({ success: true, message: "Asset deleted from MongoDB" });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
});

module.exports = router;
