const express = require("express");
const router = express.Router();
const Centre = require("../models/Centre");
const { requireAuth, requireRoles } = require("../middleware/authMiddleware");

router.use(requireAuth);

// @route   GET /api/centres
// @desc    Get all training centres
router.get("/", async (req, res) => {
    try {
        const centres = await Centre.find().sort({ createdAt: -1 });
        return res.status(200).json({
            success: true,
            count: centres.length,
            data: centres
        });
    } catch (err) {
        console.error("[Centre API] Fetch error:", err);
        return res.status(500).json({ success: false, message: "Error fetching centres: " + err.message });
    }
});

// @route   POST /api/centres
// @desc    Register a new training centre
router.post("/", requireRoles("Super Admin", "Admin", "Principal"), async (req, res) => {
    try {
        const { id, name, location, head, contact, status } = req.body;
        if (!name) {
            return res.status(400).json({ success: false, message: "Centre name is required" });
        }
        const centreId = id || "C-" + Date.now();
        const existing = await Centre.findOne({ id: centreId });
        if (existing) {
            return res.status(409).json({ success: false, message: "Centre ID already exists" });
        }
        const centre = await Centre.create({
            id: centreId,
            name,
            location: location || "",
            head: head || "",
            contact: contact || "",
            status: status || "Active"
        });
        return res.status(201).json({
            success: true,
            message: "Centre registered successfully",
            data: centre
        });
    } catch (err) {
        console.error("[Centre API] Create error:", err);
        return res.status(500).json({ success: false, message: "Error creating centre: " + err.message });
    }
});

// @route   PUT /api/centres/:id
// @desc    Update centre details
router.put("/:id", requireRoles("Super Admin", "Admin", "Principal"), async (req, res) => {
    try {
        const { name, location, head, contact, status } = req.body;
        const centre = await Centre.findOneAndUpdate(
            { id: req.params.id },
            { $set: { id: req.params.id, name, location, head, contact, status } },
            { new: true, upsert: true, setDefaultsOnInsert: true }
        );
        if (!centre) {
            return res.status(404).json({ success: false, message: "Centre not found" });
        }
        return res.status(200).json({
            success: true,
            message: "Centre updated successfully",
            data: centre
        });
    } catch (err) {
        console.error("[Centre API] Update error:", err);
        return res.status(500).json({ success: false, message: "Error updating centre: " + err.message });
    }
});

// @route   DELETE /api/centres/:id
// @desc    Delete a training centre
router.delete("/:id", requireRoles("Super Admin", "Admin", "Principal"), async (req, res) => {
    try {
        const deleted = await Centre.findOneAndDelete({ id: req.params.id });
        if (!deleted) {
            return res.status(404).json({ success: false, message: "Centre not found" });
        }
        return res.status(200).json({
            success: true,
            message: "Centre deleted successfully",
            data: deleted
        });
    } catch (err) {
        console.error("[Centre API] Delete error:", err);
        return res.status(500).json({ success: false, message: "Error deleting centre: " + err.message });
    }
});

module.exports = router;
