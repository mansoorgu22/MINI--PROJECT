// ==========================================================
// SMART SCHOOL ERP - LIVE MONITORING MODULE
// File: live-monitoring.js
// Centre-wise live attendance oversight, real-time sync,
// pending attendance detection, and student search/filters
// ==========================================================

(function () {
    "use strict";

    var STUDENTS_KEY = "registeredFaces";
    var RECORDS_KEY = "faceAttendanceRecords";
    var CENTRES_KEY = "erpCentres";

    // ---------- Populate Centre Dropdown ----------
    function initCentresDropdown() {
        var centres = ERP.readStorage(CENTRES_KEY, []);
        var sel = document.getElementById("monFilterCentre");
        if (!sel) return;
        var current = sel.value;
        sel.innerHTML = '<option value="">All Centres</option>';
        centres.forEach(function (c) {
            var opt = document.createElement("option");
            opt.value = c.id;
            opt.textContent = c.name;
            sel.appendChild(opt);
        });
        sel.value = current;
    }

    // ---------- Update Top Aggregate KPI Cards ----------
    function updateAggregateStats(centres, students, records, targetDate) {
        var totalCentres = centres.length;
        var activeCentres = centres.filter(function (c) { return c.status === "Active"; }).length;
        var inactiveCentres = totalCentres - activeCentres;

        var totalStudents = students.length;

        // Present today based on normalized canonical date
        var presentMap = {};
        records.forEach(function (r) {
            var rDate = ERP.normalizeDate(r.date || r.attendanceDate || r.timestamp || r.time);
            if (rDate === targetDate) {
                var status = String(r.status || "Present").toLowerCase();
                if (status.indexOf("absent") === -1 && status !== "a") {
                    var sId = String(r.id || "").toLowerCase();
                    if (sId) presentMap[sId] = true;
                }
            }
        });

        var presentCount = Object.keys(presentMap).length;
        var absentCount = Math.max(totalStudents - presentCount, 0);
        var percent = totalStudents > 0 ? Math.round((presentCount / totalStudents) * 100) : 0;

        setText("totalCentresCount", totalCentres);
        setText("activeCentresCount", activeCentres);
        setText("inactiveCentresCount", inactiveCentres);
        setText("totalStudentsCount", totalStudents);
        setText("presentStudentsCount", presentCount);
        setText("absentStudentsCount", absentCount);
        setText("attendancePercentVal", percent + "%");
        setText("presentRatioText", percent + "% completed");
        setText("radarActiveCentres", activeCentres + "/" + totalCentres);
        setText("radarPresentRate", percent + "%");
    }

    function setText(id, val) {
        var el = document.getElementById(id);
        if (!el) return;
        if (window.ERP3D && typeof window.ERP3D.animateStatText === "function" &&
            (id !== "presentRatioText" && id !== "radarActiveCentres")) {
            window.ERP3D.animateStatText(el, val);
        } else {
            el.textContent = val;
        }
    }

    // ---------- Render Centre-Wise Telemetry Cards ----------
    function renderCentreCards(centres, students, records, targetDate) {
        var container = document.getElementById("centreCardsContainer");
        if (!container) return;
        container.innerHTML = "";

        centres.forEach(function (centre) {
            // Find students belonging to this centre (or fallback to C001 for legacy unassigned students)
            var centreStudents = students.filter(function (s) {
                var cId = s.centreId || "C001";
                return cId === centre.id;
            });

            var totalInCentre = centreStudents.length;

            // Find present records for this centre on targetDate
            var presentInCentre = 0;
            var lastTime = "No records today";

            var centreRecords = records.filter(function (r) {
                var rDate = ERP.normalizeDate(r.date || r.attendanceDate || r.timestamp || r.time);
                if (rDate !== targetDate) return false;
                var rCentreId = r.centreId || (centreStudents.some(function(s){ return String(s.id).toLowerCase() === String(r.id).toLowerCase(); }) ? centre.id : "C001");
                return rCentreId === centre.id;
            });

            // Count unique students present
            var markedMap = {};
            centreRecords.forEach(function (r) {
                var sId = String(r.id).toLowerCase();
                markedMap[sId] = true;
                if (r.time) lastTime = r.time;
            });

            presentInCentre = Object.keys(markedMap).length;
            var absentInCentre = Math.max(totalInCentre - presentInCentre, 0);
            var centrePct = totalInCentre > 0 ? Math.round((presentInCentre / totalInCentre) * 100) : 0;

            var statusBadge = centre.status === "Active" 
                ? '<span class="badge badge-active"><i class="fa-solid fa-circle-check"></i> Active</span>' 
                : '<span class="badge badge-inactive"><i class="fa-solid fa-circle-xmark"></i> Inactive</span>';

            var pendingBadge = "";
            if (centre.status === "Active" && totalInCentre > 0 && centrePct < 100) {
                pendingBadge = '<span class="badge badge-warning"><i class="fa-solid fa-clock"></i> Attendance Pending</span>';
            } else if (centre.status === "Active" && totalInCentre > 0 && centrePct === 100) {
                pendingBadge = '<span class="badge badge-active"><i class="fa-solid fa-check-double"></i> Attendance Completed</span>';
            }

            var card = document.createElement("div");
            card.className = "centre-card holo-border-glow";
            card.innerHTML = [
                '<div class="centre-card-header">',
                '   <div>',
                '       <h3>' + escapeHTML(centre.name) + '</h3>',
                '       <span>ID: <strong>' + escapeHTML(centre.id) + '</strong> | Head: ' + escapeHTML(centre.head || "Admin") + '</span>',
                '   </div>',
                '   <div>' + statusBadge + '</div>',
                '</div>',
                '<div>' + pendingBadge + '</div>',
                '<div class="centre-card-metrics">',
                '   <div class="centre-metric-item"><p>Total Students</p><strong>' + totalInCentre + '</strong></div>',
                '   <div class="centre-metric-item"><p>Present Today</p><strong class="good">' + presentInCentre + '</strong></div>',
                '   <div class="centre-metric-item"><p>Absent Today</p><strong class="warning">' + absentInCentre + '</strong></div>',
                '   <div class="centre-metric-item"><p>Attendance Rate</p><strong>' + centrePct + '%</strong></div>',
                '</div>',
                '<div class="progress" style="height: 6px;">',
                '   <div class="progress-fill" style="width: ' + centrePct + '%;"></div>',
                '</div>',
                '<div style="font-size: 11px; color: var(--text-secondary); display: flex; justify-content: space-between;">',
                '   <span><i class="fa-solid fa-clock"></i> Last Activity:</span>',
                '   <strong>' + escapeHTML(lastTime) + '</strong>',
                '</div>'
            ].join("");

            container.appendChild(card);
        });
        if (window.ERP3D && typeof window.ERP3D.attachTilt === "function") {
            window.ERP3D.attachTilt(".centre-card, .stat-card");
        }
    }

    // ---------- Render Live Records Table ----------
    window.renderLiveRecordsTable = function () {
        var students = ERP.readStorage(STUDENTS_KEY, []);
        var records = ERP.readStorage(RECORDS_KEY, []);
        var centres = ERP.readStorage(CENTRES_KEY, []);

        var dateInput = document.getElementById("monFilterDate");
        var targetDate = dateInput ? dateInput.value : ERP.todayKey();
        if (!targetDate) targetDate = ERP.todayKey();

        var centreFilter = (document.getElementById("monFilterCentre") || {}).value || "";
        var statusFilter = (document.getElementById("monFilterStatus") || {}).value || "";
        var search = ((document.getElementById("monSearchStudent") || {}).value || "").toLowerCase().trim();

        // Update ticker text with latest record
        var ticker = document.getElementById("liveTickerText");
        if (ticker) {
            if (records.length > 0) {
                var lastRec = records[records.length - 1];
                ticker.textContent = "Latest scan: " + lastRec.name + " (" + lastRec.id + ") marked Present at " + (lastRec.centreName || "Downtown Lab") + " at " + (lastRec.time || "Recently");
            } else {
                ticker.textContent = "Awaiting live face scans from training centre biometric terminals...";
            }
        }

        // Filter actual records for target date
        var matchedRecords = records.filter(function (r) {
            var rDate = ERP.normalizeDate(r.date || r.attendanceDate || r.timestamp || r.time);
            if (rDate !== targetDate) return false;

            var rCentreId = r.centreId || "C001";
            if (centreFilter && rCentreId !== centreFilter) return false;

            var status = r.status || "Present";
            if (statusFilter && statusFilter !== status) return false;

            if (search) {
                var q = (r.id + " " + r.name + " " + (r.centreName || "")).toLowerCase();
                if (q.indexOf(search) === -1) return false;
            }
            return true;
        });

        // Also if status filter is "Absent Only" or "All", include registered students who haven't marked attendance today
        var rowsToDisplay = [];

        if (statusFilter !== "Absent") {
            matchedRecords.forEach(function (r) {
                var rSid = (window.ERP && ERP.getAttendanceRecordStudentId) ? ERP.getAttendanceRecordStudentId(r) : String(r.studentId || r.id || "").trim();
                rowsToDisplay.push({
                    id: rSid,
                    name: r.name,
                    centreName: r.centreName || "Centre 01 - Downtown AI Tech Lab",
                    date: r.date,
                    time: r.time || "-",
                    status: r.status || "Present",
                    method: "AI Facial Recognition"
                });
            });
        }

        if (statusFilter === "Absent" || (statusFilter === "" && search)) {
            // Find students who did not mark present today
            students.forEach(function (st) {
                var cId = st.centreId || "C001";
                if (centreFilter && cId !== centreFilter) return;

                var isMarked = records.some(function (r) {
                    var rDate = ERP.normalizeDate(r.date || r.attendanceDate || r.timestamp || r.time);
                    var rSid = (window.ERP && ERP.getAttendanceRecordStudentId) ? ERP.getAttendanceRecordStudentId(r) : String(r.studentId || r.id || "").trim();
                    return rDate === targetDate && rSid.toLowerCase() === String(st.id).toLowerCase();
                });

                if (!isMarked) {
                    if (search) {
                        var q = (st.id + " " + st.name + " " + (st.centreName || "")).toLowerCase();
                        if (q.indexOf(search) === -1) return;
                    }

                    rowsToDisplay.push({
                        id: st.id,
                        name: st.name,
                        centreName: st.centreName || "Centre 01 - Downtown AI Tech Lab",
                        date: targetDate,
                        time: "-",
                        status: "Absent",
                        method: "Pending Scan"
                    });
                }
            });
        }

        var tbody = document.getElementById("liveRecordsTableBody");
        if (!tbody) return;
        tbody.innerHTML = "";

        if (rowsToDisplay.length === 0) {
            tbody.innerHTML = '<tr><td colspan="7" style="text-align:center; padding:30px; color:#94a3b8;">No attendance records found for this date or filter.</td></tr>';
            return;
        }

        // Show latest scans on top
        rowsToDisplay.reverse().forEach(function (row) {
            var tr = document.createElement("tr");

            var statusBadge = row.status === "Present"
                ? '<span class="badge badge-present"><i class="fa-solid fa-circle-check"></i> Present</span>'
                : '<span class="badge badge-absent"><i class="fa-solid fa-circle-xmark"></i> Absent</span>';

            tr.innerHTML = [
                '<td><strong>' + escapeHTML(row.id) + '</strong></td>',
                '<td>' + escapeHTML(row.name) + '</td>',
                '<td>' + escapeHTML(row.centreName) + '</td>',
                '<td>' + escapeHTML(row.date) + '</td>',
                '<td>' + escapeHTML(row.time) + '</td>',
                '<td>' + statusBadge + '</td>',
                '<td><span class="badge badge-info"><i class="fa-solid fa-camera"></i> ' + escapeHTML(row.method) + '</span></td>'
            ].join("");

            tbody.appendChild(tr);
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

    // ---------- Main Refresh Function ----------
    window.refreshLiveMonitoring = function () {
        var centres = ERP.readStorage(CENTRES_KEY, []);
        var students = ERP.readStorage(STUDENTS_KEY, []);
        var records = ERP.readStorage(RECORDS_KEY, []);

        var dateInput = document.getElementById("monFilterDate");
        var targetDate = dateInput ? dateInput.value : ERP.todayKey();
        if (!targetDate) targetDate = ERP.todayKey();

        updateAggregateStats(centres, students, records, targetDate);
        renderCentreCards(centres, students, records, targetDate);
        renderLiveRecordsTable();
    };

    // ---------- Initialization & Polling ----------
    document.addEventListener("DOMContentLoaded", function () {
        var dateInput = document.getElementById("monFilterDate");
        if (dateInput) dateInput.value = ERP.todayKey();

        initCentresDropdown();
        refreshLiveMonitoring();
        if (window.ERP && typeof ERP.checkDBHealth === "function") ERP.checkDBHealth();
    });

    window.addEventListener("storage", function (e) {
        if (!e || e.key === RECORDS_KEY || e.key === STUDENTS_KEY || e.key === CENTRES_KEY || e.key === null) {
            refreshLiveMonitoring();
        }
    });

    window.addEventListener("erp_data_updated", refreshLiveMonitoring);

    // Live continuous polling every 3 seconds for active oversight
    setInterval(function () {
        refreshLiveMonitoring();
        if (window.ERP && typeof ERP.checkDBHealth === "function") ERP.checkDBHealth();
    }, 4000);

})();
