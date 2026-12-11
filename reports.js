// ==========================================================
// SMART SCHOOL ERP - REPORT MANAGEMENT MODULE
// File: reports.js
// Daily, weekly, monthly, student-wise, class-wise, and
// centre-wise reports with search, filter, CSV & Print/PDF export
// ==========================================================

(function () {
    "use strict";

    var STUDENTS_KEY = "registeredFaces";
    var RECORDS_KEY = "faceAttendanceRecords";
    var CENTRES_KEY = "erpCentres";

    var currentCategory = "attendance-daily";

    function getRecSid(r) {
        return (window.ERP && ERP.getAttendanceRecordStudentId) ? ERP.getAttendanceRecordStudentId(r) : String(r.studentId || r.id || "").trim();
    }

    // ---------- Initialize Filters ----------
    function initFilters() {
        var centres = ERP.readStorage(CENTRES_KEY, []);
        var sel = document.getElementById("repFilterCentre");
        if (sel) {
            sel.innerHTML = '<option value="">All Centres</option>';
            centres.forEach(function (c) {
                var opt = document.createElement("option");
                opt.value = c.id;
                opt.textContent = c.name;
                sel.appendChild(opt);
            });
        }

        var today = ERP.todayKey();
        var startInput = document.getElementById("repStartDate");
        var endInput = document.getElementById("repEndDate");

        if (startInput) startInput.value = today;
        if (endInput) endInput.value = today;
    }

    // ---------- Tab Switching ----------
    window.switchReportCategory = function (category, btnElement) {
        currentCategory = category;

        var tabs = document.querySelectorAll(".tab-btn");
        tabs.forEach(function (t) { t.classList.remove("active"); });
        if (btnElement) btnElement.classList.add("active");

        var today = new Date();
        var startInput = document.getElementById("repStartDate");
        var endInput = document.getElementById("repEndDate");

        if (category === "attendance-daily") {
            startInput.value = ERP.todayKey();
            endInput.value = ERP.todayKey();
        } else if (category === "attendance-weekly") {
            var past7 = new Date();
            past7.setDate(today.getDate() - 7);
            startInput.value = ERP.normalizeDate(past7);
            endInput.value = ERP.todayKey();
        } else if (category === "attendance-monthly") {
            var past30 = new Date();
            past30.setDate(today.getDate() - 30);
            startInput.value = ERP.normalizeDate(past30);
            endInput.value = ERP.todayKey();
        }

        generateReport();
    };

    // ---------- Main Report Dispatcher ----------
    window.generateReport = function () {
        if (currentCategory === "attendance-student") {
            generateStudentWiseReport();
        } else if (currentCategory === "attendance-class") {
            generateClassWiseReport();
        } else if (currentCategory === "attendance-centre") {
            generateCentreWiseReport();
        } else if (currentCategory === "infrastructure") {
            generateInfrastructureReport();
        } else if (currentCategory === "fees-student" || currentCategory === "fees-outstanding") {
            generateFeeReport(currentCategory);
        } else {
            generateAttendanceLogReport();
        }
    };

    // ---------- Fee Reports Connected to Central Fee & Student Store ----------
    function generateFeeReport(mode) {
        var students = ERP.getStudentsSafe();
        var accounts = ERP.getFeeRecordsSafe();
        var search = ((document.getElementById("repSearchInput") || {}).value || "").toLowerCase().trim();
        var accMap = {};
        accounts.forEach(function (a) { accMap[String(a.studentId).toLowerCase()] = a; });

        var isOut = mode === "fees-outstanding";
        setText("currentReportHeading", isOut ? "Outstanding Fee Dues Report" : "Student-Wise Fee Collection Report");
        setText("reportSummaryLine", "Calculated dynamically from central Student & Fee Ledgers");

        var thead = document.getElementById("reportTableHead");
        thead.innerHTML = '<tr><th>Student ID</th><th>Student Name</th><th>Class / Section</th><th>Roll No</th><th>Total Assigned Fee</th><th>Paid Amount</th><th>Pending Balance</th><th>Fee Status</th></tr>';

        var rows = students.map(function (s) {
            return { stu: s, sum: ERP.computeStudentFeeSummary(accMap[String(s.id).toLowerCase()]) };
        }).filter(function (item) {
            if (isOut && item.sum.pendingFees <= 0) return false;
            if (search) {
                var hay = [item.stu.id, item.stu.name, item.stu.studentClass, item.stu.section, item.stu.course].join(" ").toLowerCase();
                if (hay.indexOf(search) === -1) return false;
            }
            return true;
        });

        var analytics = ERP.getAllFeeAnalytics();
        var rate = analytics.totalAssigned > 0 ? Math.round((analytics.totalCollected / analytics.totalAssigned) * 100) + "%" : "0%";
        updateDashboardKPIs(students.length, analytics.transactions.length, rows.filter(function (r) { return r.sum.pendingFees > 0; }).length, rate, accounts.length);

        var tbody = document.getElementById("reportTableBody");
        if (rows.length === 0) {
            tbody.innerHTML = '<tr><td colspan="8" style="text-align:center; padding:30px; color:#94a3b8;">No matching fee records found.</td></tr>';
            return;
        }
        var sym = ERP.getSchoolSettings().currencySymbol;
        tbody.innerHTML = rows.map(function (item) {
            var s = item.stu;
            var sum = item.sum;
            var cls = s.classSection || (s.studentClass ? s.studentClass + (s.section ? "-" + s.section : "") : (s.course || "-"));
            var clsBadge = sum.status === "Paid" ? "badge-present" : (sum.status === "Partial" ? "badge-warning" : "badge-absent");
            return '<tr>' +
                '<td><strong>' + escapeHTML(s.id) + '</strong></td>' +
                '<td>' + escapeHTML(s.name) + '</td>' +
                '<td>' + escapeHTML(cls) + '</td>' +
                '<td>' + escapeHTML(s.rollNumber || "-") + '</td>' +
                '<td>' + sym + sum.totalFees.toLocaleString("en-IN") + '</td>' +
                '<td><strong>' + sym + sum.paidFees.toLocaleString("en-IN") + '</strong></td>' +
                '<td><strong>' + sym + sum.pendingFees.toLocaleString("en-IN") + '</strong></td>' +
                '<td><span class="badge ' + clsBadge + '">' + escapeHTML(sum.status) + '</span></td>' +
            '</tr>';
        }).join("");
    }

    // ---------- 1. Log Reports (Daily, Weekly, Monthly) ----------
    function generateAttendanceLogReport() {
        var students = ERP.readStorage(STUDENTS_KEY, []);
        var records = ERP.readStorage(RECORDS_KEY, []);

        var startDate = (document.getElementById("repStartDate") || {}).value || "";
        var endDate = (document.getElementById("repEndDate") || {}).value || "";
        var classFilter = (document.getElementById("repFilterClass") || {}).value || "";
        var centreFilter = (document.getElementById("repFilterCentre") || {}).value || "";
        var statusFilter = (document.getElementById("repFilterStatus") || {}).value || "";
        var search = ((document.getElementById("repSearchInput") || {}).value || "").toLowerCase().trim();

        var heading = currentCategory === "attendance-daily" ? "Daily Attendance Report" :
                      currentCategory === "attendance-weekly" ? "Weekly Attendance Summary Report" : "Monthly Attendance Analytics Report";

        setText("currentReportHeading", heading);
        setText("reportSummaryLine", "Date Range: " + (startDate || "All") + " to " + (endDate || "All"));

        var thead = document.getElementById("reportTableHead");
        thead.innerHTML = [
            '<tr>',
            '   <th>Student ID</th>',
            '   <th>Student Name</th>',
            '   <th>Class / Course</th>',
            '   <th>Centre Name</th>',
            '   <th>Attendance Date</th>',
            '   <th>Attendance Time</th>',
            '   <th>Attendance Status</th>',
            '</tr>'
        ].join("");

        // Build log rows with registered student lookup
        var filteredRecords = records.filter(function (r) {
            var rDate = ERP.normalizeDate(r.date || r.attendanceDate || r.timestamp || r.time);
            if (startDate && rDate < startDate) return false;
            if (endDate && rDate > endDate) return false;

            // Student lookup for class/course and centre
            var rSid = getRecSid(r);
            var student = students.find(function (s) { return String(s.id).toLowerCase() === rSid.toLowerCase(); });
            var studentClass = student ? (student.course || "General") : "General";
            var studentCentreId = student ? (student.centreId || "C001") : (r.centreId || "C001");

            if (classFilter && studentClass !== classFilter) return false;
            if (centreFilter && studentCentreId !== centreFilter) return false;

            var statusStr = String(r.status || "Present").toLowerCase();
            var isPresent = statusStr.indexOf("absent") === -1 && statusStr !== "a";
            var actualStatus = isPresent ? "Present" : "Absent";

            if (statusFilter && statusFilter !== actualStatus) return false;

            if (search) {
                var queryStr = (rSid + " " + r.name + " " + studentClass + " " + (r.centreName || "")).toLowerCase();
                if (queryStr.indexOf(search) === -1) return false;
            }

            return true;
        });

        // If daily report, also include students who are absent (not marked today)
        var displayRows = [];

        if (currentCategory === "attendance-daily" && statusFilter !== "Present") {
            students.forEach(function (s) {
                var sClass = s.course || "General";
                var sCentreId = s.centreId || "C001";
                if (classFilter && sClass !== classFilter) return;
                if (centreFilter && sCentreId !== centreFilter) return;

                if (search) {
                    var q = (s.id + " " + s.name + " " + sClass).toLowerCase();
                    if (q.indexOf(search) === -1) return;
                }

                var matched = filteredRecords.find(function (r) {
                    return getRecSid(r).toLowerCase() === String(s.id).toLowerCase();
                });

                if (!matched) {
                    displayRows.push({
                        id: s.id,
                        name: s.name,
                        course: sClass,
                        centreName: s.centreName || "Centre 01 - Downtown AI Tech Lab",
                        date: startDate,
                        time: "-",
                        status: "Absent"
                    });
                }
            });
        }

        // Add matched recorded logs
        filteredRecords.forEach(function (r) {
            var rSid = getRecSid(r);
            var student = students.find(function (s) { return String(s.id).toLowerCase() === rSid.toLowerCase(); });
            displayRows.push({
                id: rSid,
                name: r.name,
                course: student ? (student.course || "General") : "General",
                centreName: r.centreName || (student ? student.centreName : "Centre 01 - Downtown AI Tech Lab"),
                date: r.date,
                time: r.time || "-",
                status: (String(r.status).toLowerCase().indexOf("absent") === -1) ? "Present" : "Absent"
            });
        });

        // Update Top Report Dashboard (5 KPIs)
        var totalStudents = students.length;
        var presentCount = displayRows.filter(function (row) { return row.status === "Present"; }).length;
        var absentCount = displayRows.filter(function (row) { return row.status === "Absent"; }).length;
        var totalMarked = presentCount + absentCount;
        var pct = totalMarked > 0 ? Math.round((presentCount / totalMarked) * 100) : 0;

        updateDashboardKPIs(totalStudents, presentCount, absentCount, pct + "%", records.length);

        var tbody = document.getElementById("reportTableBody");
        tbody.innerHTML = "";

        if (displayRows.length === 0) {
            tbody.innerHTML = '<tr><td colspan="7" style="text-align:center; padding:30px; color:#94a3b8;">No records found for the selected date range and filters.</td></tr>';
            return;
        }

        displayRows.reverse().forEach(function (row) {
            var tr = document.createElement("tr");
            var statusBadge = row.status === "Present"
                ? '<span class="badge badge-present"><i class="fa-solid fa-circle-check"></i> Present</span>'
                : '<span class="badge badge-absent"><i class="fa-solid fa-circle-xmark"></i> Absent</span>';

            tr.innerHTML = [
                '<td><strong>' + escapeHTML(row.id) + '</strong></td>',
                '<td>' + escapeHTML(row.name) + '</td>',
                '<td><span class="badge badge-info">' + escapeHTML(row.course) + '</span></td>',
                '<td>' + escapeHTML(row.centreName) + '</td>',
                '<td>' + escapeHTML(row.date) + '</td>',
                '<td>' + escapeHTML(row.time) + '</td>',
                '<td>' + statusBadge + '</td>'
            ].join("");
            tbody.appendChild(tr);
        });
    }

    // ---------- 2. Student-Wise Attendance Report ----------
    function generateStudentWiseReport() {
        var students = ERP.readStorage(STUDENTS_KEY, []);
        var records = ERP.readStorage(RECORDS_KEY, []);

        var startDate = (document.getElementById("repStartDate") || {}).value || "";
        var endDate = (document.getElementById("repEndDate") || {}).value || "";
        var classFilter = (document.getElementById("repFilterClass") || {}).value || "";
        var centreFilter = (document.getElementById("repFilterCentre") || {}).value || "";
        var search = ((document.getElementById("repSearchInput") || {}).value || "").toLowerCase().trim();

        setText("currentReportHeading", "Student-Wise Attendance Breakdown Report");
        setText("reportSummaryLine", "Historical attendance record summary per student");

        var thead = document.getElementById("reportTableHead");
        thead.innerHTML = [
            '<tr>',
            '   <th>Student ID</th>',
            '   <th>Student Name</th>',
            '   <th>Class / Course</th>',
            '   <th>Centre Name</th>',
            '   <th>Days Present</th>',
            '   <th>Days Absent</th>',
            '   <th>Attendance Rate</th>',
            '</tr>'
        ].join("");

        var studentRows = [];
        var totalPresentCount = 0;

        students.forEach(function (s) {
            var sClass = s.course || "General";
            var sCentreId = s.centreId || "C001";
            if (classFilter && sClass !== classFilter) return;
            if (centreFilter && sCentreId !== centreFilter) return;

            if (search) {
                var q = (s.id + " " + s.name + " " + sClass).toLowerCase();
                if (q.indexOf(search) === -1) return;
            }

            var stRecords = records.filter(function (r) {
                if (getRecSid(r).toLowerCase() !== String(s.id).toLowerCase()) return false;
                var rDate = ERP.normalizeDate(r.date || r.attendanceDate || r.timestamp || r.time);
                if (startDate && rDate < startDate) return false;
                if (endDate && rDate > endDate) return false;
                var statusStr = String(r.status || "Present").toLowerCase();
                return statusStr.indexOf("absent") === -1 && statusStr !== "a";
            });

            var presentDays = stRecords.length;
            totalPresentCount += presentDays;
            var absentDays = presentDays === 0 ? 1 : 0;
            var rate = presentDays > 0 ? "100%" : "0%";

            studentRows.push({
                id: s.id,
                name: s.name,
                course: sClass,
                centreName: s.centreName || "Centre 01 - Downtown AI Tech Lab",
                presentDays: presentDays,
                absentDays: absentDays,
                rate: rate
            });
        });

        updateDashboardKPIs(students.length, totalPresentCount, Math.max(students.length - totalPresentCount, 0), students.length > 0 ? Math.round((totalPresentCount / students.length) * 100) + "%" : "0%", records.length);

        var tbody = document.getElementById("reportTableBody");
        tbody.innerHTML = "";

        if (studentRows.length === 0) {
            tbody.innerHTML = '<tr><td colspan="7" style="text-align:center; padding:30px; color:#94a3b8;">No registered students found.</td></tr>';
            return;
        }

        studentRows.forEach(function (row) {
            var tr = document.createElement("tr");
            var rateBadge = row.presentDays > 0 ? '<span class="badge badge-present">Active</span>' : '<span class="badge badge-absent">No Scans</span>';

            tr.innerHTML = [
                '<td><strong>' + escapeHTML(row.id) + '</strong></td>',
                '<td>' + escapeHTML(row.name) + '</td>',
                '<td><span class="badge badge-info">' + escapeHTML(row.course) + '</span></td>',
                '<td>' + escapeHTML(row.centreName) + '</td>',
                '<td><strong class="good">' + row.presentDays + ' Days</strong></td>',
                '<td><span class="warning">' + row.absentDays + ' Days</span></td>',
                '<td>' + rateBadge + '</td>'
            ].join("");
            tbody.appendChild(tr);
        });
    }

    // ---------- 3. Class-Wise Attendance Report ----------
    function generateClassWiseReport() {
        var students = ERP.readStorage(STUDENTS_KEY, []);
        var records = ERP.readStorage(RECORDS_KEY, []);

        var startDate = (document.getElementById("repStartDate") || {}).value || "";
        var endDate = (document.getElementById("repEndDate") || {}).value || "";
        var centreFilter = (document.getElementById("repFilterCentre") || {}).value || "";

        setText("currentReportHeading", "Class-Wise Attendance Performance Report");
        setText("reportSummaryLine", "Aggregated performance breakdown across classes and courses");

        var thead = document.getElementById("reportTableHead");
        thead.innerHTML = [
            '<tr>',
            '   <th>Class / Course Name</th>',
            '   <th>Total Enrolled</th>',
            '   <th>Present Students</th>',
            '   <th>Absent Students</th>',
            '   <th>Class Attendance Rate</th>',
            '</tr>'
        ].join("");

        // Collect distinct classes
        var classesMap = {};
        students.forEach(function (s) {
            var cName = s.course || "Artificial Intelligence";
            if (!classesMap[cName]) {
                classesMap[cName] = { total: 0, studentIds: [] };
            }
            if (!centreFilter || (s.centreId || "C001") === centreFilter) {
                classesMap[cName].total++;
                classesMap[cName].studentIds.push(String(s.id).toLowerCase());
            }
        });

        var classRows = [];
        var sumTotal = 0;
        var sumPresent = 0;

        Object.keys(classesMap).forEach(function (cName) {
            var cData = classesMap[cName];
            sumTotal += cData.total;

            // Count distinct students present in date range
            var presentSet = {};
            records.forEach(function (r) {
                var rDate = ERP.normalizeDate(r.date || r.attendanceDate || r.timestamp || r.time);
                if (startDate && rDate < startDate) return false;
                if (endDate && rDate > endDate) return false;
                var statusStr = String(r.status || "Present").toLowerCase();
                if (statusStr.indexOf("absent") === -1 && statusStr !== "a") {
                    var sId = getRecSid(r).toLowerCase();
                    if (cData.studentIds.indexOf(sId) !== -1) {
                        presentSet[sId] = true;
                    }
                }
            });

            var presentCount = Object.keys(presentSet).length;
            sumPresent += presentCount;
            var absentCount = Math.max(cData.total - presentCount, 0);
            var pct = cData.total > 0 ? Math.round((presentCount / cData.total) * 100) : 0;

            classRows.push({
                className: cName,
                total: cData.total,
                present: presentCount,
                absent: absentCount,
                pct: pct
            });
        });

        updateDashboardKPIs(sumTotal, sumPresent, Math.max(sumTotal - sumPresent, 0), sumTotal > 0 ? Math.round((sumPresent / sumTotal) * 100) + "%" : "0%", records.length);

        var tbody = document.getElementById("reportTableBody");
        tbody.innerHTML = "";

        if (classRows.length === 0) {
            tbody.innerHTML = '<tr><td colspan="5" style="text-align:center; padding:30px; color:#94a3b8;">No class data found.</td></tr>';
            return;
        }

        classRows.forEach(function (row) {
            var tr = document.createElement("tr");
            tr.innerHTML = [
                '<td><strong><i class="fa-solid fa-graduation-cap"></i> ' + escapeHTML(row.className) + '</strong></td>',
                '<td>' + row.total + '</td>',
                '<td><strong class="good">' + row.present + '</strong></td>',
                '<td><span class="warning">' + row.absent + '</span></td>',
                '<td><div class="progress" style="height:6px; margin-bottom:4px;"><div class="progress-fill" style="width:' + row.pct + '%;"></div></div>' + row.pct + '%</td>'
            ].join("");
            tbody.appendChild(tr);
        });
    }

    // ---------- 4. Centre-Wise Attendance Report ----------
    function generateCentreWiseReport() {
        var centres = ERP.readStorage(CENTRES_KEY, []);
        var students = ERP.readStorage(STUDENTS_KEY, []);
        var records = ERP.readStorage(RECORDS_KEY, []);

        var startDate = (document.getElementById("repStartDate") || {}).value || "";
        var endDate = (document.getElementById("repEndDate") || {}).value || "";
        var centreFilter = (document.getElementById("repFilterCentre") || {}).value || "";

        setText("currentReportHeading", "Centre-Wise Attendance Performance Report");
        setText("reportSummaryLine", "Operational performance for " + (centres[0] ? centres[0].name : "Training Centre"));

        var thead = document.getElementById("reportTableHead");
        thead.innerHTML = [
            '<tr>',
            '   <th>Centre ID</th>',
            '   <th>Centre Name</th>',
            '   <th>Total Students</th>',
            '   <th>Present Count</th>',
            '   <th>Absent Count</th>',
            '   <th>Attendance Rate</th>',
            '</tr>'
        ].join("");

        var centreRows = [];
        var sumStudents = 0;
        var sumPresent = 0;

        centres.forEach(function (c) {
            if (centreFilter && c.id !== centreFilter) return;

            var centreStudents = students.filter(function (s) {
                return (s.centreId || "C001") === c.id;
            });

            var total = centreStudents.length;
            sumStudents += total;

            var presentSet = {};
            records.forEach(function (r) {
                var rCentreId = r.centreId || "C001";
                if (rCentreId !== c.id) return;
                var rDate = ERP.normalizeDate(r.date || r.attendanceDate || r.timestamp || r.time);
                if (startDate && rDate < startDate) return;
                if (endDate && rDate > endDate) return;
                var statusStr = String(r.status || "Present").toLowerCase();
                if (statusStr.indexOf("absent") === -1 && statusStr !== "a") {
                    presentSet[getRecSid(r).toLowerCase()] = true;
                }
            });

            var presentCount = Object.keys(presentSet).length;
            sumPresent += presentCount;
            var absentCount = Math.max(total - presentCount, 0);
            var pct = total > 0 ? Math.round((presentCount / total) * 100) : 0;

            centreRows.push({
                id: c.id,
                name: c.name,
                total: total,
                present: presentCount,
                absent: absentCount,
                pct: pct
            });
        });

        updateDashboardKPIs(sumStudents, sumPresent, Math.max(sumStudents - sumPresent, 0), sumStudents > 0 ? Math.round((sumPresent / sumStudents) * 100) + "%" : "0%", records.length);

        var tbody = document.getElementById("reportTableBody");
        tbody.innerHTML = "";

        centreRows.forEach(function (row) {
            var tr = document.createElement("tr");
            tr.innerHTML = [
                '<td><strong>' + escapeHTML(row.id) + '</strong></td>',
                '<td>' + escapeHTML(row.name) + '</td>',
                '<td>' + row.total + '</td>',
                '<td><strong class="good">' + row.present + '</strong></td>',
                '<td><span class="warning">' + row.absent + '</span></td>',
                '<td><div class="progress" style="height:6px; margin-bottom:4px;"><div class="progress-fill" style="width:' + row.pct + '%;"></div></div>' + row.pct + '%</td>'
            ].join("");
            tbody.appendChild(tr);
        });
    }

    // ---------- 5. Infrastructure Facility & Equipment Report ----------
    function generateInfrastructureReport() {
        var items = ERP.readStorage("erpInfrastructure", []);
        var centreFilter = (document.getElementById("repFilterCentre") || {}).value || "";
        var search = ((document.getElementById("repSearchInput") || {}).value || "").toLowerCase().trim();

        setText("currentReportHeading", "Campus Infrastructure & Equipment Audit Report");
        setText("reportSummaryLine", "Comprehensive status inventory across all learning facilities");

        var thead = document.getElementById("reportTableHead");
        thead.innerHTML = [
            '<tr>',
            '   <th>Asset ID</th>',
            '   <th>Equipment Name</th>',
            '   <th>Category</th>',
            '   <th>Assigned Centre</th>',
            '   <th>Room / Lab</th>',
            '   <th>Condition</th>',
            '   <th>Operational Status</th>',
            '   <th>Last Maintenance</th>',
            '</tr>'
        ].join("");

        var filtered = items.filter(function (item) {
            if (centreFilter && item.centreId !== centreFilter) return false;
            if (search) {
                var queryStr = (item.id + " " + item.name + " " + item.type + " " + item.room + " " + (item.centreName || "")).toLowerCase();
                if (queryStr.indexOf(search) === -1) return false;
            }
            return true;
        });

        var activeCount = filtered.filter(function (i) { return i.status === "Active"; }).length;
        var maintCount = filtered.filter(function (i) { return i.status === "Under Maintenance" || i.status === "Needs Attention"; }).length;
        var inactiveCount = filtered.filter(function (i) { return i.status === "Inactive"; }).length;
        var operationalRate = filtered.length > 0 ? Math.round((activeCount / filtered.length) * 100) : 0;

        updateDashboardKPIs(filtered.length, activeCount, maintCount, operationalRate + "%", items.length);

        var tbody = document.getElementById("reportTableBody");
        tbody.innerHTML = "";

        if (filtered.length === 0) {
            tbody.innerHTML = '<tr><td colspan="8" style="text-align:center; padding:30px; color:#94a3b8;">No infrastructure records found matching criteria.</td></tr>';
            return;
        }

        filtered.forEach(function (row) {
            var tr = document.createElement("tr");

            var statusBadge = '<span class="badge badge-present">Active</span>';
            if (row.status === "Under Maintenance") {
                statusBadge = '<span class="badge badge-warning">Maintenance</span>';
            } else if (row.status === "Needs Attention") {
                statusBadge = '<span class="badge badge-absent">Needs Attention</span>';
            } else if (row.status === "Inactive") {
                statusBadge = '<span class="badge badge-inactive">Inactive</span>';
            }

            var condBadge = '<span class="badge badge-present">' + escapeHTML(row.condition || "Good") + '</span>';
            if (row.condition === "Fair") condBadge = '<span class="badge badge-warning">Fair</span>';
            if (row.condition === "Poor") condBadge = '<span class="badge badge-absent">Poor</span>';

            tr.innerHTML = [
                '<td><strong>' + escapeHTML(row.id) + '</strong></td>',
                '<td>' + escapeHTML(row.name) + '</td>',
                '<td><span class="badge badge-info">' + escapeHTML(row.type) + '</span></td>',
                '<td>' + escapeHTML(row.centreName || "Centre 01 - Downtown AI Tech Lab") + '</td>',
                '<td>' + escapeHTML(row.room || "-") + '</td>',
                '<td>' + condBadge + '</td>',
                '<td>' + statusBadge + '</td>',
                '<td>' + escapeHTML(row.lastMaintenance || "-") + '</td>'
            ].join("");
            tbody.appendChild(tr);
        });
    }

    // ---------- Top 5 Dashboard KPIs Update Helper ----------
    function updateDashboardKPIs(totalStudents, present, absent, rate, totalRecords) {
        setText("repTotalStudents", totalStudents);
        setText("repPresentCount", present);
        setText("repAbsentCount", absent);
        setText("repRatePercent", rate);
        setText("repTotalRecords", totalRecords);
    }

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

    // ---------- Export to CSV ----------
    window.downloadCSVReport = function () {
        var table = document.getElementById("reportTable");
        if (!table) return;

        var headers = [];
        var ths = table.querySelectorAll("thead th");
        ths.forEach(function (th) { headers.push(th.textContent.trim()); });

        var rows = [];
        var trs = table.querySelectorAll("tbody tr");
        trs.forEach(function (tr) {
            var rowData = [];
            var tds = tr.querySelectorAll("td");
            tds.forEach(function (td) { rowData.push(td.textContent.trim()); });
            if (rowData.length === headers.length) {
                rows.push(rowData);
            }
        });

        if (rows.length === 0) {
            ERP.showToast("No data available to export.", "warning");
            return;
        }

        var filename = currentCategory.toUpperCase() + "_REPORT_" + ERP.todayKey() + ".csv";
        ERP.exportToCSV(filename, headers, rows);
        ERP.showToast("CSV report downloaded successfully!", "success");
    };

    // ---------- Print Report / Export PDF ----------
    window.printReport = function () {
        var printTitle = document.getElementById("printReportTitle");
        var printMeta = document.getElementById("printReportMeta");
        var heading = document.getElementById("currentReportHeading");
        var summary = document.getElementById("reportSummaryLine");

        if (printTitle && heading) printTitle.textContent = heading.textContent;
        if (printMeta && summary) printMeta.textContent = summary.textContent + " | Generated on: " + new Date().toLocaleString();

        window.print();
    };

    // ---------- Initialization ----------
    document.addEventListener("DOMContentLoaded", function () {
        initFilters();
        generateReport();
    });

    window.addEventListener("storage", function (e) {
        if (!e || e.key === RECORDS_KEY || e.key === STUDENTS_KEY || e.key === CENTRES_KEY || e.key === null) {
            generateReport();
        }
    });

    window.addEventListener("erp_data_updated", generateReport);

})();
