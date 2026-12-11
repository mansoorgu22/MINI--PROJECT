// ==========================================================
// SMART SCHOOL ERP - NOTIFICATION MANAGEMENT MODULE
// File: notifications.js
// Alert filtering, mark as read, delete, unread badges,
// and real-time event telemetry
// ==========================================================

(function () {
    "use strict";

    var NOTIF_KEY = "erpNotifications";

    // ---------- Update Top KPI Cards ----------
    function updateNotifStats(notifs) {
        var total = notifs.length;
        var unread = notifs.filter(function (n) { return !n.read; }).length;
        var read = total - unread;

        setText("totalNotifCount", total);
        setText("unreadNotifCount", unread);
        setText("readNotifCount", read);

        if (window.ERP && window.ERP.updateNotifBadge) {
            window.ERP.updateNotifBadge();
        }
    }

    function setText(id, val) {
        var el = document.getElementById(id);
        if (el) el.textContent = val;
    }

    // ---------- Render Notifications Feed ----------
    window.renderNotificationsList = function () {
        var notifs = ERP.readStorage(NOTIF_KEY, []);
        updateNotifStats(notifs);

        var catFilter = (document.getElementById("notifFilterCategory") || {}).value || "";
        var statusFilter = (document.getElementById("notifFilterStatus") || {}).value || "";
        var search = ((document.getElementById("notifSearchInput") || {}).value || "").toLowerCase().trim();

        var filtered = notifs.filter(function (n) {
            if (catFilter && n.category !== catFilter) return false;
            if (statusFilter === "unread" && n.read) return false;
            if (statusFilter === "read" && !n.read) return false;

            if (search) {
                var queryStr = (n.title + " " + n.message + " " + n.category).toLowerCase();
                if (queryStr.indexOf(search) === -1) return false;
            }
            return true;
        });

        var container = document.getElementById("notificationsContainer");
        if (!container) return;
        container.innerHTML = "";

        if (filtered.length === 0) {
            container.innerHTML = '<div class="panel" style="text-align:center; padding:50px; color:#94a3b8;"><i class="fa-solid fa-bell-slash" style="font-size:36px; margin-bottom:12px; display:block;"></i>No notifications found matching your selection.</div>';
            return;
        }

        filtered.forEach(function (n) {
            var iconBoxClass = "blue";
            var iconClass = "fa-circle-info";
            if (n.severity === "success") { iconBoxClass = "green"; iconClass = "fa-circle-check"; }
            else if (n.severity === "warning") { iconBoxClass = "orange"; iconClass = "fa-triangle-exclamation"; }
            else if (n.severity === "danger") { iconBoxClass = "purple"; iconClass = "fa-circle-xmark"; }

            var catBadgeClass = "badge-info";
            var catLabel = "System";
            if (n.category === "attendance") { catBadgeClass = "badge-present"; catLabel = "Attendance Event"; }
            else if (n.category === "infrastructure") { catBadgeClass = "badge-maintenance"; catLabel = "Infrastructure"; }

            var timeFormatted = "";
            try {
                var d = new Date(n.timestamp);
                timeFormatted = isNaN(d.getTime()) ? "" : d.toLocaleDateString() + " " + d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
            } catch (e) {
                timeFormatted = "";
            }

            var card = document.createElement("div");
            card.className = "notif-card" + (n.read ? "" : " unread");

            var markBtn = n.read
                ? ''
                : '<button class="btn btn-outline btn-sm" onclick="markNotificationAsRead(\'' + escapeHTML(n.id) + '\')" title="Mark as Read"><i class="fa-solid fa-check"></i> Read</button>';

            card.innerHTML = [
                '<div class="notif-icon-box ' + iconBoxClass + '">',
                '   <i class="fa-solid ' + iconClass + '"></i>',
                '</div>',
                '<div class="notif-body">',
                '   <div class="notif-body-header">',
                '       <h4 class="notif-title">' + escapeHTML(n.title) + '</h4>',
                '       <span class="badge ' + catBadgeClass + '">' + catLabel + '</span>',
                '   </div>',
                '   <p class="notif-message">' + escapeHTML(n.message) + '</p>',
                '   <div class="notif-footer">',
                '       <span><i class="fa-regular fa-clock"></i> ' + timeFormatted + '</span>',
                '       <span>' + (n.read ? '<i class="fa-solid fa-check"></i> Read' : '<strong style="color:var(--primary);"><i class="fa-solid fa-circle" style="font-size:7px;"></i> Unread</strong>') + '</span>',
                '   </div>',
                '</div>',
                '<div class="notif-actions">',
                markBtn,
                '   <button class="btn btn-outline btn-sm" style="color:var(--danger);" onclick="deleteNotification(\'' + escapeHTML(n.id) + '\')" title="Delete"><i class="fa-solid fa-trash"></i></button>',
                '</div>'
            ].join("");

            container.appendChild(card);
        });
    };

    function escapeHTML(str) {
        if (!str) return "";
        return String(str)
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#39;");
    }

    // ---------- Notification Actions ----------
    window.markNotificationAsRead = function (id) {
        var notifs = ERP.readStorage(NOTIF_KEY, []);
        var item = notifs.find(function (n) { return n.id === id; });
        if (item) {
            item.read = true;
            if (window.ERP && window.ERP.api) {
                window.ERP.api.patch("/notifications/" + encodeURIComponent(id) + "/read").catch(function () {});
            }
            ERP.writeStorage(NOTIF_KEY, notifs);
            renderNotificationsList();
        }
    };

    window.markAllNotificationsRead = function () {
        var notifs = ERP.readStorage(NOTIF_KEY, []);
        notifs.forEach(function (n) { n.read = true; });
        if (window.ERP && window.ERP.api) {
            window.ERP.api.patch("/notifications/read-all").catch(function () {});
        }
        ERP.writeStorage(NOTIF_KEY, notifs);
        ERP.showToast("All notifications marked as read.", "success");
        renderNotificationsList();
    };

    window.deleteNotification = function (id) {
        var notifs = ERP.readStorage(NOTIF_KEY, []);
        var filtered = notifs.filter(function (n) { return n.id !== id; });
        if (window.ERP && window.ERP.api) {
            window.ERP.api.delete("/notifications/" + encodeURIComponent(id)).catch(function () {});
        }
        ERP.writeStorage(NOTIF_KEY, filtered);
        ERP.showToast("Notification deleted.", "info");
        renderNotificationsList();
    };

    window.clearAllNotifications = function () {
        if (!confirm("Are you sure you want to clear all notifications?")) return;
        if (window.ERP && window.ERP.api) {
            window.ERP.api.delete("/notifications").catch(function () {});
        }
        ERP.writeStorage(NOTIF_KEY, []);
        ERP.showToast("All notifications cleared.", "danger");
        renderNotificationsList();
    };

    // ---------- Initialization ----------
    document.addEventListener("DOMContentLoaded", function () {
        renderNotificationsList();
    });

    window.addEventListener("storage", function (e) {
        if (!e || e.key === NOTIF_KEY || e.key === null) {
            renderNotificationsList();
        }
    });

    window.addEventListener("erp_data_updated", renderNotificationsList);

})();
