// ==========================================================
// SMART SCHOOL ERP - ATTENDANCE MANAGEMENT CONTROLLER
// File: attendance-manage.js
// Manual attendance marking, quick Present <-> Absent toggle,
// record correction, deletion with confirmation, and real-time sync
// ==========================================================

(function () {
    "use strict";

    var STUDENTS_KEY = "registeredFaces";
    var RECORDS_KEY = "faceAttendanceRecords";
    var CENTRES_KEY = "erpCentres";

    // ---------- Load Centres into Filter & Modal ----------
    function initCentres() {
        var centres = ERP.readStorage(CENTRES_KEY, []);
        var filterSel = document.getElementById("filterCentre");
        var modalCentreSel = document.getElementById("manualCentre");

        if (filterSel) {
            var curr = filterSel.value;
            filterSel.innerHTML = '<option value="">All Centres</option>';
            centres.forEach(function (c) {
                var opt = document.createElement("option");
                opt.value = c.id;
                opt.textContent = c.name;
                filterSel.appendChild(opt);
            });
            filterSel.value = curr;
        }

        if (modalCentreSel) {
            modalCentreSel.innerHTML = "";
            centres.forEach(function (c) {
                var opt = document.createElement("option");
                opt.value = c.id;
                opt.textContent = c.name;
                modalCentreSel.appendChild(opt);
            });
        }
    }

    // ---------- Populate Students Dropdown for Manual Modal ----------
    function populateManualStudentSelect() {
        var students = ERP.readStorage(STUDENTS_KEY, []);
        var sel = document.getElementById("manualStudentSelect");
        if (!sel) return;

        sel.innerHTML = '<option value="">-- Choose Enrolled Student --</option>';
        students.forEach(function (s) {
            var opt = document.createElement("option");
            opt.value = s.id;
            var dept = s.studentClass || s.department || "";
            var prog = s.course || s.programme || "";
            var label = [s.id + " - " + s.name, dept, prog].filter(Boolean).join(" · ");
            opt.textContent = label;
            sel.appendChild(opt);
        });
    }

    window.onManualStudentChange = function () {
        var sel = document.getElementById("manualStudentSelect");
        var students = ERP.readStorage(STUDENTS_KEY, []);
        var sId = sel ? sel.value : "";
        var student = students.find(function (s) { return String(s.id).toLowerCase() === String(sId).toLowerCase(); });
        var centreSel = document.getElementById("manualCentre");
        if (student && centreSel && student.centreId) {
            centreSel.value = student.centreId;
        }
    };

    // ---------- Main Render Table & Dashboard Stats ----------
    window.renderAttendanceTable = function () {
        var students = ERP.readStorage(STUDENTS_KEY, []);
        var records = ERP.readStorage(RECORDS_KEY, []);
        var centres = ERP.readStorage(CENTRES_KEY, []);

        var dateInput = document.getElementById("filterDate");
        var selectedDate = dateInput ? dateInput.value : ERP.todayKey();
        if (!selectedDate) selectedDate = ERP.todayKey();

        var classFilter = (document.getElementById("filterClass") || {}).value || "";
        var centreFilter = (document.getElementById("filterCentre") || {}).value || "";
        var statusFilter = (document.getElementById("filterStatus") || {}).value || "";
        var search = ((document.getElementById("searchStudent") || {}).value || "").toLowerCase().trim();

        var subtitle = document.getElementById("directorySubtitle");
        if (subtitle) {
            subtitle.textContent = "Showing records for " + selectedDate;
        }

        // Build composite row list for every student on the selectedDate
        var tableRows = [];

        students.forEach(function (student) {
            // Apply Department / Programme filter
            var studentDept = student.studentClass || student.department || "";
            var studentCourse = student.course || student.programme || "";
            if (classFilter && studentDept !== classFilter && studentCourse !== classFilter) return;

            // Apply Centre filter
            var studentCentreId = student.centreId || "C001";
            if (centreFilter && studentCentreId !== centreFilter) return;

            // Apply Search filter
            if (search) {
                var queryStr = (student.id + " " + student.name + " " + studentDept + " " + studentCourse + " " + (student.rollNumber || "") + " " + (student.centreName || "")).toLowerCase();
                if (queryStr.indexOf(search) === -1) return;
            }

            // Find matching record on selectedDate
            var matchedRecord = records.find(function (r) {
                var rDate = ERP.normalizeDate(r.date || r.attendanceDate || r.timestamp || r.time);
                var recId = typeof ERP.getAttendanceRecordStudentId === "function" ? ERP.getAttendanceRecordStudentId(r) : (r.studentId || r.id || "");
                return rDate === selectedDate && String(recId).toLowerCase() === String(student.id).toLowerCase();
            });

            var isPresent = false;
            var recordTime = "-";
            var source = "Pending Scan";
            var actualStatus = "Absent";

            if (matchedRecord) {
                var statusStr = String(matchedRecord.status || "Present").toLowerCase();
                if (statusStr.indexOf("absent") === -1 && statusStr !== "a") {
                    isPresent = true;
                    actualStatus = "Present";
                } else {
                    actualStatus = "Absent";
                }
                recordTime = matchedRecord.time || "-";
                source = matchedRecord.source || "AI Face Recognition";
            }

            // Apply Status filter
            if (statusFilter === "Present" && !isPresent) return;
            if (statusFilter === "Absent" && isPresent) return;

            tableRows.push({
                id: student.id,
                name: student.name,
                course: studentDept ? (studentDept + (studentCourse ? " · " + studentCourse : "")) : (studentCourse || "General"),
                centreId: studentCentreId,
                centreName: student.centreName || "Centre 01 - Downtown AI Tech Lab",
                date: selectedDate,
                time: recordTime,
                status: actualStatus,
                isPresent: isPresent,
                source: source,
                hasRecord: !!matchedRecord
            });
        });

        // Calculate KPI Metrics for this date (count distinct enrolled students to avoid >100% across multiple sessions)
        var totalRegistered = students.length;
        var registeredIdSet = {};
        students.forEach(function (s) {
            if (s && s.id) registeredIdSet[String(s.id).trim().toLowerCase()] = true;
        });
        var presentStudentSet = {};
        records.forEach(function (r) {
            var rDate = ERP.normalizeDate(r.date || r.attendanceDate || r.timestamp || r.time);
            var statusStr = String(r.status || "Present").toLowerCase();
            if (rDate === selectedDate && statusStr.indexOf("absent") === -1 && statusStr !== "a") {
                var recSid = (typeof ERP.getAttendanceRecordStudentId === "function" ? ERP.getAttendanceRecordStudentId(r) : String(r.studentId || r.id || "")).trim().toLowerCase();
                if (recSid && registeredIdSet[recSid]) {
                    presentStudentSet[recSid] = true;
                }
            }
        });
        var presentToday = Object.keys(presentStudentSet).length;

        var absentToday = Math.max(totalRegistered - presentToday, 0);
        var rate = totalRegistered > 0 ? Math.round((presentToday / totalRegistered) * 100) : 0;

        setText("totalStudentsStat", totalRegistered);
        setText("presentStudentsStat", presentToday);
        setText("absentStudentsStat", absentToday);
        setText("attendanceRateStat", rate + "%");

        var progressFill = document.getElementById("statProgressFill");
        if (progressFill) progressFill.style.width = rate + "%";

        var sub = document.getElementById("presentRatioSub");
        if (sub) sub.textContent = rate + "% attendance on " + selectedDate;

        // Render Table Body
        var tbody = document.getElementById("attendanceTableBody");
        if (!tbody) return;
        tbody.innerHTML = "";

        if (tableRows.length === 0) {
            tbody.innerHTML = '<tr><td colspan="9" style="text-align:center; padding:30px; color:#94a3b8;">No student records found matching this date or filter.</td></tr>';
            return;
        }

        tableRows.forEach(function (row) {
            var tr = document.createElement("tr");

            var statusBadge = row.isPresent
                ? '<span class="badge badge-present"><i class="fa-solid fa-circle-check"></i> Present</span>'
                : '<span class="badge badge-absent"><i class="fa-solid fa-circle-xmark"></i> Absent</span>';

            var toggleButton = row.isPresent
                ? '<button class="status-toggle-btn btn-to-absent" onclick="toggleAttendanceStatus(\'' + escapeHTML(row.id) + '\', \'' + escapeHTML(row.date) + '\', \'Absent\')" title="Change to Absent"><i class="fa-solid fa-user-xmark"></i> Set Absent</button>'
                : '<button class="status-toggle-btn btn-to-present" onclick="toggleAttendanceStatus(\'' + escapeHTML(row.id) + '\', \'' + escapeHTML(row.date) + '\', \'Present\')" title="Change to Present"><i class="fa-solid fa-user-check"></i> Set Present</button>';

            tr.innerHTML = [
                '<td><strong>' + escapeHTML(row.id) + '</strong></td>',
                '<td>' + escapeHTML(row.name) + '</td>',
                '<td><span class="badge badge-info">' + escapeHTML(row.course) + '</span></td>',
                '<td>' + escapeHTML(row.centreName) + '</td>',
                '<td>' + escapeHTML(row.date) + '</td>',
                '<td>' + escapeHTML(row.time) + '</td>',
                '<td>' + statusBadge + '</td>',
                '<td><small style="color:#64748b;">' + escapeHTML(row.source) + '</small></td>',
                '<td class="actions">',
                toggleButton,
                '   <button class="btn btn-outline btn-sm" onclick="openEditAttendanceModal(\'' + escapeHTML(row.id) + '\', \'' + escapeHTML(row.date) + '\')" title="Edit Record Details"><i class="fa-solid fa-pen-to-square"></i></button>',
                '   <button class="btn btn-danger btn-sm" onclick="deleteAttendanceRecord(\'' + escapeHTML(row.id) + '\', \'' + escapeHTML(row.date) + '\')" title="Delete Attendance Entry"><i class="fa-solid fa-trash"></i></button>',
                '</td>'
            ].join("");

            tbody.appendChild(tr);
        });
    };

    function setText(id, val) {
        var el = document.getElementById(id);
        if (el) el.textContent = val;
    }

    function escapeHTML(str) {
        if (!str) return "";
        return String(str)
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#39;");
    }

    // ---------- Quick Toggle Status (Present <-> Absent) ----------
    window.toggleAttendanceStatus = function (studentId, dateStr, newStatus) {
        if (window.ERP && typeof window.ERP.isStudentEligibleForAttendance === "function") {
            var elig = ERP.isStudentEligibleForAttendance(studentId);
            if (!elig.eligible) {
                ERP.showToast(elig.reason, "danger");
                return;
            }
        }
        var records = ERP.readStorage(RECORDS_KEY, []);
        var students = ERP.readStorage(STUDENTS_KEY, []);
        var student = students.find(function (s) { return String(s.id).toLowerCase() === String(studentId).toLowerCase(); });

        var targetCanonical = ERP.normalizeDate(dateStr);
        var existingIdx = records.findIndex(function (r) {
            var rDate = ERP.normalizeDate(r.date || r.attendanceDate || r.timestamp || r.time);
            var rSid = (typeof ERP.getAttendanceRecordStudentId === "function" ? ERP.getAttendanceRecordStudentId(r) : String(r.studentId || r.id || "")).toLowerCase();
            return rDate === targetCanonical && rSid === String(studentId).toLowerCase();
        });

        var nowTime = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
        var studentName = student ? student.name : studentId;
        var centreName = student ? (student.centreName || "Centre 01 - Downtown AI Tech Lab") : "Centre 01 - Downtown AI Tech Lab";
        var centreId = student ? (student.centreId || "C001") : "C001";

        if (existingIdx !== -1) {
            // Update existing entry
            records[existingIdx].status = newStatus;
            records[existingIdx].time = nowTime;
            records[existingIdx].source = "Admin Manual Update";
        } else {
            // Create new entry
            records.push({
                id: studentId,
                studentId: studentId,
                name: studentName,
                centreId: centreId,
                centreName: centreName,
                date: dateStr,
                canonicalDate: targetCanonical,
                time: nowTime,
                status: newStatus,
                source: "Admin Manual"
            });
        }

        ERP.writeStorage(RECORDS_KEY, records);
        ERP.showToast("Updated " + studentName + " to " + newStatus, newStatus === "Present" ? "success" : "warning");

        // Notification
        ERP.addNotification({
            title: "Attendance Updated by Admin",
            message: studentName + " (" + studentId + ") marked as " + newStatus + " for " + dateStr + ".",
            category: "attendance",
            severity: newStatus === "Present" ? "success" : "warning"
        });

        renderAttendanceTable();
    };

    // ---------- Delete Attendance Record with Confirmation ----------
    window.deleteAttendanceRecord = function (studentId, dateStr) {
        var records = ERP.readStorage(RECORDS_KEY, []);
        var targetCanonical = ERP.normalizeDate(dateStr);

        var recordToDelete = records.find(function (r) {
            var rDate = ERP.normalizeDate(r.date || r.attendanceDate || r.timestamp || r.time);
            var recId = typeof ERP.getAttendanceRecordStudentId === "function" ? ERP.getAttendanceRecordStudentId(r) : (r.studentId || r.id || "");
            return rDate === targetCanonical && String(recId).toLowerCase() === String(studentId).toLowerCase();
        });

        if (!recordToDelete) {
            ERP.showToast("No recorded attendance entry to delete for this date.", "info");
            return;
        }

        if (!confirm("Are you sure you want to delete attendance record for " + recordToDelete.name + " (" + studentId + ") on " + dateStr + "?")) {
            return;
        }

        var filtered = records.filter(function (r) {
            var rDate = ERP.normalizeDate(r.date || r.attendanceDate || r.timestamp || r.time);
            var recId = typeof ERP.getAttendanceRecordStudentId === "function" ? ERP.getAttendanceRecordStudentId(r) : (r.studentId || r.id || "");
            return !(rDate === targetCanonical && String(recId).toLowerCase() === String(studentId).toLowerCase());
        });

        if (window.ERP && window.ERP.api && recordToDelete) {
            window.ERP.api.delete("/attendance/" + encodeURIComponent(recordToDelete.id || ("ATT-" + targetCanonical + "-" + studentId))).catch(function (e) {
                console.warn("[Attendance Delete API Sync]", e.message);
            });
        }

        ERP.writeStorage(RECORDS_KEY, filtered);
        ERP.showToast("Attendance entry deleted.", "danger");

        ERP.addNotification({
            title: "Attendance Record Deleted",
            message: "Attendance entry for " + recordToDelete.name + " (" + studentId + ") on " + dateStr + " was deleted by Admin.",
            category: "attendance",
            severity: "warning"
        });

        renderAttendanceTable();
    };

    // ---------- Modal 1: Mark Manual Attendance Sheet ----------
    var manualSheetState = {}; // { [studentId]: "Present" | "Absent" }

    window.openManualAttendanceModal = function () {
        initCentres();
        var dateInput = document.getElementById("filterDate");
        var targetDate = dateInput ? dateInput.value : ERP.todayKey();
        if (!targetDate) targetDate = ERP.todayKey();

        var dateEl = document.getElementById("manualDate");
        if (dateEl) dateEl.value = targetDate;

        var now = new Date();
        var timeStr = String(now.getHours()).padStart(2, "0") + ":" + String(now.getMinutes()).padStart(2, "0");
        var timeEl = document.getElementById("manualTime");
        if (timeEl) timeEl.value = timeStr;

        manualSheetState = {};
        renderManualAttendanceSheet();

        var modal = document.getElementById("manualModal");
        if (modal) modal.classList.add("active");
    };

    window.closeManualModal = function () {
        var modal = document.getElementById("manualModal");
        if (modal) modal.classList.remove("active");
    };

    window.onManualDateChange = function () {
        manualSheetState = {};
        renderManualAttendanceSheet();
    };

    window.renderManualAttendanceSheet = function () {
        var students = ERP.readStorage(STUDENTS_KEY, []);
        var records = ERP.readStorage(RECORDS_KEY, []);
        var dateEl = document.getElementById("manualDate");
        var targetDate = (dateEl && dateEl.value) ? dateEl.value : ERP.todayKey();
        var canonical = ERP.normalizeDate(targetDate);

        var tbody = document.getElementById("manualSheetTableBody");
        if (!tbody) return;

        if (students.length === 0) {
            tbody.innerHTML = '<tr><td colspan="4" style="text-align:center; padding:24px; color:var(--text-secondary);">No registered students found in database.</td></tr>';
            updateSheetCounters(0, 0, 0);
            return;
        }

        var presentCount = 0;
        var absentCount = 0;

        tbody.innerHTML = "";

        students.forEach(function (s) {
            // Find existing record on this canonical date
            var existingRecord = records.find(function (r) {
                var rDate = ERP.normalizeDate(r.date || r.attendanceDate || r.timestamp || r.time);
                var rSid = (typeof ERP.getAttendanceRecordStudentId === "function" ? ERP.getAttendanceRecordStudentId(r) : String(r.studentId || r.id || "")).toLowerCase();
                return rDate === canonical && rSid === String(s.id).toLowerCase();
            });

            var currStatus = manualSheetState[s.id];
            if (!currStatus) {
                if (existingRecord) {
                    var sStatus = String(existingRecord.status || "Present").toLowerCase();
                    currStatus = (sStatus.indexOf("absent") !== -1 || sStatus === "a") ? "Absent" : "Present";
                } else {
                    currStatus = "Present";
                }
                manualSheetState[s.id] = currStatus;
            }

            if (currStatus === "Present") {
                presentCount++;
            } else {
                absentCount++;
            }

            var cls = s.classSection || (s.studentClass ? ("Class " + s.studentClass + (s.section ? "-" + s.section : "")) : (s.course || s.department || "General"));

            var tr = document.createElement("tr");
            tr.setAttribute("data-student-row", s.id);

            tr.innerHTML = [
                '<td>',
                '   <div style="display:flex; align-items:center; gap:10px;">',
                '       <div style="width:34px; height:34px; border-radius:8px; background:var(--bg-muted); display:flex; align-items:center; justify-content:center; font-weight:700; font-size:12px; color:var(--erp-blue);">',
                escapeHTML((s.name || "ST").substring(0, 2).toUpperCase()),
                '       </div>',
                '       <div>',
                '           <strong style="color:var(--text-primary); font-size:13.5px;">' + escapeHTML(s.name) + '</strong>',
                '           <div style="font-size:11.5px; color:var(--text-secondary);">' + escapeHTML(s.id) + '</div>',
                '       </div>',
                '   </div>',
                '</td>',
                '<td>' + escapeHTML(cls) + '</td>',
                '<td>' + escapeHTML(s.rollNumber || "-") + '</td>',
                '<td style="text-align:right;">',
                '   <div class="attendance-toggle-group">',
                '       <button type="button" class="attendance-toggle-btn btn-present' + (currStatus === "Present" ? " active" : "") + '" onclick="setStudentSheetStatus(\'' + escapeHTML(s.id) + '\', \'Present\')">',
                '           <i class="fa-solid fa-check"></i> Present',
                '       </button>',
                '       <button type="button" class="attendance-toggle-btn btn-absent' + (currStatus === "Absent" ? " active" : "") + '" onclick="setStudentSheetStatus(\'' + escapeHTML(s.id) + '\', \'Absent\')">',
                '           <i class="fa-solid fa-xmark"></i> Absent',
                '       </button>',
                '   </div>',
                '</td>'
            ].join("");

            tbody.appendChild(tr);
        });

        updateSheetCounters(presentCount, absentCount, students.length);
    };

    window.setStudentSheetStatus = function (studentId, status) {
        manualSheetState[studentId] = status;

        var row = document.querySelector('tr[data-student-row="' + studentId + '"]');
        if (row) {
            var presBtn = row.querySelector(".btn-present");
            var absBtn = row.querySelector(".btn-absent");
            if (presBtn && absBtn) {
                if (status === "Present") {
                    presBtn.classList.add("active");
                    absBtn.classList.remove("active");
                } else {
                    absBtn.classList.add("active");
                    presBtn.classList.remove("active");
                }
            }
        }

        // Recompute counters
        var pCount = 0;
        var aCount = 0;
        var total = 0;
        Object.keys(manualSheetState).forEach(function (k) {
            total++;
            if (manualSheetState[k] === "Present") pCount++;
            else aCount++;
        });
        updateSheetCounters(pCount, aCount, total);
    };

    function updateSheetCounters(present, absent, total) {
        setText("sheetPresentCount", present);
        setText("sheetAbsentCount", absent);
        setText("sheetTotalCount", total);
    }

    window.markAllSheetStudents = function (status) {
        var students = ERP.readStorage(STUDENTS_KEY, []);
        students.forEach(function (s) {
            manualSheetState[s.id] = status;
        });

        document.querySelectorAll("#manualSheetTableBody tr").forEach(function (row) {
            var presBtn = row.querySelector(".btn-present");
            var absBtn = row.querySelector(".btn-absent");
            if (presBtn && absBtn) {
                if (status === "Present") {
                    presBtn.classList.add("active");
                    absBtn.classList.remove("active");
                } else {
                    absBtn.classList.add("active");
                    presBtn.classList.remove("active");
                }
            }
        });

        updateSheetCounters(status === "Present" ? students.length : 0, status === "Absent" ? students.length : 0, students.length);
    };

    window.saveManualAttendance = async function (e) {
        if (e && e.preventDefault) e.preventDefault();

        var students = ERP.readStorage(STUDENTS_KEY, []);
        if (students.length === 0) {
            ERP.showToast("No registered students found to record attendance.", "warning");
            return;
        }

        var dateStr = document.getElementById("manualDate").value;
        var timeStr = document.getElementById("manualTime").value || "09:00";
        var centreSel = document.getElementById("manualCentre");
        var centreId = centreSel ? centreSel.value : "C001";
        var centreName = (centreSel && centreSel.selectedIndex >= 0) ? centreSel.options[centreSel.selectedIndex].text : "Centre 01 - Downtown AI Tech Lab";

        if (!dateStr) {
            ERP.showToast("Please choose an attendance date.", "warning");
            return;
        }

        var canonical = ERP.normalizeDate(dateStr);
        var saveBtn = document.getElementById("saveManualSheetBtn");
        var originalBtnHtml = saveBtn ? saveBtn.innerHTML : "";
        if (saveBtn) {
            saveBtn.disabled = true;
            saveBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Saving Attendance...';
        }

        try {
            var recordsToSave = [];
            var records = ERP.readStorage(RECORDS_KEY, []);

            students.forEach(function (s) {
                var status = manualSheetState[s.id] || "Present";
                var recId = "ATT-" + canonical + "-" + s.id;

                var entry = {
                    id: recId,
                    studentId: s.id,
                    name: s.name,
                    centreId: centreId,
                    centreName: centreName,
                    date: dateStr,
                    canonicalDate: canonical,
                    time: timeStr,
                    status: status,
                    source: "Admin Manual Sheet"
                };

                recordsToSave.push(entry);

                // Upsert in local storage records (prevents duplicates)
                var existingIdx = records.findIndex(function (r) {
                    var rDate = ERP.normalizeDate(r.date || r.attendanceDate || r.timestamp || r.time);
                    var rSid = (typeof ERP.getAttendanceRecordStudentId === "function" ? ERP.getAttendanceRecordStudentId(r) : String(r.studentId || r.id || "")).toLowerCase();
                    return rDate === canonical && rSid === String(s.id).toLowerCase();
                });

                if (existingIdx !== -1) {
                    records[existingIdx].status = status;
                    records[existingIdx].time = timeStr;
                    records[existingIdx].source = "Admin Manual Sheet";
                    records[existingIdx].centreId = centreId;
                    records[existingIdx].centreName = centreName;
                } else {
                    records.push(entry);
                }
            });

            // Call bulk attendance API in MongoDB
            if (ERP.api) {
                await ERP.api.post("/attendance/bulk", { records: recordsToSave });
            }

            ERP.writeStorage(RECORDS_KEY, records);

            ERP.showToast("Manual attendance sheet for " + recordsToSave.length + " students saved to MongoDB!", "success");

            ERP.addNotification({
                title: "Manual Attendance Recorded",
                message: "Batch attendance saved for " + recordsToSave.length + " students on " + dateStr + ".",
                category: "attendance",
                severity: "success"
            });

            closeManualModal();
            renderAttendanceTable();

        } catch (err) {
            console.error("[Attendance Sheet] Save error:", err);
            ERP.showToast("Error saving attendance: " + (err.message || "Failed to persist to MongoDB"), "danger");
        } finally {
            if (saveBtn) {
                saveBtn.disabled = false;
                saveBtn.innerHTML = originalBtnHtml;
            }
        }
    };

    // ---------- Modal 2: Edit Attendance Entry ----------
    window.openEditAttendanceModal = function (studentId, dateStr) {
        var records = ERP.readStorage(RECORDS_KEY, []);
        var students = ERP.readStorage(STUDENTS_KEY, []);
        var targetCanonical = ERP.normalizeDate(dateStr);

        var student = students.find(function (s) { return String(s.id).toLowerCase() === String(studentId).toLowerCase(); });
        var matched = records.find(function (r) {
            var rDate = ERP.normalizeDate(r.date || r.attendanceDate || r.timestamp || r.time);
            var recId = typeof ERP.getAttendanceRecordStudentId === "function" ? ERP.getAttendanceRecordStudentId(r) : (r.studentId || r.id || "");
            return rDate === targetCanonical && String(recId).toLowerCase() === String(studentId).toLowerCase();
        });

        document.getElementById("editOriginalId").value = studentId;
        document.getElementById("editOriginalDate").value = dateStr;
        document.getElementById("editStudentId").value = studentId;
        document.getElementById("editStudentName").value = student ? student.name : (matched ? matched.name : studentId);
        document.getElementById("editDate").value = dateStr;
        document.getElementById("editTime").value = matched ? (matched.time || "09:00:00 AM") : "09:00:00 AM";
        document.getElementById("editStatus").value = matched ? (matched.status || "Present") : "Present";

        document.getElementById("editModal").classList.add("active");
    };

    window.closeEditModal = function () {
        var modal = document.getElementById("editModal");
        if (modal) modal.classList.remove("active");
    };

    window.saveEditedAttendance = function (e) {
        e.preventDefault();
        var origId = document.getElementById("editOriginalId").value;
        var origDate = document.getElementById("editOriginalDate").value;
        var newDate = document.getElementById("editDate").value;
        var newTime = document.getElementById("editTime").value;
        var newStatus = document.getElementById("editStatus").value;

        var records = ERP.readStorage(RECORDS_KEY, []);
        var students = ERP.readStorage(STUDENTS_KEY, []);
        var student = students.find(function (s) { return String(s.id).toLowerCase() === String(origId).toLowerCase(); });

        var origCanonical = ERP.normalizeDate(origDate);
        var idx = records.findIndex(function (r) {
            var rDate = ERP.normalizeDate(r.date || r.attendanceDate || r.timestamp || r.time);
            var recId = typeof ERP.getAttendanceRecordStudentId === "function" ? ERP.getAttendanceRecordStudentId(r) : (r.studentId || r.id || "");
            return rDate === origCanonical && String(recId).toLowerCase() === String(origId).toLowerCase();
        });

        if (idx !== -1) {
            records[idx].date = newDate;
            records[idx].canonicalDate = ERP.normalizeDate(newDate);
            records[idx].time = newTime;
            records[idx].status = newStatus;
            records[idx].source = "Admin Corrected";
        } else {
            records.push({
                id: origId,
                name: student ? student.name : origId,
                centreId: student ? (student.centreId || "C001") : "C001",
                centreName: student ? (student.centreName || "Centre 01 - Downtown AI Tech Lab") : "Centre 01 - Downtown AI Tech Lab",
                date: newDate,
                canonicalDate: ERP.normalizeDate(newDate),
                time: newTime,
                status: newStatus,
                source: "Admin Corrected"
            });
        }

        ERP.writeStorage(RECORDS_KEY, records);
        ERP.showToast("Attendance record corrected.", "success");

        ERP.addNotification({
            title: "Attendance Record Corrected",
            message: (student ? student.name : origId) + " attendance entry adjusted for " + newDate + ".",
            category: "attendance",
            severity: "info"
        });

        closeEditModal();
        renderAttendanceTable();
    };

    // Close modals on backdrop click
    window.onclick = function (e) {
        var m1 = document.getElementById("manualModal");
        var m2 = document.getElementById("editModal");
        if (e.target === m1) closeManualModal();
        if (e.target === m2) closeEditModal();
    };

    // ---------- Export CSV ----------
    window.exportAttendanceCSV = function () {
        var dateInput = document.getElementById("filterDate");
        var selectedDate = dateInput ? dateInput.value : ERP.todayKey();
        var students = ERP.readStorage(STUDENTS_KEY, []);
        var records = ERP.readStorage(RECORDS_KEY, []);

        var headers = ["Student ID", "Student Name", "Class/Course", "Centre Name", "Date", "Time", "Status", "Source"];
        var rows = [];

        students.forEach(function (s) {
            var matched = records.find(function (r) {
                var rDate = ERP.normalizeDate(r.date || r.attendanceDate || r.timestamp || r.time);
                var recId = typeof ERP.getAttendanceRecordStudentId === "function" ? ERP.getAttendanceRecordStudentId(r) : (r.studentId || r.id || "");
                return rDate === selectedDate && String(recId).toLowerCase() === String(s.id).toLowerCase();
            });

            var isPresent = matched && String(matched.status).toLowerCase().indexOf("absent") === -1;
            rows.push([
                s.id,
                s.name,
                s.course || "General",
                s.centreName || "Centre 01 - Downtown AI Tech Lab",
                selectedDate,
                matched ? matched.time : "-",
                isPresent ? "Present" : "Absent",
                matched ? matched.source : "Pending"
            ]);
        });

        ERP.exportToCSV("Attendance_Sheet_" + selectedDate + ".csv", headers, rows);
    };

    // ---------- Initialization ----------
    document.addEventListener("DOMContentLoaded", function () {
        var dateInput = document.getElementById("filterDate");
        if (dateInput) dateInput.value = ERP.todayKey();

        var btnAllPres = document.getElementById("btnMarkAllPresent");
        if (btnAllPres) {
            btnAllPres.addEventListener("click", function () {
                window.markAllSheetStudents("Present");
            });
        }
        var btnAllAbs = document.getElementById("btnMarkAllAbsent");
        if (btnAllAbs) {
            btnAllAbs.addEventListener("click", function () {
                window.markAllSheetStudents("Absent");
            });
        }

        initCentres();
        renderAttendanceTable();
    });

    window.addEventListener("storage", function (e) {
        if (!e || e.key === RECORDS_KEY || e.key === STUDENTS_KEY || e.key === CENTRES_KEY || e.key === null) {
            initCentres();
            renderAttendanceTable();
        }
    });

    window.addEventListener("erp_data_updated", function () {
        renderAttendanceTable();
    });

})();
