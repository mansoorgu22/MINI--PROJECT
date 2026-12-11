const express = require("express");
const router = express.Router();
const Notification = require("../models/Notification");
const { requireAuth, requireRoles } = require("../middleware/authMiddleware");

router.use(requireAuth);

// @route   GET /api/notifications
// @desc    Get all notifications sorted newest first
router.get("/", async (req, res) => {
    try {
        const notifs = await Notification.find().sort({ timestamp: -1 });
        const unreadCount = notifs.filter(n => !n.read).length;
        return res.status(200).json({
            success: true,
            count: notifs.length,
            unreadCount,
            data: notifs
        });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
});

// @route   POST /api/notifications
// @desc    Add a new notification / alert
router.post("/", requireRoles("Super Admin", "Admin", "Principal", "Accountant", "Faculty", "Trainer", "Teacher"), async (req, res) => {
    try {
        const { title, message, category, severity } = req.body;

        if (!title || !message) {
            return res.status(400).json({ success: false, message: "Title and message are required" });
        }

        const newNotif = new Notification({
            id: "NOTIF-" + Date.now() + "-" + Math.floor(Math.random() * 1000),
            title,
            message,
            category: category || "system",
            severity: severity || "info",
            timestamp: new Date(),
            read: false
        });

        await newNotif.save();

        return res.status(201).json({
            success: true,
            message: "Notification created in MongoDB",
            data: newNotif
        });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
});

// @route   PATCH /api/notifications/:id/read
// @desc    Mark a notification as read
router.patch("/:id/read", async (req, res) => {
    try {
        const notif = await Notification.findOneAndUpdate(
            { id: req.params.id },
            { $set: { read: true } },
            { new: true }
        );
        if (!notif) {
            return res.status(404).json({ success: false, message: "Notification not found" });
        }
        return res.status(200).json({ success: true, data: notif });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
});

// @route   PATCH /api/notifications/read-all
// @desc    Mark all notifications as read
router.patch("/read-all", async (req, res) => {
    try {
        await Notification.updateMany({ read: false }, { $set: { read: true } });
        return res.status(200).json({ success: true, message: "All notifications marked as read" });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
});

// @route   DELETE /api/notifications/:id
// @desc    Delete a notification
router.delete("/:id", requireRoles("Super Admin", "Admin", "Principal"), async (req, res) => {
    try {
        const notif = await Notification.findOneAndDelete({ id: req.params.id });
        if (!notif) {
            return res.status(404).json({ success: false, message: "Notification not found" });
        }
        return res.status(200).json({ success: true, message: "Notification deleted" });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
});

// @route   DELETE /api/notifications
// @desc    Clear all notifications
router.delete("/", requireRoles("Super Admin", "Admin", "Principal"), async (req, res) => {
    try {
        await Notification.deleteMany({});
        return res.status(200).json({ success: true, message: "All notifications cleared from MongoDB" });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
});

module.exports = router;
