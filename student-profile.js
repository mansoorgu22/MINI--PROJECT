// ==========================================================
// SMART SCHOOL ERP - COMPLETE STUDENT PROFILE CONTROLLER
// File: student-profile.js
// Connects Student Directory, Face Recognition Attendance,
// Fee Ledger, Examination Marks & Charts, and Parent Details.
// Strictly renders "No Records Available" when data is absent.
// ==========================================================

(function () {
    "use strict";

    var STUDENTS_KEY = (window.ERP && ERP.KEYS.STUDENTS) || "registeredFaces";
    var RECORDS_KEY = (window.ERP && ERP.KEYS.RECORDS) || "faceAttendanceRecords";
    var CENTRES_KEY = (window.ERP && ERP.KEYS.CENTRES) || "erpCentres";
    var FEES_KEY = (window.ERP && ERP.KEYS.FEES) || "erpStudentFees";
    var MARKS_KEY = (window.ERP && ERP.KEYS.MARKS) || "erpStudentMarks";

    var currentStudentId = "";
    var editPhotoBase64 = "";
    var isMedicalUnlocked = false;

    var DEFAULT_AVATAR = "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='120' height='120' viewBox='0 0 24 24' fill='%2394a3b8'><rect width='24' height='24' fill='%23e2e8f0'/><path d='M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z'/></svg>";

    // ---------- Helpers ----------
    function escapeHTML(str) {
        if (str === null || str === undefined) return "";
        return String(str)
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#39;");
    }

    function setText(id, value) {
        var el = document.getElementById(id);
        if (el) el.textContent = value;
    }

    function formatDisplay(val) {
        if (val === null || val === undefined || String(val).trim() === "") {
            return { text: "No Records Available", empty: true };
        }
        return { text: String(val).trim(), empty: false };
    }

    function formatCurrency(amount) {
        var num = Number(amount);
        if (isNaN(num)) return "No Records Available";
        return "\u20B9" + num.toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
    }

    function computeGrade(pct) {
        if (pct >= 90) return "A+";
        if (pct >= 80) return "A";
        if (pct >= 70) return "B+";
        if (pct >= 60) return "B";
        if (pct >= 50) return "C";
        if (pct >= 40) return "D";
        return "F";
    }

    function renderDetailGrid(containerId, fields) {
        var container = document.getElementById(containerId);
        if (!container) return;

        container.innerHTML = fields.map(function (f) {
            var info = formatDisplay(f.value);
            var cls = info.empty ? "detail-value no-record" : "detail-value";
            var spanCls = f.fullSpan ? "detail-item full-span" : "detail-item";
            return [
                '<div class="' + spanCls + '">',
                '   <span class="detail-label">' + escapeHTML(f.label) + '</span>',
                '   <span class="' + cls + '">' + escapeHTML(info.text) + '</span>',
                '</div>'
            ].join("");
        }).join("");
    }

    function getQueryStudentId() {
        var params = new URLSearchParams(window.location.search);
        return (params.get("id") || "").trim();
    }

    function getAllStudents() {
        return ERP.readStorage(STUDENTS_KEY, []);
    }

    function getStudentById(id) {
        if (!id) return null;
        var students = getAllStudents();
        return students.find(function (s) {
            return String(s.id).toLowerCase() === String(id).toLowerCase();
        }) || null;
    }

    // ---------- Quick Switcher & Initial Student Resolution ----------
    function populateStudentSwitcher(selectedId) {
        var sel = document.getElementById("quickStudentSelect");
        if (!sel) return;

        var students = getAllStudents();
        sel.innerHTML = '<option value="">-- Select Student --</option>';
        students.forEach(function (s) {
            var opt = document.createElement("option");
            opt.value = s.id;
            opt.textContent = s.id + " - " + s.name;
            if (selectedId && String(s.id).toLowerCase() === String(selectedId).toLowerCase()) {
                opt.selected = true;
            }
            sel.appendChild(opt);
        });
    }

    window.switchStudentFromDropdown = function () {
        var sel = document.getElementById("quickStudentSelect");
        if (!sel || !sel.value) return;
        window.location.href = "student-profile.html?id=" + encodeURIComponent(sel.value);
    };

    // ---------- Tab Navigation ----------
    window.switchProfileTab = function (tabKey, btnEl) {
        var buttons = document.querySelectorAll(".profile-tab-btn");
        buttons.forEach(function (b) { b.classList.remove("active"); });
        if (btnEl) btnEl.classList.add("active");

        var panels = document.querySelectorAll(".tab-panel");
        panels.forEach(function (p) { p.classList.remove("active"); });

        var target = document.getElementById("tab-" + tabKey);
        if (target) target.classList.add("active");

        if (tabKey === "marks") {
            setTimeout(renderMarksChart, 30);
        }
    };

    window.jumpToTab = function (tabKey) {
        var btn = document.querySelector(".profile-tab-btn[onclick*=\"'" + tabKey + "'\"]");
        switchProfileTab(tabKey, btn);
        var mc = document.querySelector(".main-content");
        if (mc) mc.scrollTo({ top: 0, behavior: "smooth" });
        window.scrollTo({ top: 0, behavior: "smooth" });
    };

    // ---------- Main Profile Render Engine ----------
    window.loadAndRenderProfile = function () {
        var students = getAllStudents();
        var requestedId = getQueryStudentId();

        if (!requestedId && students.length > 0) {
            requestedId = students[0].id;
        }

        currentStudentId = requestedId;
        populateStudentSwitcher(currentStudentId);

        var student = getStudentById(currentStudentId);
        var notFoundBox = document.getElementById("studentNotFoundBox");
        var workspace = document.getElementById("profileWorkspace");

        if (!student) {
            if (notFoundBox) notFoundBox.style.display = "block";
            if (workspace) workspace.style.display = "none";
            return;
        }

        if (notFoundBox) notFoundBox.style.display = "none";
        if (workspace) workspace.style.display = "block";

        renderHeader(student);
        var attStats = renderAttendanceSection(student);
        var feeStats = renderFeesSection(student);
        var marksStats = renderMarksSection(student);
        renderTopDashboard(attStats, feeStats, marksStats);
        renderPersonalAndAdditional(student);
        renderParentDetails(student);
        renderOverviewTab(student, attStats, feeStats, marksStats);
    };

    // ---------- 1. Profile Header ----------
    function renderHeader(student) {
        var photoEl = document.getElementById("hdrPhoto");
        if (photoEl) {
            photoEl.src = student.photo || DEFAULT_AVATAR;
        }

        setText("hdrFullName", student.name || "No Records Available");
        setText("hdrStudentId", student.id || "-");
        setText("hdrAdmissionNo", formatDisplay(student.admissionNumber).text);

        var classSec = student.classSection || student.course || "";
        setText("hdrClassSection", formatDisplay(classSec).text);
        setText("hdrRollNo", formatDisplay(student.rollNumber).text);
        setText("hdrAcademicYear", formatDisplay(student.academicYear).text);
        setText("hdrCentreName", formatDisplay(student.centreName || student.centre).text);

        var status = student.status || "Active";
        var badge = document.getElementById("hdrStatusBadge");
        var dot = document.getElementById("hdrStatusDot");

        if (badge) {
            badge.textContent = status;
            badge.className = "badge";
            if (status === "Active") badge.classList.add("badge-active");
            else if (status === "Inactive") badge.classList.add("badge-inactive");
            else if (status === "On Leave") badge.classList.add("badge-warning");
            else badge.classList.add("badge-info");
        }

        if (dot) {
            dot.className = "profile-status-dot" + (status === "Inactive" ? " inactive" : "");
        }
    }

    // ---------- 2. Top 4 Summary Cards ----------
    function renderTopDashboard(attStats, feeStats, marksStats) {
        // 1. Attendance Card
        if (attStats.workingDays === 0) {
            setText("kpiAttendancePct", "No Records Available");
            setText("kpiAttendanceSub", "0 / 0 Days Present");
        } else {
            setText("kpiAttendancePct", attStats.percentage + "%");
            setText("kpiAttendanceSub", attStats.presentDays + " / " + attStats.workingDays + " Days Present");
        }

        // 2. Total Fees Card & 3. Pending Fees Card
        if (!feeStats.hasStructure) {
            setText("kpiTotalFees", "No Records Available");
            setText("kpiTotalFeesSub", "Fee structure not configured");
            setText("kpiPendingFees", "No Records Available");
            setText("kpiPendingFeesSub", "No pending balance data");
        } else {
            setText("kpiTotalFees", formatCurrency(feeStats.totalFees));
            setText("kpiTotalFeesSub", "Paid: " + formatCurrency(feeStats.paidFees));
            setText("kpiPendingFees", formatCurrency(feeStats.pendingFees));
            setText("kpiPendingFeesSub", "Status: " + feeStats.status);
        }

        // 4. Average Marks Card
        if (marksStats.allCount === 0) {
            setText("kpiAverageMarks", "No Records Available");
            setText("kpiAverageMarksSub", "No examination records");
        } else {
            setText("kpiAverageMarks", marksStats.overallPctAll.toFixed(1) + "%");
            setText("kpiAverageMarksSub", marksStats.allCount + " Exam Record(s) | Grade " + computeGrade(marksStats.overallPctAll));
        }
    }

    // ---------- 3 & 8. Personal Details & Additional Information ----------
    function renderPersonalAndAdditional(student) {
        renderDetailGrid("personalDetailsGrid", [
            { label: "Full Name", value: student.name },
            { label: "Date of Birth", value: student.dob },
            { label: "Gender", value: student.gender },
            { label: "Blood Group", value: student.bloodGroup },
            { label: "Admission Date", value: student.admissionDate || student.joiningDate },
            { label: "Mobile Number", value: student.mobile },
            { label: "Email Address", value: student.email },
            { label: "Course / Program", value: student.course },
            { label: "Residential Address", value: student.address, fullSpan: true }
        ]);

        renderDetailGrid("transportDetailsGrid", [
            { label: "Transport Route / Bus", value: student.transportRoute },
            { label: "Pickup / Drop Point", value: student.transportStop }
        ]);

        renderDetailGrid("emergencyDetailsGrid", [
            { label: "Emergency Contact Person", value: student.emergencyName },
            { label: "Emergency Phone Number", value: student.emergencyPhone }
        ]);

        // Restricted Medical Notes
        var medBox = document.getElementById("medicalNotesBox");
        if (medBox) {
            var medInfo = formatDisplay(student.medicalNotes);
            medBox.innerHTML = [
                '<div class="detail-item" style="background:transparent; border:none; padding:0;">',
                '   <span class="detail-label">Medical Conditions / Allergies</span>',
                '   <span class="' + (medInfo.empty ? 'detail-value no-record' : 'detail-value') + '">' + escapeHTML(medInfo.text) + '</span>',
                '</div>'
            ].join("");
            medBox.classList.toggle("locked", !isMedicalUnlocked);
        }

        renderDetailGrid("previousAcademicGrid", [
            { label: "Previous Institute / College", value: student.prevSchool },
            { label: "Last Grade / CGPA & Score", value: student.prevGrade }
        ]);
    }

    window.toggleMedicalVisibility = function () {
        isMedicalUnlocked = !isMedicalUnlocked;
        var medBox = document.getElementById("medicalNotesBox");
        var btn = document.getElementById("toggleMedicalBtn");
        if (medBox) {
            medBox.classList.toggle("locked", !isMedicalUnlocked);
        }
        if (btn) {
            btn.innerHTML = isMedicalUnlocked
                ? '<i class="fa-solid fa-eye-slash"></i> Hide Medical Notes'
                : '<i class="fa-solid fa-eye"></i> Reveal Medical Notes';
        }
    };

    // ---------- 4. Parent / Guardian Information ----------
    function renderParentDetails(student) {
        renderDetailGrid("parentDetailsGrid", [
            { label: "Father's Name", value: student.fatherName },
            { label: "Mother's Name", value: student.motherName },
            { label: "Guardian Name", value: student.guardianName },
            { label: "Contact Number", value: student.parentContact },
            { label: "Alternate Contact Number", value: student.parentAltContact },
            { label: "Parent Email Address", value: student.parentEmail },
            { label: "Home Address", value: student.parentAddress || student.address, fullSpan: true }
        ]);
    }

    // ---------- 5. Attendance Section (Connected to faceAttendanceRecords) ----------
    function getStudentAttendanceMap(studentId) {
        var allRecords = ERP.readStorage(RECORDS_KEY, []);
        var studentRecords = allRecords.filter(function (r) {
            var rSid = (window.ERP && ERP.getAttendanceRecordStudentId) ? ERP.getAttendanceRecordStudentId(r) : String(r.studentId || r.id || "").trim();
            return rSid.toLowerCase() === String(studentId).toLowerCase();
        });

        // Deduplicate by canonical date (keep latest entry per day)
        var byDate = {};
        studentRecords.forEach(function (r) {
            var cDate = ERP.normalizeDate(r.canonicalDate || r.date || r.attendanceDate || r.timestamp || r.time);
            if (!cDate) return;
            var statusStr = String(r.status || "Present").toLowerCase();
            var isPresent = statusStr.indexOf("absent") === -1 && statusStr !== "a";
            byDate[cDate] = {
                date: cDate,
                time: r.time || "-",
                status: isPresent ? "Present" : "Absent",
                isPresent: isPresent,
                source: r.source || "AI Face Recognition",
                centreName: r.centreName || "Assigned Centre"
            };
        });

        return byDate;
    }

    function renderAttendanceSection(student) {
        var byDate = getStudentAttendanceMap(student.id);
        var dates = Object.keys(byDate).sort().reverse();

        var presentDays = 0;
        var absentDays = 0;

        dates.forEach(function (d) {
            if (byDate[d].isPresent) presentDays++;
            else absentDays++;
        });

        var workingDays = dates.length;
        var pct = workingDays > 0 ? Math.round((presentDays / workingDays) * 100) : 0;

        setText("attWorkingDays", workingDays);
        setText("attPresentDays", presentDays);
        setText("attAbsentDays", absentDays);
        setText("attPercentage", workingDays > 0 ? pct + "%" : "No Records Available");

        // Monthly Summary Grouping
        var monthlyMap = {};
        dates.forEach(function (d) {
            var ym = d.slice(0, 7);
            if (!monthlyMap[ym]) {
                monthlyMap[ym] = { working: 0, present: 0, absent: 0 };
            }
            monthlyMap[ym].working++;
            if (byDate[d].isPresent) monthlyMap[ym].present++;
            else monthlyMap[ym].absent++;
        });

        var monthlyBody = document.getElementById("monthlyAttendanceBody");
        if (monthlyBody) {
            var months = Object.keys(monthlyMap).sort().reverse();
            if (months.length === 0) {
                monthlyBody.innerHTML = '<tr><td colspan="5" style="text-align:center; padding:24px; color:var(--text-muted);">No Records Available</td></tr>';
            } else {
                monthlyBody.innerHTML = months.map(function (ym) {
                    var m = monthlyMap[ym];
                    var mPct = m.working > 0 ? Math.round((m.present / m.working) * 100) : 0;
                    return [
                        '<tr>',
                        '   <td><strong>' + escapeHTML(ym) + '</strong></td>',
                        '   <td>' + m.working + '</td>',
                        '   <td><strong class="good">' + m.present + '</strong></td>',
                        '   <td><span class="warning">' + m.absent + '</span></td>',
                        '   <td><span class="badge ' + (mPct >= 75 ? 'badge-present' : 'badge-warning') + '">' + mPct + '%</span></td>',
                        '</tr>'
                    ].join("");
                }).join("");
            }
        }

        // Daily Attendance History Table
        var dailyBody = document.getElementById("dailyAttendanceBody");
        if (dailyBody) {
            if (dates.length === 0) {
                dailyBody.innerHTML = '<tr><td colspan="5" style="text-align:center; padding:24px; color:var(--text-muted);">No Records Available</td></tr>';
            } else {
                dailyBody.innerHTML = dates.map(function (d) {
                    var rec = byDate[d];
                    var badge = rec.isPresent
                        ? '<span class="badge badge-present"><i class="fa-solid fa-circle-check"></i> Present</span>'
                        : '<span class="badge badge-absent"><i class="fa-solid fa-circle-xmark"></i> Absent</span>';
                    return [
                        '<tr>',
                        '   <td><strong>' + escapeHTML(rec.date) + '</strong></td>',
                        '   <td>' + escapeHTML(rec.time) + '</td>',
                        '   <td>' + badge + '</td>',
                        '   <td><small style="color:var(--text-secondary);">' + escapeHTML(rec.source) + '</small></td>',
                        '   <td>' + escapeHTML(rec.centreName) + '</td>',
                        '</tr>'
                    ].join("");
                }).join("");
            }
        }

        // Calendar Initialization
        var monthPicker = document.getElementById("attCalendarMonth");
        if (monthPicker && !monthPicker.value) {
            monthPicker.value = dates.length > 0 ? dates[0].slice(0, 7) : ERP.todayKey().slice(0, 7);
        }
        renderAttendanceCalendar();

        return {
            workingDays: workingDays,
            presentDays: presentDays,
            absentDays: absentDays,
            percentage: pct,
            recentRows: dates.slice(0, 5).map(function (d) { return byDate[d]; })
        };
    }

    window.renderAttendanceCalendar = function () {
        var student = getStudentById(currentStudentId);
        var grid = document.getElementById("attendanceCalendarGrid");
        var monthPicker = document.getElementById("attCalendarMonth");
        if (!grid || !student) return;

        var ym = (monthPicker && monthPicker.value) ? monthPicker.value : ERP.todayKey().slice(0, 7);
        var parts = ym.split("-");
        var year = parseInt(parts[0], 10);
        var month = parseInt(parts[1], 10); // 1-12
        if (isNaN(year) || isNaN(month)) return;

        var byDate = getStudentAttendanceMap(student.id);
        var firstDayWeekday = new Date(year, month - 1, 1).getDay();
        var daysInMonth = new Date(year, month, 0).getDate();
        var today = ERP.todayKey();

        var html = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map(function (w) {
            return '<div class="cal-weekday">' + w + '</div>';
        }).join("");

        for (var i = 0; i < firstDayWeekday; i++) {
            html += '<div class="cal-cell empty"></div>';
        }

        for (var day = 1; day <= daysInMonth; day++) {
            var dateStr = year + "-" + ERP.pad(month) + "-" + ERP.pad(day);
            var rec = byDate[dateStr];
            var classes = "cal-cell";
            var statusLabel = "-";

            if (rec) {
                classes += rec.isPresent ? " present" : " absent";
                statusLabel = rec.isPresent ? "Present" : "Absent";
            }
            if (dateStr === today) classes += " today";

            var titleAttr = rec ? (dateStr + ": " + rec.status + " at " + rec.time) : dateStr + ": No Record";
            html += [
                '<div class="' + classes + '" title="' + escapeHTML(titleAttr) + '">',
                '   <span class="cal-day-num">' + day + '</span>',
                '   <span class="cal-day-status">' + statusLabel + '</span>',
                '</div>'
            ].join("");
        }

        grid.innerHTML = html;
    };

    // ---------- 6. Student Fee Management (Connected to erpStudentFees) ----------
    function getAllFeeRecords() {
        return ERP.readStorage(FEES_KEY, []);
    }

    function getStudentFeeAccount(studentId) {
        var fees = getAllFeeRecords();
        return fees.find(function (f) {
            return String(f.studentId).toLowerCase() === String(studentId).toLowerCase();
        }) || null;
    }

    function computeFeeSummary(feeObj) {
        if (!feeObj) {
            return {
                hasStructure: false,
                totalFees: 0,
                paidFees: 0,
                pendingFees: 0,
                dueDate: "",
                academicYear: "",
                remarks: "",
                status: "No Records Available",
                payments: [],
                progressPct: 0
            };
        }

        var payments = Array.isArray(feeObj.payments) ? feeObj.payments : [];
        var totalFees = Number(feeObj.totalFees || 0);
        var paidFees = payments.reduce(function (sum, p) {
            return sum + (Number(p.amount) || 0);
        }, 0);
        var pendingFees = Math.max(totalFees - paidFees, 0);

        var status = "No Records Available";
        if (totalFees > 0) {
            if (pendingFees <= 0) status = "Paid";
            else if (paidFees > 0) status = "Partial";
            else status = "Pending";
        } else if (paidFees > 0) {
            status = "Paid";
        }

        var progressPct = totalFees > 0 ? Math.min(Math.round((paidFees / totalFees) * 100), 100) : 0;

        return {
            hasStructure: totalFees > 0 || payments.length > 0,
            totalFees: totalFees,
            paidFees: paidFees,
            pendingFees: pendingFees,
            dueDate: feeObj.dueDate || "",
            academicYear: feeObj.academicYear || "",
            remarks: feeObj.remarks || "",
            status: status,
            payments: payments,
            progressPct: progressPct
        };
    }

    function getFeeStatusBadgeHTML(status) {
        if (status === "Paid") return '<span class="badge badge-present"><i class="fa-solid fa-circle-check"></i> Paid</span>';
        if (status === "Partial") return '<span class="badge badge-warning"><i class="fa-solid fa-clock"></i> Partial</span>';
        if (status === "Pending") return '<span class="badge badge-absent"><i class="fa-solid fa-triangle-exclamation"></i> Pending</span>';
        return '<span class="badge badge-info">No Records Available</span>';
    }

    function renderFeesSection(student) {
        var account = getStudentFeeAccount(student.id);
        var summary = computeFeeSummary(account);

        if (!summary.hasStructure) {
            setText("feeTotalVal", "No Records Available");
            setText("feePaidVal", "No Records Available");
            setText("feePendingVal", "No Records Available");
        } else {
            setText("feeTotalVal", formatCurrency(summary.totalFees));
            setText("feePaidVal", formatCurrency(summary.paidFees));
            setText("feePendingVal", formatCurrency(summary.pendingFees));
        }

        var statusContainer = document.getElementById("feeStatusContainer");
        if (statusContainer) {
            statusContainer.innerHTML = getFeeStatusBadgeHTML(summary.status);
        }

        renderDetailGrid("feeOverviewGrid", [
            { label: "Total Academic Fees", value: summary.hasStructure ? formatCurrency(summary.totalFees) : "" },
            { label: "Paid Fees", value: summary.hasStructure ? formatCurrency(summary.paidFees) : "" },
            { label: "Pending Fees", value: summary.hasStructure ? formatCurrency(summary.pendingFees) : "" },
            { label: "Due Date", value: summary.dueDate },
            { label: "Academic Year", value: summary.academicYear || student.academicYear },
            { label: "Fee Plan Description", value: summary.remarks }
        ]);

        var progWrap = document.getElementById("feeProgressWrap");
        var progFill = document.getElementById("feeProgressFill");
        var progText = document.getElementById("feeProgressText");
        if (progWrap && progFill && progText) {
            if (summary.hasStructure && summary.totalFees > 0) {
                progWrap.style.display = "block";
                progFill.style.width = summary.progressPct + "%";
                progText.textContent = summary.progressPct + "% Paid (" + formatCurrency(summary.paidFees) + " / " + formatCurrency(summary.totalFees) + ")";
            } else {
                progWrap.style.display = "none";
            }
        }

        var historyBody = document.getElementById("feeHistoryBody");
        if (historyBody) {
            if (summary.payments.length === 0) {
                historyBody.innerHTML = '<tr><td colspan="6" style="text-align:center; padding:24px; color:var(--text-muted);">No Records Available</td></tr>';
            } else {
                var sorted = summary.payments.slice().reverse();
                historyBody.innerHTML = sorted.map(function (p) {
                    return [
                        '<tr>',
                        '   <td><strong>' + escapeHTML(p.receiptNo) + '</strong></td>',
                        '   <td>' + escapeHTML(p.date) + '</td>',
                        '   <td><strong class="good">' + formatCurrency(p.amount) + '</strong></td>',
                        '   <td><span class="badge badge-info">' + escapeHTML(p.method) + '</span></td>',
                        '   <td>' + escapeHTML(p.notes || "-") + '</td>',
                        '   <td>',
                        '       <button class="btn btn-danger btn-sm" onclick="deleteFeePayment(\'' + escapeHTML(p.id) + '\')" title="Delete Payment Entry"><i class="fa-solid fa-trash"></i></button>',
                        '   </td>',
                        '</tr>'
                    ].join("");
                }).join("");
            }
        }

        return summary;
    }

    window.openFeeStructureModal = function () {
        var student = getStudentById(currentStudentId);
        if (!student) return;
        var account = getStudentFeeAccount(student.id);

        document.getElementById("fsTotalFees").value = account ? account.totalFees : "";
        document.getElementById("fsDueDate").value = (account && account.dueDate) ? account.dueDate : ERP.todayKey();
        document.getElementById("fsAcademicYear").value = (account && account.academicYear) || student.academicYear || "";
        document.getElementById("fsRemarks").value = (account && account.remarks) || "";

        document.getElementById("feeStructureModal").classList.add("active");
    };

    window.saveFeeStructure = function (e) {
        e.preventDefault();
        var student = getStudentById(currentStudentId);
        if (!student) return;

        var totalFees = parseFloat(document.getElementById("fsTotalFees").value);
        var dueDate = document.getElementById("fsDueDate").value;
        var academicYear = document.getElementById("fsAcademicYear").value.trim();
        var remarks = document.getElementById("fsRemarks").value.trim();

        var allFees = getAllFeeRecords();
        var idx = allFees.findIndex(function (f) {
            return String(f.studentId).toLowerCase() === String(student.id).toLowerCase();
        });

        if (idx !== -1) {
            allFees[idx].totalFees = totalFees;
            allFees[idx].dueDate = dueDate;
            allFees[idx].academicYear = academicYear;
            allFees[idx].remarks = remarks;
        } else {
            allFees.push({
                studentId: student.id,
                totalFees: totalFees,
                dueDate: dueDate,
                academicYear: academicYear,
                remarks: remarks,
                payments: []
            });
        }

        ERP.writeStorage(FEES_KEY, allFees);
        ERP.showToast("Fee structure saved for " + student.name + ".", "success");
        ERP.addNotification({
            title: "Fee Structure Updated",
            message: "Total academic fees set to " + formatCurrency(totalFees) + " for " + student.name + " (" + student.id + ").",
            category: "system",
            severity: "info"
        });

        closeModal("feeStructureModal");
        loadAndRenderProfile();
    };

    window.openRecordPaymentModal = function () {
        var student = getStudentById(currentStudentId);
        if (!student) return;

        var account = getStudentFeeAccount(student.id);
        var setupNotice = document.getElementById("rpSetupNotice");
        var initInput = document.getElementById("rpInitialTotalFees");

        if (!account || Number(account.totalFees || 0) <= 0) {
            setupNotice.style.display = "flex";
            initInput.required = true;
            initInput.value = "";
        } else {
            setupNotice.style.display = "none";
            initInput.required = false;
        }

        document.getElementById("rpAmount").value = "";
        document.getElementById("rpDate").value = ERP.todayKey();
        document.getElementById("rpMethod").value = "UPI";
        document.getElementById("rpReceiptNo").value = "REC-" + student.id.toUpperCase() + "-" + Math.floor(1000 + Math.random() * 9000);
        document.getElementById("rpNotes").value = "";

        document.getElementById("recordPaymentModal").classList.add("active");
    };

    window.saveFeePayment = function (e) {
        e.preventDefault();
        var student = getStudentById(currentStudentId);
        if (!student) return;

        var amount = parseFloat(document.getElementById("rpAmount").value);
        var date = document.getElementById("rpDate").value;
        var method = document.getElementById("rpMethod").value;
        var receiptNo = document.getElementById("rpReceiptNo").value.trim();
        var notes = document.getElementById("rpNotes").value.trim();
        var initTotalVal = parseFloat(document.getElementById("rpInitialTotalFees").value);

        if (isNaN(amount) || amount <= 0) {
            ERP.showToast("Please enter a valid payment amount.", "warning");
            return;
        }

        var allFees = getAllFeeRecords();
        var idx = allFees.findIndex(function (f) {
            return String(f.studentId).toLowerCase() === String(student.id).toLowerCase();
        });

        var newPayment = {
            id: "PAY-" + Date.now(),
            receiptNo: receiptNo,
            date: date,
            amount: amount,
            method: method,
            notes: notes,
            recordedAt: new Date().toISOString()
        };

        if (idx !== -1) {
            if ((!allFees[idx].totalFees || allFees[idx].totalFees <= 0) && !isNaN(initTotalVal) && initTotalVal > 0) {
                allFees[idx].totalFees = initTotalVal;
            }
            if (!Array.isArray(allFees[idx].payments)) allFees[idx].payments = [];
            allFees[idx].payments.push(newPayment);
        } else {
            allFees.push({
                studentId: student.id,
                totalFees: (!isNaN(initTotalVal) && initTotalVal > 0) ? initTotalVal : amount,
                dueDate: date,
                academicYear: student.academicYear || "",
                remarks: "Academic Tuition Fee",
                payments: [newPayment]
            });
        }

        ERP.writeStorage(FEES_KEY, allFees);
        ERP.showToast("Recorded payment of " + formatCurrency(amount) + " (Receipt: " + receiptNo + ")", "success");
        ERP.addNotification({
            title: "Fee Payment Received",
            message: formatCurrency(amount) + " collected from " + student.name + " (" + receiptNo + ").",
            category: "system",
            severity: "success"
        });

        closeModal("recordPaymentModal");
        loadAndRenderProfile();
    };

    window.deleteFeePayment = async function (paymentId) {
        var student = getStudentById(currentStudentId);
        if (!student) return;
        if (!confirm("Delete this fee payment receipt? The student's pending balance will be recalculated.")) return;

        var allFees = getAllFeeRecords();
        var idx = allFees.findIndex(function (f) {
            return String(f.studentId).toLowerCase() === String(student.id).toLowerCase();
        });

        if (idx !== -1 && Array.isArray(allFees[idx].payments)) {
            allFees[idx].payments = allFees[idx].payments.filter(function (p) { return p.id !== paymentId; });
            ERP.writeStorage(FEES_KEY, allFees);
        }

        if (window.ERP && ERP.api) {
            try {
                await ERP.api.delete("/fees/" + encodeURIComponent(student.id) + "/payment/" + encodeURIComponent(paymentId));
            } catch (err) {
                console.warn("[Fee Delete] Backend API delete failed:", err && err.message);
            }
        }

        ERP.showToast("Payment receipt deleted.", "danger");
        loadAndRenderProfile();
    };

    // ---------- 7. Examination & Marks Details (Connected to erpStudentMarks) ----------
    function getAllMarksRecords() {
        return ERP.readStorage(MARKS_KEY, []);
    }

    function getStudentMarks(studentId) {
        return getAllMarksRecords().filter(function (m) {
            return String(m.studentId).toLowerCase() === String(studentId).toLowerCase();
        });
    }

    window.renderMarksSection = function (studentObj) {
        var student = studentObj || getStudentById(currentStudentId);
        if (!student) return { allCount: 0, overallPctAll: 0, recentMarks: [] };

        var allStudentMarks = getStudentMarks(student.id);
        var filterType = (document.getElementById("examTypeFilter") || {}).value || "ALL";

        var filtered = allStudentMarks.filter(function (m) {
            return filterType === "ALL" || m.examType === filterType;
        });

        // Overall KPI across ALL marks for dashboard card
        var allObt = allStudentMarks.reduce(function (s, m) { return s + (Number(m.obtainedMarks) || 0); }, 0);
        var allMax = allStudentMarks.reduce(function (s, m) { return s + (Number(m.maxMarks) || 0); }, 0);
        var overallPctAll = allMax > 0 ? (allObt / allMax) * 100 : 0;

        // Filtered KPI for Marks Tab
        var filtObt = filtered.reduce(function (s, m) { return s + (Number(m.obtainedMarks) || 0); }, 0);
        var filtMax = filtered.reduce(function (s, m) { return s + (Number(m.maxMarks) || 0); }, 0);
        var filtPct = filtMax > 0 ? (filtObt / filtMax) * 100 : 0;

        if (filtered.length === 0) {
            setText("marksTotalScore", "No Records Available");
            setText("marksAverageScore", "No Records Available");
            setText("marksOverallPct", "No Records Available");
            setText("marksGradeResult", "No Records Available");
        } else {
            var avgObt = filtObt / filtered.length;
            var overallPassed = filtPct >= 40 && filtered.every(function (m) {
                var p = m.maxMarks > 0 ? (m.obtainedMarks / m.maxMarks) * 100 : 0;
                return p >= 35;
            });
            setText("marksTotalScore", filtObt + " / " + filtMax);
            setText("marksAverageScore", avgObt.toFixed(1));
            setText("marksOverallPct", filtPct.toFixed(1) + "%");
            setText("marksGradeResult", computeGrade(filtPct) + " (" + (overallPassed ? "Pass" : "Needs Improvement") + ")");
        }

        // Subject-wise aggregation
        var subjectMap = {};
        filtered.forEach(function (m) {
            var subj = m.subjectName || "General";
            if (!subjectMap[subj]) subjectMap[subj] = { obt: 0, max: 0 };
            subjectMap[subj].obt += Number(m.obtainedMarks) || 0;
            subjectMap[subj].max += Number(m.maxMarks) || 0;
        });

        var subjectKeys = Object.keys(subjectMap);
        var barsEl = document.getElementById("subjectPerformanceBars");
        if (barsEl) {
            if (subjectKeys.length === 0) {
                barsEl.innerHTML = '<div class="empty-state-box" style="padding:20px;"><p>No Records Available</p></div>';
            } else {
                barsEl.innerHTML = subjectKeys.map(function (subj) {
                    var d = subjectMap[subj];
                    var spct = d.max > 0 ? Math.round((d.obt / d.max) * 100) : 0;
                    return [
                        '<div class="subject-bar-item">',
                        '   <div class="subject-bar-top">',
                        '       <span>' + escapeHTML(subj) + '</span>',
                        '       <span>' + d.obt + ' / ' + d.max + ' (' + spct + '%)</span>',
                        '   </div>',
                        '   <div class="subject-bar-track">',
                        '       <div class="subject-bar-fill" style="width:' + spct + '%; background:' + (spct >= 40 ? 'var(--primary)' : 'var(--danger)') + ';"></div>',
                        '   </div>',
                        '</div>'
                    ].join("");
                }).join("");
            }
        }

        // Render Chart
        drawSubjectChart(subjectKeys.map(function (subj) {
            var d = subjectMap[subj];
            return {
                label: subj,
                pct: d.max > 0 ? Math.round((d.obt / d.max) * 100) : 0
            };
        }));

        // Marks Table
        var tbody = document.getElementById("marksTableBody");
        if (tbody) {
            if (filtered.length === 0) {
                tbody.innerHTML = '<tr><td colspan="10" style="text-align:center; padding:24px; color:var(--text-muted);">No Records Available</td></tr>';
            } else {
                var sorted = filtered.slice().sort(function (a, b) {
                    return String(b.examDate || "").localeCompare(String(a.examDate || ""));
                });
                tbody.innerHTML = sorted.map(function (m) {
                    var maxM = Number(m.maxMarks) || 100;
                    var obtM = Number(m.obtainedMarks) || 0;
                    var pct = maxM > 0 ? (obtM / maxM) * 100 : 0;
                    var grade = computeGrade(pct);
                    var passed = pct >= 35;
                    var resultBadge = passed
                        ? '<span class="badge badge-present">Pass</span>'
                        : '<span class="badge badge-absent">Fail</span>';

                    return [
                        '<tr>',
                        '   <td><strong>' + escapeHTML(m.subjectName) + '</strong></td>',
                        '   <td><span class="badge badge-info">' + escapeHTML(m.examType) + '</span></td>',
                        '   <td>' + escapeHTML(m.examName) + '</td>',
                        '   <td>' + escapeHTML(m.examDate) + '</td>',
                        '   <td>' + maxM + '</td>',
                        '   <td><strong>' + obtM + '</strong></td>',
                        '   <td>' + pct.toFixed(1) + '%</td>',
                        '   <td><strong>' + grade + '</strong></td>',
                        '   <td>' + resultBadge + '</td>',
                        '   <td class="actions">',
                        '       <button class="btn btn-outline btn-sm" onclick="openAddMarksModal(\'' + escapeHTML(m.id) + '\')" title="Edit Marks"><i class="fa-solid fa-pen"></i></button>',
                        '       <button class="btn btn-danger btn-sm" onclick="deleteExamMark(\'' + escapeHTML(m.id) + '\')" title="Delete Marks"><i class="fa-solid fa-trash"></i></button>',
                        '   </td>',
                        '</tr>'
                    ].join("");
                }).join("");
            }
        }

        return {
            allCount: allStudentMarks.length,
            overallPctAll: overallPctAll,
            recentMarks: allStudentMarks.slice(-5).reverse()
        };
    };

    var lastChartItems = [];
    function drawSubjectChart(items) {
        lastChartItems = items || [];
        renderMarksChart();
    }

    function renderMarksChart() {
        var canvas = document.getElementById("marksChart");
        var emptyEl = document.getElementById("marksChartEmpty");
        if (!canvas || !emptyEl) return;

        if (!lastChartItems || lastChartItems.length === 0) {
            canvas.style.display = "none";
            emptyEl.style.display = "block";
            return;
        }

        canvas.style.display = "block";
        emptyEl.style.display = "none";

        var parent = canvas.parentElement;
        var width = parent ? parent.clientWidth : 480;
        if (width < 100) width = 480;
        var height = 270;

        var dpr = window.devicePixelRatio || 1;
        canvas.width = width * dpr;
        canvas.height = height * dpr;
        canvas.style.width = width + "px";
        canvas.style.height = height + "px";

        var ctx = canvas.getContext("2d");
        ctx.scale(dpr, dpr);
        ctx.clearRect(0, 0, width, height);

        var isDark = document.body.classList.contains("dark-theme");
        var textColor = isDark ? "#cbd5e1" : "#475569";
        var gridColor = isDark ? "#334155" : "#e2e8f0";

        var padLeft = 40;
        var padRight = 16;
        var padTop = 26;
        var padBottom = 46;
        var chartW = width - padLeft - padRight;
        var chartH = height - padTop - padBottom;

        // Draw Horizontal Gridlines (0, 25, 50, 75, 100%)
        ctx.font = "11px Segoe UI, sans-serif";
        ctx.textAlign = "right";
        ctx.textBaseline = "middle";
        [0, 25, 50, 75, 100].forEach(function (val) {
            var y = padTop + chartH - (val / 100) * chartH;
            ctx.strokeStyle = gridColor;
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(padLeft, y);
            ctx.lineTo(width - padRight, y);
            ctx.stroke();

            ctx.fillStyle = textColor;
            ctx.fillText(val + "%", padLeft - 6, y);
        });

        // Draw Bars
        var count = lastChartItems.length;
        var slotW = chartW / count;
        var barW = Math.min(48, Math.max(18, slotW * 0.55));

        lastChartItems.forEach(function (item, idx) {
            var pct = Math.min(Math.max(item.pct, 0), 100);
            var barH = (pct / 100) * chartH;
            var x = padLeft + idx * slotW + (slotW - barW) / 2;
            var y = padTop + chartH - barH;

            var grad = ctx.createLinearGradient(0, y, 0, padTop + chartH);
            if (pct >= 75) {
                grad.addColorStop(0, "#22c55e");
                grad.addColorStop(1, "#16a34a");
            } else if (pct >= 40) {
                grad.addColorStop(0, "#3b82f6");
                grad.addColorStop(1, "#2563eb");
            } else {
                grad.addColorStop(0, "#f87171");
                grad.addColorStop(1, "#dc2626");
            }

            ctx.fillStyle = grad;
            ctx.beginPath();
            if (ctx.roundRect) {
                ctx.roundRect(x, y, barW, barH, [6, 6, 0, 0]);
            } else {
                ctx.rect(x, y, barW, barH);
            }
            ctx.fill();

            // Value above bar
            ctx.fillStyle = isDark ? "#f8fafc" : "#1e293b";
            ctx.font = "bold 11px Segoe UI, sans-serif";
            ctx.textAlign = "center";
            ctx.textBaseline = "bottom";
            ctx.fillText(pct + "%", x + barW / 2, y - 4);

            // X-axis Subject label (truncated cleanly if long)
            var lbl = item.label.length > 12 ? item.label.slice(0, 11) + "..." : item.label;
            ctx.fillStyle = textColor;
            ctx.font = "11px Segoe UI, sans-serif";
            ctx.textBaseline = "top";
            ctx.fillText(lbl, x + barW / 2, padTop + chartH + 8);
        });
    }

    window.openAddMarksModal = function (markId) {
        var student = getStudentById(currentStudentId);
        if (!student) return;

        var titleEl = document.getElementById("marksModalTitle");
        var editIdEl = document.getElementById("mkEditId");

        if (markId) {
            var mark = getAllMarksRecords().find(function (m) { return m.id === markId; });
            if (!mark) return;
            if (titleEl) titleEl.innerHTML = '<i class="fa-solid fa-pen"></i> Edit Examination Marks';
            editIdEl.value = mark.id;
            document.getElementById("mkExamType").value = mark.examType;
            document.getElementById("mkExamName").value = mark.examName;
            document.getElementById("mkSubject").value = mark.subjectName;
            document.getElementById("mkDate").value = mark.examDate;
            document.getElementById("mkMaxMarks").value = mark.maxMarks;
            document.getElementById("mkObtainedMarks").value = mark.obtainedMarks;
        } else {
            if (titleEl) titleEl.innerHTML = '<i class="fa-solid fa-graduation-cap"></i> Add Examination Marks';
            editIdEl.value = "";
            document.getElementById("marksForm").reset();
            document.getElementById("mkDate").value = ERP.todayKey();
            document.getElementById("mkMaxMarks").value = 100;
        }

        document.getElementById("marksModal").classList.add("active");
    };

    window.saveExamMark = function (e) {
        e.preventDefault();
        var student = getStudentById(currentStudentId);
        if (!student) return;

        var editId = document.getElementById("mkEditId").value;
        var examType = document.getElementById("mkExamType").value;
        var examName = document.getElementById("mkExamName").value.trim();
        var subjectName = document.getElementById("mkSubject").value.trim();
        var examDate = document.getElementById("mkDate").value;
        var maxMarks = parseFloat(document.getElementById("mkMaxMarks").value);
        var obtainedMarks = parseFloat(document.getElementById("mkObtainedMarks").value);

        if (isNaN(maxMarks) || maxMarks <= 0 || isNaN(obtainedMarks) || obtainedMarks < 0 || obtainedMarks > maxMarks) {
            ERP.showToast("Obtained marks must be between 0 and Maximum Marks.", "warning");
            return;
        }

        var allMarks = getAllMarksRecords();
        if (editId) {
            var idx = allMarks.findIndex(function (m) { return m.id === editId; });
            if (idx !== -1) {
                allMarks[idx].examType = examType;
                allMarks[idx].examName = examName;
                allMarks[idx].subjectName = subjectName;
                allMarks[idx].examDate = examDate;
                allMarks[idx].maxMarks = maxMarks;
                allMarks[idx].obtainedMarks = obtainedMarks;
            }
            ERP.showToast("Examination marks updated.", "success");
        } else {
            allMarks.push({
                id: "MRK-" + Date.now() + "-" + Math.floor(Math.random() * 1000),
                studentId: student.id,
                examType: examType,
                examName: examName,
                subjectName: subjectName,
                examDate: examDate,
                maxMarks: maxMarks,
                obtainedMarks: obtainedMarks
            });
            ERP.showToast("Examination marks added for " + subjectName + ".", "success");
            ERP.addNotification({
                title: "Exam Marks Published",
                message: student.name + " (" + subjectName + " - " + examName + "): " + obtainedMarks + "/" + maxMarks + ".",
                category: "system",
                severity: "info"
            });
        }

        ERP.writeStorage(MARKS_KEY, allMarks);
        closeModal("marksModal");
        loadAndRenderProfile();
    };

    window.deleteExamMark = function (markId) {
        if (!confirm("Are you sure you want to delete this examination mark record?")) return;
        var allMarks = getAllMarksRecords().filter(function (m) { return m.id !== markId; });
        ERP.writeStorage(MARKS_KEY, allMarks);
        ERP.showToast("Examination mark record deleted.", "danger");
        loadAndRenderProfile();
    };

    // ---------- Overview Tab Render ----------
    function renderOverviewTab(student, attStats, feeStats, marksStats) {
        renderDetailGrid("overviewPersonalGrid", [
            { label: "Class & Section", value: student.classSection || student.course },
            { label: "Roll Number", value: student.rollNumber },
            { label: "Mobile Number", value: student.mobile },
            { label: "Email Address", value: student.email },
            { label: "Guardian / Father", value: student.guardianName || student.fatherName },
            { label: "Admission Date", value: student.admissionDate || student.joiningDate }
        ]);

        renderDetailGrid("overviewFeeSummary", [
            { label: "Total Academic Fees", value: feeStats.hasStructure ? formatCurrency(feeStats.totalFees) : "" },
            { label: "Paid Fees", value: feeStats.hasStructure ? formatCurrency(feeStats.paidFees) : "" },
            { label: "Pending Balance", value: feeStats.hasStructure ? formatCurrency(feeStats.pendingFees) : "" },
            { label: "Due Date", value: feeStats.dueDate }
        ]);

        var oProgWrap = document.getElementById("overviewFeeProgressWrap");
        var oProgFill = document.getElementById("overviewFeeProgressFill");
        var oProgText = document.getElementById("overviewFeeProgressText");
        if (oProgWrap && oProgFill && oProgText) {
            if (feeStats.hasStructure && feeStats.totalFees > 0) {
                oProgWrap.style.display = "block";
                oProgFill.style.width = feeStats.progressPct + "%";
                oProgText.textContent = feeStats.progressPct + "% Paid";
            } else {
                oProgWrap.style.display = "none";
            }
        }

        var attEl = document.getElementById("overviewRecentAttendance");
        if (attEl) {
            if (attStats.recentRows.length === 0) {
                attEl.innerHTML = '<div class="empty-state-box" style="padding:20px;"><p>No Records Available</p></div>';
            } else {
                attEl.innerHTML = '<div class="table-responsive"><table class="erp-table"><thead><tr><th>Date</th><th>Time</th><th>Status</th><th>Source</th></tr></thead><tbody>' +
                    attStats.recentRows.map(function (r) {
                        var b = r.isPresent ? '<span class="badge badge-present">Present</span>' : '<span class="badge badge-absent">Absent</span>';
                        return '<tr><td><strong>' + escapeHTML(r.date) + '</strong></td><td>' + escapeHTML(r.time) + '</td><td>' + b + '</td><td><small>' + escapeHTML(r.source) + '</small></td></tr>';
                    }).join("") +
                    '</tbody></table></div>';
            }
        }

        var mrkEl = document.getElementById("overviewRecentMarks");
        if (mrkEl) {
            if (marksStats.recentMarks.length === 0) {
                mrkEl.innerHTML = '<div class="empty-state-box" style="padding:20px;"><p>No Records Available</p></div>';
            } else {
                mrkEl.innerHTML = '<div class="table-responsive"><table class="erp-table"><thead><tr><th>Subject</th><th>Exam</th><th>Score</th><th>Grade</th></tr></thead><tbody>' +
                    marksStats.recentMarks.map(function (m) {
                        var pct = m.maxMarks > 0 ? Math.round((m.obtainedMarks / m.maxMarks) * 100) : 0;
                        return '<tr><td><strong>' + escapeHTML(m.subjectName) + '</strong></td><td>' + escapeHTML(m.examName) + '</td><td>' + m.obtainedMarks + '/' + m.maxMarks + ' (' + pct + '%)</td><td><span class="badge badge-info">' + computeGrade(pct) + '</span></td></tr>';
                    }).join("") +
                    '</tbody></table></div>';
            }
        }
    }

    // ---------- Edit Complete Student Profile Modal ----------
    function populateCentreDropdown(selectedCentreId) {
        var sel = document.getElementById("epCentreId");
        if (!sel) return;
        var centres = ERP.readStorage(CENTRES_KEY, []);
        sel.innerHTML = "";
        centres.forEach(function (c) {
            var opt = document.createElement("option");
            opt.value = c.id;
            opt.textContent = c.name;
            sel.appendChild(opt);
        });
        if (selectedCentreId) sel.value = selectedCentreId;
    }

    window.openEditProfileModal = function () {
        var student = getStudentById(currentStudentId);
        if (!student) return;

        editPhotoBase64 = "";
        var photoInput = document.getElementById("epPhoto");
        if (photoInput) photoInput.value = "";

        populateCentreDropdown(student.centreId || "C001");

        document.getElementById("epStudentId").value = student.id || "";
        document.getElementById("epFullName").value = student.name || "";
        document.getElementById("epAdmissionNo").value = student.admissionNumber || "";
        document.getElementById("epRollNo").value = student.rollNumber || "";
        document.getElementById("epClassSection").value = student.classSection || "";
        document.getElementById("epCourse").value = student.course || "";
        document.getElementById("epAcademicYear").value = student.academicYear || "";
        document.getElementById("epStatus").value = student.status || "Active";

        document.getElementById("epDob").value = student.dob || "";
        document.getElementById("epGender").value = student.gender || "";
        document.getElementById("epBloodGroup").value = student.bloodGroup || "";
        document.getElementById("epAdmissionDate").value = student.admissionDate || student.joiningDate || "";
        document.getElementById("epMobile").value = student.mobile || "";
        document.getElementById("epEmail").value = student.email || "";
        document.getElementById("epAddress").value = student.address || "";

        document.getElementById("epFatherName").value = student.fatherName || "";
        document.getElementById("epMotherName").value = student.motherName || "";
        document.getElementById("epGuardianName").value = student.guardianName || "";
        document.getElementById("epParentEmail").value = student.parentEmail || "";
        document.getElementById("epParentContact").value = student.parentContact || "";
        document.getElementById("epParentAltContact").value = student.parentAltContact || "";
        document.getElementById("epParentAddress").value = student.parentAddress || "";

        document.getElementById("epTransportRoute").value = student.transportRoute || "";
        document.getElementById("epTransportStop").value = student.transportStop || "";
        document.getElementById("epEmergencyName").value = student.emergencyName || "";
        document.getElementById("epEmergencyPhone").value = student.emergencyPhone || "";
        document.getElementById("epMedicalNotes").value = student.medicalNotes || "";
        document.getElementById("epPrevSchool").value = student.prevSchool || "";
        document.getElementById("epPrevGrade").value = student.prevGrade || "";

        // Reset Save / Cancel button state & loading indicator
        var saveBtn = document.getElementById("saveProfileBtn");
        var saveBtnText = document.getElementById("saveProfileBtnText");
        if (saveBtn) {
            saveBtn.disabled = false;
            var icon = saveBtn.querySelector("i");
            if (icon) icon.className = "fa-solid fa-floppy-disk";
        }
        if (saveBtnText) saveBtnText.textContent = "Save Changes";
        var cancelBtn = document.getElementById("cancelProfileBtn");
        if (cancelBtn) cancelBtn.disabled = false;

        // Reset scroll position of modal body to top
        var modalBody = document.querySelector("#editProfileModal .modal-body");
        if (modalBody) modalBody.scrollTop = 0;

        document.getElementById("editProfileModal").classList.add("active");
    };

    window.saveStudentProfile = async function (e) {
        if (e && typeof e.preventDefault === "function") e.preventDefault();

        var saveBtn = document.getElementById("saveProfileBtn");
        var saveBtnText = document.getElementById("saveProfileBtnText");
        var cancelBtn = document.getElementById("cancelProfileBtn");

        var students = getAllStudents();
        var idx = students.findIndex(function (s) {
            return String(s.id).toLowerCase() === String(currentStudentId).toLowerCase();
        });
        if (idx === -1) {
            if (typeof ERP.showToast === "function") ERP.showToast("Student not found in registry.", "danger");
            return;
        }

        var centreSel = document.getElementById("epCentreId");
        var centreId = centreSel ? centreSel.value : "C001";
        var centreName = (centreSel && centreSel.selectedIndex >= 0) ? centreSel.options[centreSel.selectedIndex].text : (students[idx].centreName || "");

        // Set Loading State
        if (saveBtn) {
            saveBtn.disabled = true;
            var icon = saveBtn.querySelector("i");
            if (icon) icon.className = "fa-solid fa-spinner fa-spin";
        }
        if (saveBtnText) saveBtnText.textContent = "Saving...";
        if (cancelBtn) cancelBtn.disabled = true;

        try {
            // Update candidate attributes
            students[idx].name = document.getElementById("epFullName").value.trim();
            students[idx].admissionNumber = document.getElementById("epAdmissionNo").value.trim();
            students[idx].rollNumber = document.getElementById("epRollNo").value.trim();
            students[idx].classSection = document.getElementById("epClassSection").value.trim();
            students[idx].studentClass = students[idx].classSection; // sync batch / department
            students[idx].course = document.getElementById("epCourse").value;
            students[idx].programme = students[idx].course;
            students[idx].academicYear = document.getElementById("epAcademicYear").value.trim();
            students[idx].centreId = centreId;
            students[idx].centreName = centreName;
            students[idx].status = document.getElementById("epStatus").value;

            students[idx].dob = document.getElementById("epDob").value;
            students[idx].gender = document.getElementById("epGender").value;
            students[idx].bloodGroup = document.getElementById("epBloodGroup").value;
            students[idx].admissionDate = document.getElementById("epAdmissionDate").value;
            students[idx].joiningDate = document.getElementById("epAdmissionDate").value || students[idx].joiningDate;
            students[idx].mobile = document.getElementById("epMobile").value.trim();
            students[idx].email = document.getElementById("epEmail").value.trim();
            students[idx].address = document.getElementById("epAddress").value.trim();

            students[idx].fatherName = document.getElementById("epFatherName").value.trim();
            students[idx].motherName = document.getElementById("epMotherName").value.trim();
            students[idx].guardianName = document.getElementById("epGuardianName").value.trim();
            students[idx].parentName = students[idx].fatherName || students[idx].guardianName || students[idx].parentName || "";
            students[idx].parentEmail = document.getElementById("epParentEmail").value.trim();
            students[idx].parentContact = document.getElementById("epParentContact").value.trim();
            students[idx].parentAltContact = document.getElementById("epParentAltContact").value.trim();
            students[idx].parentAddress = document.getElementById("epParentAddress").value.trim();

            students[idx].transportRoute = document.getElementById("epTransportRoute").value.trim();
            students[idx].transportStop = document.getElementById("epTransportStop").value.trim();
            students[idx].emergencyName = document.getElementById("epEmergencyName").value.trim();
            students[idx].emergencyPhone = document.getElementById("epEmergencyPhone").value.trim();
            students[idx].medicalNotes = document.getElementById("epMedicalNotes").value.trim();
            students[idx].prevSchool = document.getElementById("epPrevSchool").value.trim();
            students[idx].prevGrade = document.getElementById("epPrevGrade").value.trim();

            if (editPhotoBase64) {
                students[idx].photo = editPhotoBase64;
            }

            // Save to MongoDB through backend API
            if (window.ERP && ERP.api) {
                var res = await ERP.api.put("/students/" + encodeURIComponent(students[idx].id), students[idx]);
                if (res && res.data) {
                    Object.assign(students[idx], res.data);
                }
            }

            // Persist to local storage
            ERP.writeStorage(STUDENTS_KEY, students);

            // Notify all components and tabs of data update
            window.dispatchEvent(new Event("erp_data_updated"));

            if (typeof ERP.showToast === "function") {
                ERP.showToast("Student profile updated successfully in MongoDB!", "success");
            }
            if (typeof ERP.addNotification === "function") {
                ERP.addNotification({
                    title: "Student Profile Updated",
                    message: "Profile details updated for " + students[idx].name + " (" + students[idx].id + ").",
                    category: "system",
                    severity: "info"
                });
            }

            // Close modal only upon successful save
            closeModal("editProfileModal");

            // Refresh profile view immediately
            loadAndRenderProfile();

        } catch (err) {
            console.error("[Profile Update Error]", err);
            if (typeof ERP.showToast === "function") {
                ERP.showToast("Error updating student profile: " + (err.message || "Failed to reach MongoDB server"), "danger");
            }
        } finally {
            // Restore button state
            if (saveBtn) {
                saveBtn.disabled = false;
                var icon = saveBtn.querySelector("i");
                if (icon) icon.className = "fa-solid fa-floppy-disk";
            }
            if (saveBtnText) saveBtnText.textContent = "Save Changes";
            if (cancelBtn) cancelBtn.disabled = false;
        }
    };

    window.deleteStudentFromProfile = async function () {
        var student = getStudentById(currentStudentId);
        if (!student) {
            if (typeof ERP.showToast === "function") ERP.showToast("Student not found.", "danger");
            return;
        }
        var confirmed = confirm("Are you sure you want to permanently delete student " + (student.name || "") + " (" + student.id + ")?\nThis will remove all biometric face registration, linked attendance, and fee history from MongoDB.");
        if (!confirmed) return;

        // 1. Remove from local student list
        var students = getAllStudents();
        var filtered = students.filter(function (s) {
            return String(s.id).toLowerCase() !== String(student.id).toLowerCase();
        });
        ERP.writeStorage(STUDENTS_KEY, filtered);

        // 2. Delete permanently from MongoDB
        if (window.ERP && ERP.api) {
            try {
                await ERP.api.delete("/students/" + encodeURIComponent(student.id));
            } catch (err) {
                console.warn("[Profile Delete] API delete failed:", err && err.message);
            }
        }

        // 3. Clean up linked attendance records
        try {
            var records = ERP.readStorage(RECORDS_KEY, []);
            var cleanRecords = records.filter(function (r) {
                var rSid = (window.ERP && ERP.getAttendanceRecordStudentId) ? ERP.getAttendanceRecordStudentId(r) : (r.studentId || r.id || "");
                return String(rSid).toLowerCase() !== String(student.id).toLowerCase();
            });
            if (cleanRecords.length !== records.length) {
                ERP.writeStorage(RECORDS_KEY, cleanRecords);
            }
        } catch (e) {}

        // 4. Clean up linked fee records
        try {
            var fees = getAllFeeRecords();
            var cleanFees = fees.filter(function (f) {
                return String(f.studentId).toLowerCase() !== String(student.id).toLowerCase();
            });
            if (cleanFees.length !== fees.length) {
                ERP.writeStorage(FEES_KEY, cleanFees);
            }
        } catch (e) {}

        if (typeof ERP.showToast === "function") ERP.showToast("Student " + student.id + " deleted permanently.", "danger");
        if (typeof ERP.addNotification === "function") {
            ERP.addNotification({
                title: "Student Deleted",
                message: "Student " + (student.name || student.id) + " (" + student.id + ") was deleted from the system and database.",
                category: "system",
                severity: "warning"
            });
        }

        // 5. Redirect back to student list
        setTimeout(function () {
            window.location.href = "student.html";
        }, 600);
    };

    // ---------- Modal Close & Print Helpers ----------
    window.closeModal = function (modalId) {
        var modal = document.getElementById(modalId);
        if (modal) modal.classList.remove("active");
    };

    window.printStudentProfile = function () {
        var meta = document.getElementById("printGeneratedMeta");
        var student = getStudentById(currentStudentId);
        if (meta && student) {
            meta.textContent = "Student: " + student.name + " (" + student.id + ") | Generated: " + new Date().toLocaleString();
        }
        window.print();
    };

    window.addEventListener("click", function (e) {
        ["editProfileModal", "feeStructureModal", "recordPaymentModal", "marksModal"].forEach(function (id) {
            var m = document.getElementById(id);
            if (m && e.target === m) closeModal(id);
        });
    });

    // ---------- Photo FileReader Setup ----------
    document.addEventListener("DOMContentLoaded", function () {
        var epPhoto = document.getElementById("epPhoto");
        if (epPhoto) {
            epPhoto.addEventListener("change", function () {
                var file = epPhoto.files[0];
                if (file) {
                    var reader = new FileReader();
                    reader.onload = function (ev) {
                        editPhotoBase64 = ev.target.result;
                    };
                    reader.readAsDataURL(file);
                } else {
                    editPhotoBase64 = "";
                }
            });
        }

        var themeBtn = document.getElementById("themeToggle");
        if (themeBtn) {
            themeBtn.addEventListener("click", function () {
                setTimeout(renderMarksChart, 50);
            });
        }

        window.addEventListener("erp_theme_changed", function () {
            setTimeout(renderMarksChart, 50);
        });

        loadAndRenderProfile();
    });

    window.addEventListener("resize", renderMarksChart);

    // Real-time refresh when localStorage updates (e.g., face scan in another tab)
    window.addEventListener("storage", function (e) {
        if (!e || [STUDENTS_KEY, RECORDS_KEY, FEES_KEY, MARKS_KEY, CENTRES_KEY, null].indexOf(e.key) !== -1) {
            loadAndRenderProfile();
        }
    });

    window.addEventListener("erp_data_updated", loadAndRenderProfile);

})();
