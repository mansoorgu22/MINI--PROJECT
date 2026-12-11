// ==========================================================
// SMART SCHOOL ERP - EXECUTIVE DASHBOARD CONTROLLER
// File: dashboard.js
// Calculates all KPIs, charts, and feeds dynamically from real
// localStorage records across Students, Teachers, Classes,
// Attendance, Fees, Face Recognition, Centres, and Infrastructure.
// ==========================================================

(function () {
    "use strict";
    

    var STUDENT_KEY = (window.ERP && window.ERP.KEYS.STUDENTS) || "registeredFaces";
    var ATTENDANCE_KEY = (window.ERP && window.ERP.KEYS.RECORDS) || "faceAttendanceRecords";
    var CENTRES_KEY = (window.ERP && window.ERP.KEYS.CENTRES) || "erpCentres";
    var INFRA_KEY = (window.ERP && window.ERP.KEYS.INFRA) || "erpInfrastructure";
    var NOTIF_KEY = (window.ERP && window.ERP.KEYS.NOTIFICATIONS) || "erpNotifications";
    var FEES_KEY = (window.ERP && window.ERP.KEYS.FEES) || "erpStudentFees";
    var TEACHERS_KEY = (window.ERP && window.ERP.KEYS.TEACHERS) || "erpTeachers";
    var CLASSES_KEY = (window.ERP && window.ERP.KEYS.CLASSES) || "erpClasses";
    var SIDEBAR_PREF_KEY = "erpSidebarCollapsed";

    var attendanceChartMode = "daily"; // "daily" | "monthly"

    var ERP_MODULES = [
        { title: "Executive Dashboard", subtitle: "Overview, Analytics & Feeds", url: "index.html", type: "Module" },
        { title: "Student / Trainee Management", subtitle: "Admissions, Batch & Profiles", url: "student.html", type: "Module" },
        { title: "Fee Management & Receipts", subtitle: "Assign Fee, Collect Fee & Reports", url: "fees.html", type: "Module" },
        { title: "Academics & Trainers", subtitle: "Instructors, Labs, Timetable & Marks", url: "academics.html", type: "Module" },
        { title: "AI Face Attendance", subtitle: "Biometric Face Verification & Capture", url: "attendance.html", type: "Module" },
        { title: "Manage Attendance", subtitle: "Daily Attendance Logs & Manual Override", url: "attendance-manage.html", type: "Module" },
        { title: "Infrastructure Management", subtitle: "Labs, Computers, CCTV & Network", url: "infrastructure.html", type: "Module" },
        { title: "Live Centre Monitoring", subtitle: "Centre-by-Centre Operational Status", url: "live-monitoring.html", type: "Module" },
        { title: "Reports & Analytics", subtitle: "Attendance, Fee & Infrastructure Compliance", url: "reports.html", type: "Module" },
        { title: "System Notifications", subtitle: "Important Alerts & Activity Feed", url: "notifications.html", type: "Module" },
        { title: "Centre Settings & RBAC", subtitle: "Branding, Roles & Data Backup", url: "settings.html", type: "Module" }
    ];

    function readList(key) {
        if (window.ERP && typeof window.ERP.readStorage === "function") {
            return window.ERP.readStorage(key, []);
        }
        try {
            var raw = localStorage.getItem(key);
            var parsed = raw ? JSON.parse(raw) : [];
            return Array.isArray(parsed) ? parsed : [];
        } catch (e) {
            return [];
        }
    }

    function escapeHtml(value) {
        return String(value == null ? "" : value)
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#39;");
    }

    function normalizeDateKey(val) {
        if (window.ERP && typeof window.ERP.normalizeDate === "function") {
            return window.ERP.normalizeDate(val);
        }
        var d = new Date(val);
        if (isNaN(d.getTime())) return String(val || "").slice(0, 10);
        return d.toISOString().split("T")[0];
    }

    function getTodayKey() {
        if (window.ERP && typeof window.ERP.todayKey === "function") {
            return window.ERP.todayKey();
        }
        return new Date().toISOString().split("T")[0];
    }

    function getRecordStudentId(rec) {
        if (window.ERP && typeof window.ERP.getAttendanceRecordStudentId === "function") {
            return window.ERP.getAttendanceRecordStudentId(rec);
        }
        return String(rec.studentId || rec.id || "").trim();
    }

    function isPresentStatus(rec) {
        return !rec.status || String(rec.status).toLowerCase().indexOf("absent") === -1;
    }

    function formatMoney(val) {
        var sym = (window.ERP && window.ERP.getSchoolSettings) ? window.ERP.getSchoolSettings().currencySymbol : "\u20B9";
        var num = Number(val) || 0;
        return sym + num.toLocaleString("en-IN", { maximumFractionDigits: 2 });
    }

    // ---------- Clock & Branding ----------
    function updateLiveClock() {
        var now = new Date();
        var clockEl = document.getElementById("liveClock");
        if (clockEl) {
            clockEl.textContent = now.toLocaleDateString(undefined, {
                month: "short",
                day: "numeric"
            }) + " · " + now.toLocaleTimeString([], {
                hour: "2-digit",
                minute: "2-digit",
                second: "2-digit"
            });
        }
        var bannerDateEl = document.getElementById("bannerDateDisplay");
        if (bannerDateEl) {
            bannerDateEl.textContent = now.toLocaleDateString(undefined, {
                weekday: "short",
                day: "numeric",
                month: "short",
                year: "numeric"
            });
        }
    }

    function syncBrandingAndSession() {
        var settings = (window.ERP && window.ERP.getSchoolSettings) ? window.ERP.getSchoolSettings() : { schoolName: "AI-Based Real-Time Monitoring of Training Centres", academicYear: "2026-2027" };
        var user = (window.ERP && window.ERP.getCurrentUser) ? window.ERP.getCurrentUser() : { role: "Admin", name: "System Admin" };

        var schoolTitleEl = document.getElementById("sidebarSchoolName");
        var schoolSubEl = document.querySelector(".logo-subtitle");
        if (schoolTitleEl) {
            if (settings.schoolName === "AI-Based Real-Time Monitoring of Training Centres" || !settings.schoolName) {
                schoolTitleEl.textContent = "AI-Based Real-Time Monitoring";
                if (schoolSubEl) schoolSubEl.textContent = "of Training Centres";
            } else {
                schoolTitleEl.textContent = settings.schoolName;
            }
            schoolTitleEl.setAttribute("title", settings.schoolName || "AI-Based Real-Time Monitoring of Training Centres");
        }

        var yearBannerEl = document.getElementById("bannerAcademicYear");
        if (yearBannerEl) {
            var acadYear = settings.academicYear || "2026-2027";
            yearBannerEl.textContent = "Academic Year " + acadYear + " · AI Monitoring Engine Active";
        }

        var adminNameEl = document.getElementById("bannerAdminName");
        if (adminNameEl) {
            adminNameEl.textContent = user.name || "System Administrator";
        }

        var initials = String(user.name || user.role || "AD").split(/\s+/).map(function (w) { return w[0] || ""; }).join("").slice(0, 2).toUpperCase() || "AD";
        var els = {
            topbarUserAvatar: initials,
            topbarUserRoleLabel: user.role,
            dropdownUserName: user.name,
            dropdownUserRole: "Access Role: " + user.role
        };
        Object.keys(els).forEach(function (id) {
            var el = document.getElementById(id);
            if (el) el.textContent = els[id];
        });
    }

    // ---------- Navigation, Sidebar & Chart Toggles ----------
    function initNavigationControls() {
        if (window.ERP && typeof window.ERP.initShell === "function") {
            window.ERP.initShell();
        }

        var attDailyBtn = document.getElementById("attChartDailyBtn");
        var attMonthlyBtn = document.getElementById("attChartMonthlyBtn");

        window.addEventListener("erp_sidebar_toggled", function () {
            setTimeout(redrawAllCharts, 260);
        });

        window.addEventListener("erp_theme_changed", function () {
            setTimeout(redrawAllCharts, 60);
        });

        if (attDailyBtn && attMonthlyBtn) {
            attDailyBtn.addEventListener("click", function () {
                attendanceChartMode = "daily";
                attDailyBtn.classList.add("active");
                attMonthlyBtn.classList.remove("active");
                var hd = document.getElementById("attendanceChartHeading");
                if (hd) hd.textContent = "7-Day Attendance Activity";
                drawAttendanceChart();
            });

            attMonthlyBtn.addEventListener("click", function () {
                attendanceChartMode = "monthly";
                attMonthlyBtn.classList.add("active");
                attDailyBtn.classList.remove("active");
                var hd = document.getElementById("attendanceChartHeading");
                if (hd) hd.textContent = "Monthly Attendance Volume (6 Months)";
                drawAttendanceChart();
            });
        }
    }

    // ---------- Global Search ----------
    function initGlobalSearch() {
        var searchInput = document.getElementById("globalSearchInput");
        var resultsBox = document.getElementById("globalSearchResults");
        if (!searchInput || !resultsBox) return;

        function renderSearchResults(queryText) {
            var q = String(queryText || "").trim().toLowerCase();
            if (!q) {
                resultsBox.setAttribute("hidden", "");
                resultsBox.innerHTML = "";
                return;
            }

            var matches = [];
            readList(STUDENT_KEY).forEach(function (s) {
                var hay = [s.id, s.name, s.course, s.studentClass, s.section, s.centreName, s.mobile].join(" ").toLowerCase();
                if (hay.indexOf(q) !== -1) {
                    matches.push({
                        title: (s.name || "Unnamed Student") + " (" + s.id + ")",
                        subtitle: (s.studentClass ? "Class " + s.studentClass + (s.section ? "-" + s.section : "") + " · " : "") + (s.centreName || s.course || "Student Record"),
                        url: "student-profile.html?id=" + encodeURIComponent(s.id),
                        type: "Student"
                    });
                }
            });

            readList(TEACHERS_KEY).forEach(function (t) {
                var hay = [t.id, t.name, t.subject, t.department].join(" ").toLowerCase();
                if (hay.indexOf(q) !== -1) {
                    matches.push({
                        title: t.name + " (" + t.id + ")",
                        subtitle: (t.subject || "Faculty") + " · " + (t.status || "Active"),
                        url: "academics.html",
                        type: "Teacher"
                    });
                }
            });

            readList(CENTRES_KEY).forEach(function (c) {
                var hay = [c.id, c.name, c.location, c.status].join(" ").toLowerCase();
                if (hay.indexOf(q) !== -1) {
                    matches.push({
                        title: c.name || c.id,
                        subtitle: (c.location || "Campus Centre") + " · " + (c.status || "Active"),
                        url: "live-monitoring.html",
                        type: "Centre"
                    });
                }
            });

            ERP_MODULES.forEach(function (m) {
                if ((m.title + " " + m.subtitle).toLowerCase().indexOf(q) !== -1) {
                    matches.push(m);
                }
            });

            var limited = matches.slice(0, 8);
            if (limited.length === 0) {
                resultsBox.innerHTML = '<div class="search-empty-state">No records or modules matched "' + escapeHtml(queryText) + '".</div>';
            } else {
                resultsBox.innerHTML = limited.map(function (item) {
                    return '<a class="search-result-item" href="' + escapeHtml(item.url) + '">' +
                        '<div class="search-result-main">' +
                            '<strong>' + escapeHtml(item.title) + '</strong>' +
                            '<span>' + escapeHtml(item.subtitle) + '</span>' +
                        '</div>' +
                        '<span class="search-result-type">' + escapeHtml(item.type) + '</span>' +
                    '</a>';
                }).join("");
            }
            resultsBox.removeAttribute("hidden");
        }

        searchInput.addEventListener("input", function () { renderSearchResults(searchInput.value); });
        searchInput.addEventListener("focus", function () { if (searchInput.value.trim()) renderSearchResults(searchInput.value); });
        document.addEventListener("click", function (e) {
            if (!resultsBox.contains(e.target) && e.target !== searchInput) resultsBox.setAttribute("hidden", "");
        });
        document.addEventListener("keydown", function (e) {
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
                e.preventDefault();
                searchInput.focus();
            } else if (e.key === "Escape") {
                resultsBox.setAttribute("hidden", "");
                searchInput.blur();
            }
        });
    }

    // ---------- Animated Canvas Bar Chart Renderer Helper ----------
    var chartAnimFrames = {};

    function renderBarCanvas(canvasId, emptyElId, labels, values, gradTop, gradBottom, formatValFn) {
        var canvas = document.getElementById(canvasId);
        var emptyState = document.getElementById(emptyElId);
        if (!canvas || !canvas.getContext) return;

        var sumAll = values.reduce(function (a, b) { return a + b; }, 0);
        if (emptyState) {
            if (sumAll <= 0) emptyState.removeAttribute("hidden");
            else emptyState.setAttribute("hidden", "");
        }

        if (chartAnimFrames[canvasId]) {
            window.cancelAnimationFrame(chartAnimFrames[canvasId]);
            chartAnimFrames[canvasId] = null;
        }

        var dpr = Math.min(window.devicePixelRatio || 1, 2);
        var rect = canvas.parentElement.getBoundingClientRect();
        var width = Math.max(240, Math.floor(rect.width));
        var height = Math.max(165, Math.floor(rect.height));

        canvas.width = width * dpr;
        canvas.height = height * dpr;
        canvas.style.width = width + "px";
        canvas.style.height = height + "px";

        var ctx = canvas.getContext("2d");
        var reducedMotion = false;
        try {
            reducedMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        } catch (e) {}

        var startTime = performance.now();
        var duration = reducedMotion ? 0 : 460;

        function paintFrame(now) {
            var progress = duration > 0 ? Math.min(1, (now - startTime) / duration) : 1;
            var eased = 1 - Math.pow(1 - progress, 3);

            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            ctx.clearRect(0, 0, width, height);

            var isDark = document.body.classList.contains("dark-theme");
            var gridColor = isDark ? "rgba(56, 189, 248, 0.14)" : "rgba(148, 163, 184, 0.25)";
            var textColor = isDark ? "#94a3b8" : "#64748b";
            var valueColor = isDark ? "#f8fafc" : "#0f172a";

            var padLeft = 42;
            var padRight = 14;
            var padTop = 20;
            var padBottom = 30;
            var plotW = width - padLeft - padRight;
            var plotH = height - padTop - padBottom;

            var maxVal = Math.max(Math.max.apply(null, values), 1);

            ctx.save();
            ctx.strokeStyle = gridColor;
            ctx.lineWidth = 1;
            ctx.setLineDash([4, 4]);
            ctx.font = "500 10.5px Inter, system-ui, sans-serif";
            ctx.fillStyle = textColor;
            ctx.textAlign = "right";
            ctx.textBaseline = "middle";

            var steps = 4;
            for (var s = 0; s <= steps; s++) {
                var y = padTop + (plotH * s / steps);
                var tick = Math.round(maxVal * (1 - s / steps));
                ctx.beginPath();
                ctx.moveTo(padLeft, y);
                ctx.lineTo(width - padRight, y);
                ctx.stroke();
                ctx.fillText(formatValFn ? formatValFn(tick, true) : String(tick), padLeft - 7, y);
            }
            ctx.restore();

            var slotW = plotW / labels.length;
            var barW = Math.min(34, Math.max(14, slotW * 0.46));

            labels.forEach(function (lbl, idx) {
                var val = values[idx];
                var targetH = maxVal > 0 ? (val / maxVal) * plotH : 0;
                var barH = targetH * eased;
                var x = padLeft + idx * slotW + (slotW - barW) / 2;
                var y = padTop + plotH - barH;

                ctx.fillStyle = isDark ? "rgba(15, 29, 58, 0.52)" : "rgba(226, 232, 240, 0.45)";
                ctx.fillRect(x, padTop, barW, plotH);

                if (barH > 0) {
                    var grad = ctx.createLinearGradient(0, y, 0, padTop + plotH);
                    grad.addColorStop(0, gradTop);
                    grad.addColorStop(1, gradBottom);
                    ctx.save();
                    if (isDark) {
                        ctx.shadowColor = gradTop;
                        ctx.shadowBlur = 12;
                    }
                    ctx.fillStyle = grad;
                    ctx.beginPath();
                    if (typeof ctx.roundRect === "function") {
                        ctx.roundRect(x, y, barW, barH, [6, 6, 0, 0]);
                        ctx.fill();
                    } else {
                        ctx.fillRect(x, y, barW, barH);
                    }
                    ctx.restore();

                    if (progress >= 0.6) {
                        ctx.fillStyle = valueColor;
                        ctx.font = "700 10.5px Inter, system-ui, sans-serif";
                        ctx.textAlign = "center";
                        ctx.textBaseline = "bottom";
                        ctx.fillText(formatValFn ? formatValFn(val, false) : String(val), x + barW / 2, y - 4);
                    }
                }

                ctx.fillStyle = textColor;
                ctx.font = "500 10.5px Inter, system-ui, sans-serif";
                ctx.textAlign = "center";
                ctx.textBaseline = "top";
                ctx.fillText(lbl, x + barW / 2, padTop + plotH + 9);
            });

            if (progress < 1) {
                chartAnimFrames[canvasId] = window.requestAnimationFrame(paintFrame);
            } else {
                chartAnimFrames[canvasId] = null;
            }
        }

        chartAnimFrames[canvasId] = window.requestAnimationFrame(paintFrame);
    }

    // ---------- Attendance Daily / Monthly Chart ----------
    function drawAttendanceChart() {
        var records = readList(ATTENDANCE_KEY);
        var today = new Date();
        var labels = [];
        var values = [];

        if (attendanceChartMode === "monthly") {
            var monthBuckets = {};
            for (var m = 5; m >= 0; m--) {
                var md = new Date(today.getFullYear(), today.getMonth() - m, 1);
                var mKey = md.getFullYear() + "-" + String(md.getMonth() + 1).padStart(2, "0");
                labels.push(md.toLocaleDateString(undefined, { month: "short", year: "2-digit" }));
                monthBuckets[mKey] = 0;
            }
            var monthKeys = Object.keys(monthBuckets);
            var seenPerDay = {};
            records.forEach(function (rec) {
                if (!isPresentStatus(rec)) return;
                var dKey = normalizeDateKey(rec.date || rec.canonicalDate);
                var sid = getRecordStudentId(rec).toLowerCase();
                if (!dKey || !sid) return;
                var monthPart = dKey.slice(0, 7);
                if (monthBuckets[monthPart] !== undefined) {
                    var uniq = dKey + "|" + sid;
                    if (!seenPerDay[uniq]) {
                        seenPerDay[uniq] = true;
                        monthBuckets[monthPart]++;
                    }
                }
            });
            values = monthKeys.map(function (k) { return monthBuckets[k]; });
        } else {
            var dayBuckets = {};
            var dayKeys = [];
            for (var i = 6; i >= 0; i--) {
                var d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - i);
                var key = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
                dayKeys.push(key);
                labels.push(d.toLocaleDateString(undefined, { weekday: "short", day: "numeric" }));
                dayBuckets[key] = {};
            }
            records.forEach(function (rec) {
                if (!isPresentStatus(rec)) return;
                var recKey = normalizeDateKey(rec.date || rec.canonicalDate);
                var sid = getRecordStudentId(rec).toLowerCase();
                if (dayBuckets[recKey] && sid) {
                    dayBuckets[recKey][sid] = true;
                }
            });
            values = dayKeys.map(function (k) { return Object.keys(dayBuckets[k]).length; });
        }

        renderBarCanvas("attendanceTrendChart", "trendEmptyState", labels, values, "#06b6d4", "#2563eb");
    }

    // ---------- Monthly Fee Collection Chart ----------
    function drawFeeAnalyticsChart() {
        var analytics = (window.ERP && window.ERP.getAllFeeAnalytics)
            ? window.ERP.getAllFeeAnalytics()
            : { transactions: [] };
        var today = new Date();
        var monthKeys = [];
        var labels = [];
        var buckets = {};

        for (var m = 5; m >= 0; m--) {
            var md = new Date(today.getFullYear(), today.getMonth() - m, 1);
            var key = md.getFullYear() + "-" + String(md.getMonth() + 1).padStart(2, "0");
            monthKeys.push(key);
            labels.push(md.toLocaleDateString(undefined, { month: "short" }));
            buckets[key] = 0;
        }

        analytics.transactions.forEach(function (txn) {
            var mPart = String(txn.date || "").slice(0, 7);
            if (buckets[mPart] !== undefined) {
                buckets[mPart] += Number(txn.amount) || 0;
            }
        });

        var values = monthKeys.map(function (k) { return buckets[k]; });
        renderBarCanvas("feeAnalyticsChart", "feeChartEmptyState", labels, values, "#10b981", "#059669", function (val, isAxis) {
            if (val >= 1000 && isAxis) return Math.round(val / 1000) + "k";
            if (val >= 1000 && !isAxis) return (val / 1000).toFixed(1).replace(/\.0$/, "") + "k";
            return String(Math.round(val));
        });
    }

    function redrawAllCharts() {
        drawAttendanceChart();
        drawFeeAnalyticsChart();
    }

    // ---------- Main Dashboard Telemetry & Feeds ----------
    function updateDashboardStats() {
        syncBrandingAndSession();

        var students = readList(STUDENT_KEY);
        var attendanceRecords = readList(ATTENDANCE_KEY);
        var centres = readList(CENTRES_KEY);
        var infra = readList(INFRA_KEY);
        var notifications = readList(NOTIF_KEY);
        var teachers = readList(TEACHERS_KEY);
        var classes = readList(CLASSES_KEY);

        var feeAnalytics = (window.ERP && window.ERP.getAllFeeAnalytics)
            ? window.ERP.getAllFeeAnalytics()
            : { totalAssigned: 0, totalCollected: 0, totalPending: 0, transactions: [] };

        var today = getTodayKey();
        var todayLabel = document.getElementById("todayDateLabel");
        if (todayLabel) {
            todayLabel.textContent = "Live attendance summary for " + new Date().toLocaleDateString(undefined, {
                weekday: "long", month: "short", day: "numeric", year: "numeric"
            });
        }

        // 1. Attendance Calculation
        var todayPresentMap = {};
        attendanceRecords.forEach(function (rec) {
            var rDate = normalizeDateKey(rec.date || rec.canonicalDate);
            var sid = getRecordStudentId(rec).toLowerCase();
            if (rDate === today && sid && isPresentStatus(rec)) {
                todayPresentMap[sid] = true;
            }
        });

        var totalStudents = students.length;
        var activeStudents = students.filter(function (s) { return String(s.status || "Active").toLowerCase() === "active"; }).length;
        var presentStudents = 0;
        students.forEach(function (s) {
            if (todayPresentMap[String(s.id).toLowerCase()]) presentStudents++;
        });
        var absentStudents = Math.max(0, totalStudents - presentStudents);
        var attendancePct = totalStudents > 0 ? Math.round((presentStudents / totalStudents) * 100) : 0;

        // 2. Teachers & Classes Calculation
        var totalTeachers = teachers.length;
        var activeTeachers = teachers.filter(function (t) { return String(t.status || "Active").toLowerCase() === "active"; }).length;
        var distinctClassKeys = {};
        classes.forEach(function (c) {
            var key = String((c.className || "") + "-" + (c.section || "")).trim().toLowerCase();
            if (key && key !== "-") distinctClassKeys[key] = true;
        });
        students.forEach(function (s) {
            if (s.studentClass) {
                var key = String(s.studentClass + "-" + (s.section || "")).trim().toLowerCase();
                distinctClassKeys[key] = true;
            }
        });
        var totalClasses = classes.length > 0 ? classes.length : Object.keys(distinctClassKeys).length;

        // 3. Face Recognition Status
        var faceReadyCount = students.filter(function (s) {
            return s.faceRegistered === true || (Array.isArray(s.descriptor) && s.descriptor.length === 128);
        }).length;
        var facePendingCount = Math.max(0, totalStudents - faceReadyCount);
        var faceCoveragePct = totalStudents > 0 ? Math.round((faceReadyCount / totalStudents) * 100) : 0;

        // 4. Centres & Infrastructure Calculation
        var totalCentres = centres.length;
        var activeCentres = centres.filter(function (c) { return String(c.status || "Active").toLowerCase() === "active"; }).length;
        var totalInfra = infra.length;
        var activeInfra = infra.filter(function (i) { return i.status === "Active"; }).length;
        var maintenanceInfra = infra.filter(function (i) {
            return i.status === "Under Maintenance" || i.status === "Needs Attention" || i.status === "Inactive";
        }).length;
        var cctvCount = infra.filter(function (i) {
            return String(i.category || i.type || "").toLowerCase().indexOf("cctv") !== -1;
        }).length;
        var digitalCount = infra.filter(function (i) {
            var cat = String(i.category || i.type || "").toLowerCase();
            return cat.indexOf("smart") !== -1 || cat.indexOf("computer") !== -1;
        }).length;
        var complianceScore = totalInfra > 0
            ? Math.round((activeInfra / totalInfra) * 100)
            : (totalCentres > 0 ? Math.round((activeCentres / totalCentres) * 100) : 0);

        // 5. Populate KPI Cards with Animated Real Counters & High-Contrast Icons
        setAnimatedText("kpiTotalStudents", totalStudents);
        setMeta("kpiStudentsMeta", "fa-circle-check", activeStudents + " Active · " + faceReadyCount + " Face IDs Ready");

        setAnimatedText("kpiTotalTeachers", totalTeachers);
        setMeta("kpiTeachersMeta", "fa-user-tie", totalTeachers > 0 ? (activeTeachers + " Active faculty members") : "Add teachers in Academics");

        setAnimatedText("kpiTotalClasses", totalClasses);
        setMeta("kpiClassesMeta", "fa-chalkboard", Object.keys(distinctClassKeys).length + " active class/section groups");

        setAnimatedText("kpiPresentToday", presentStudents);
        setMeta("kpiPresentMeta", "fa-chart-pie", attendancePct + "% Today's Attendance · " + absentStudents + " Absent");

        setAnimatedText("kpiTotalFeeCollection", formatMoney(feeAnalytics.totalCollected));
        setMeta("kpiFeeCollectedMeta", "fa-receipt", feeAnalytics.transactions.length + " verified payment receipts");

        setAnimatedText("kpiPendingFees", formatMoney(feeAnalytics.totalPending));
        setMeta("kpiPendingFeesMeta", "fa-hourglass-half", "Assigned total: " + formatMoney(feeAnalytics.totalAssigned));

        setAnimatedText("kpiTotalCentres", totalCentres);
        setMeta("kpiCentresMeta", "fa-building-columns", activeCentres + " Active · " + Math.max(0, totalCentres - activeCentres) + " Inactive");

        setAnimatedText("kpiComplianceScore", complianceScore + "%");
        setMeta("kpiComplianceMeta", "fa-shield-halved", totalInfra > 0 ? (activeInfra + " of " + totalInfra + " assets operational") : "Based on active centres");

        // 5b. Update 3D Smart Campus Digital Twin HUD & Real Centre Nodes
        setAnimatedText("twinHudCentres", totalCentres);
        setAnimatedText("twinHudStudents", totalStudents);
        setAnimatedText("twinHudPresent", presentStudents);
        setAnimatedText("twinHudAttendancePct", attendancePct + "%");
        setAnimatedText("twinSideCompliance", complianceScore + "%");
        setAnimatedText("twinSideFaces", faceReadyCount);

        var twinStatusBadge = document.getElementById("twinLiveStatusBadge");
        if (twinStatusBadge) {
            var hasActive = activeCentres > 0 || totalStudents > 0;
            twinStatusBadge.textContent = hasActive ? (activeCentres + "/" + Math.max(totalCentres, activeCentres) + " ACTIVE") : "STANDBY";
            twinStatusBadge.className = "badge " + (hasActive ? "good" : "warning");
        }

        var twinNodesEl = document.getElementById("twinCentreNodesList");
        if (twinNodesEl) {
            if (centres.length === 0) {
                twinNodesEl.innerHTML = '<div class="empty-feed-box">No training centres configured yet. Add centres in Infrastructure.</div>';
            } else {
                twinNodesEl.innerHTML = centres.map(function (c) {
                    var cActive = String(c.status || "Active").toLowerCase() === "active";
                    var cStudents = students.filter(function (s) {
                        return (c.id && s.centreId === c.id) || (c.name && s.centreName === c.name);
                    });
                    var cPresent = 0;
                    cStudents.forEach(function (s) {
                        if (todayPresentMap[String(s.id).toLowerCase()]) cPresent++;
                    });
                    var rightLabel = cStudents.length > 0
                        ? (cPresent + "/" + cStudents.length + " Present")
                        : (c.status || "Active");
                    return '<div class="twin-node-row">' +
                        '<div class="twin-node-left">' +
                            '<span class="twin-node-dot ' + (cActive ? "active" : "warn") + '"></span>' +
                            '<div class="twin-node-meta">' +
                                '<strong>' + escapeHtml(c.name || c.id || "Training Centre") + '</strong>' +
                                '<span>' + escapeHtml(c.location || c.id || "Registered Node") + '</span>' +
                            '</div>' +
                        '</div>' +
                        '<span class="twin-node-stat">' + escapeHtml(rightLabel) + '</span>' +
                    '</div>';
                }).join("");
            }
        }

        if (window.Campus3DTwin && typeof window.Campus3DTwin.updateData === "function") {
            window.Campus3DTwin.updateData({
                totalCentres: totalCentres,
                activeCentres: activeCentres,
                totalStudents: totalStudents,
                presentStudents: presentStudents,
                attendancePct: attendancePct,
                complianceScore: complianceScore,
                faceReadyCount: faceReadyCount,
                centres: centres
            });
        }

        // Primary Training Centre Overview Card
        updateCentreCard();

        // 6. Attendance Overview Panel
        setAnimatedText("attendancePercentValue", attendancePct + "%");
        var progressFill = document.querySelector(".attendance-panel .progress-fill");
        if (progressFill) progressFill.style.width = attendancePct + "%";
        setText("presentCountValue", presentStudents);
        setText("absentCountValue", absentStudents);

        // 6b. Biometric Face Recognition Status Panel
        setText("faceMetricTotal", totalStudents);
        setText("faceMetricRegistered", faceReadyCount);
        setText("faceMetricPending", facePendingCount);
        var faceFill = document.getElementById("faceCoverageFill");
        if (faceFill) faceFill.style.width = faceCoveragePct + "%";

        // 7. Student & Faculty Overview Panel
        setText("studentOverviewActive", activeStudents);
        setText("studentOverviewFaceReady", faceReadyCount);
        setText("studentOverviewBatches", Object.keys(distinctClassKeys).length || totalClasses);

        var batchDistEl = document.getElementById("studentBatchDistribution");
        if (batchDistEl) {
            var batchMap = {};
            students.forEach(function (s) {
                var b = s.studentClass || s.course || "General";
                batchMap[b] = (batchMap[b] || 0) + 1;
            });
            var bKeys = Object.keys(batchMap);
            if (bKeys.length === 0) {
                batchDistEl.innerHTML = '<div class="empty-feed-box"><i class="fa-solid fa-graduation-cap" style="font-size:24px;opacity:0.35;margin-bottom:6px;display:block;"></i> No student batches registered yet.</div>';
            } else {
                batchDistEl.innerHTML = bKeys.map(function (k) {
                    return '<div style="display:flex; justify-content:space-between; align-items:center; padding:10px 14px; background:var(--bg-muted); border-radius:var(--r-sm); border:1px solid var(--border-default);">' +
                        '<span style="font-weight:600; font-size:13px; color:var(--text-primary);"><i class="fa-solid fa-users-rectangle" style="color:var(--erp-blue); margin-right:8px;"></i> Batch: ' + escapeHtml(k) + '</span>' +
                        '<span class="badge badge-active" style="font-size:12px; font-weight:700;">' + batchMap[k] + ' Student' + (batchMap[k] > 1 ? 's' : '') + ' Enrolled</span>' +
                    '</div>';
                }).join("");
            }
        }

        setText("facultyOverviewTotal", totalTeachers);
        setText("facultyOverviewActive", activeTeachers);
        var assignedClassesCount = teachers.filter(function (t) { return !!t.assignedClass; }).length;
        setText("facultyOverviewClasses", assignedClassesCount > 0 ? assignedClassesCount : totalClasses);

        var facultyEl = document.getElementById("facultyRosterSummary");
        if (facultyEl) {
            if (teachers.length === 0) {
                facultyEl.innerHTML = '<div class="empty-feed-box"><i class="fa-solid fa-chalkboard-user" style="font-size:24px;opacity:0.35;margin-bottom:6px;display:block;"></i> No faculty members registered. Add teachers in Academics.</div>';
            } else {
                facultyEl.innerHTML = teachers.slice(0, 3).map(function (t) {
                    var tInitials = String(t.name || "TC").split(/\s+/).map(function (w) { return w[0] || ""; }).join("").slice(0, 2).toUpperCase();
                    var dept = t.department || t.category || "Faculty";
                    var subj = t.subject ? (" · " + t.subject) : "";
                    var assigned = t.assignedClass ? ("Assigned: " + t.assignedClass) : (t.status || "Active");
                    return '<div class="recent-feed-row" style="text-decoration:none; cursor:default;">' +
                        '<div class="recent-feed-main">' +
                            '<div class="recent-feed-avatar" style="background:#f3e8ff; color:#7c3aed;">' + escapeHtml(tInitials) + '</div>' +
                            '<div class="recent-feed-copy">' +
                                '<strong>' + escapeHtml(t.name) + ' (' + escapeHtml(t.id || 'FAC') + ')</strong>' +
                                '<span>' + escapeHtml(dept + subj) + '</span>' +
                            '</div>' +
                        '</div>' +
                        '<div class="recent-feed-right">' +
                            '<span class="badge badge-active">' + escapeHtml(assigned) + '</span>' +
                        '</div>' +
                    '</div>';
                }).join("");
            }
        }

        // 8. Fee Summary Tiles & Collection Efficiency
        setText("feeMetricAssigned", formatMoney(feeAnalytics.totalAssigned));
        setText("feeMetricCollected", formatMoney(feeAnalytics.totalCollected));
        setText("feeMetricPending", formatMoney(feeAnalytics.totalPending));

        var efficiencyPct = feeAnalytics.totalAssigned > 0
            ? Math.min(100, Math.round((feeAnalytics.totalCollected / feeAnalytics.totalAssigned) * 100))
            : (feeAnalytics.totalCollected > 0 ? 100 : 0);
        setText("feeCollectionEfficiencyLabel", efficiencyPct + "%");
        var effFill = document.getElementById("feeCollectionEfficiencyFill");
        if (effFill) effFill.style.width = efficiencyPct + "%";

        var monList = document.getElementById("recentMonitoringList");
        if (monList) {
            var todayScans = attendanceRecords.filter(function (r) {
                return normalizeDateKey(r.date || r.canonicalDate) === today;
            }).slice(-3).reverse();

            if (todayScans.length === 0) {
                monList.innerHTML = '<div class="empty-feed-box">No biometric or manual attendance monitoring scans recorded today.</div>';
            } else {
                monList.innerHTML = todayScans.map(function (rec) {
                    var sid = getRecordStudentId(rec);
                    var stBadge = isPresentStatus(rec) ? "good" : "warning";
                    return '<a class="recent-feed-row" href="attendance-manage.html">' +
                        '<div class="recent-feed-main">' +
                            '<div class="recent-feed-avatar"><i class="fa-solid fa-camera"></i></div>' +
                            '<div class="recent-feed-copy">' +
                                '<strong>' + escapeHtml(rec.name || sid) + ' (' + escapeHtml(sid) + ')</strong>' +
                                '<span>' + escapeHtml(rec.centreName || "Campus Centre") + ' · ' + escapeHtml(rec.source || "Face Recognition") + '</span>' +
                            '</div>' +
                        '</div>' +
                        '<div class="recent-feed-right">' +
                            '<span class="badge ' + stBadge + '">' + escapeHtml(rec.status || "Present") + '</span>' +
                            '<span>' + escapeHtml(rec.time || "") + '</span>' +
                        '</div>' +
                    '</a>';
                }).join("");
            }
        }

        // 9. Recent Student Registrations Feed
        var regList = document.getElementById("recentRegistrationsList");
        if (regList) {
            if (students.length === 0) {
                regList.innerHTML = '<div class="empty-feed-box">No students registered yet. Add your first student to activate attendance and fees.</div>';
            } else {
                var recentStudents = students.slice(-4).reverse();
                regList.innerHTML = recentStudents.map(function (stu) {
                    var initials = String(stu.name || "ST").split(/\s+/).map(function (w) { return w[0] || ""; }).join("").slice(0, 2).toUpperCase();
                    var clsLabel = stu.classSection || (stu.studentClass ? ("Class " + stu.studentClass + (stu.section ? "-" + stu.section : "")) : (stu.course || "Enrolled"));
                    var regDate = stu.joiningDate || (stu.registeredAt ? normalizeDateKey(stu.registeredAt) : "");
                    return '<a class="recent-feed-row" href="student-profile.html?id=' + encodeURIComponent(stu.id) + '">' +
                        '<div class="recent-feed-main">' +
                            '<div class="recent-feed-avatar">' + escapeHtml(initials) + '</div>' +
                            '<div class="recent-feed-copy">' +
                                '<strong>' + escapeHtml(stu.name) + ' (' + escapeHtml(stu.id) + ')</strong>' +
                                '<span>' + escapeHtml(clsLabel) + ' · ' + escapeHtml(stu.centreName || "Campus") + '</span>' +
                            '</div>' +
                        '</div>' +
                        '<div class="recent-feed-right">' +
                            '<strong>' + escapeHtml(stu.status || "Active") + '</strong>' +
                            '<span>' + escapeHtml(regDate || "Registered") + '</span>' +
                        '</div>' +
                    '</a>';
                }).join("");
            }
        }

        // 10. Recent Fee Transactions Feed
        var feeList = document.getElementById("recentFeeTransactionsList");
        if (feeList) {
            if (feeAnalytics.transactions.length === 0) {
                feeList.innerHTML = '<div class="empty-feed-box">No fee transactions recorded yet. Verify a Student ID in Fee Management to collect fees.</div>';
            } else {
                feeList.innerHTML = feeAnalytics.transactions.slice(0, 4).map(function (txn) {
                    return '<a class="recent-feed-row" href="fees.html">' +
                        '<div class="recent-feed-main">' +
                            '<div class="recent-feed-avatar" style="background:#ecfdf5; color:#059669;"><i class="fa-solid fa-receipt"></i></div>' +
                            '<div class="recent-feed-copy">' +
                                '<strong>' + escapeHtml(txn.studentName) + ' (' + escapeHtml(txn.studentId) + ')</strong>' +
                                '<span>' + escapeHtml(txn.category) + ' · ' + escapeHtml(txn.method) + ' · ' + escapeHtml(txn.transactionId) + '</span>' +
                            '</div>' +
                        '</div>' +
                        '<div class="recent-feed-right">' +
                            '<strong style="color:#059669;">' + formatMoney(txn.amount) + '</strong>' +
                            '<span>' + escapeHtml(txn.date) + '</span>' +
                        '</div>' +
                    '</a>';
                }).join("");
            }
        }

        // 11. Infrastructure & Centres Overview
        updateCentreCard();

        setText("infraTotalBadge", totalInfra + " Asset" + (totalInfra === 1 ? "" : "s"));
        setText("infraActiveDesc", totalInfra > 0 ? (activeInfra + " of " + totalInfra + " equipment items active") : "No equipment records added");
        var infraActiveBadge = document.getElementById("infraActiveBadge");
        if (infraActiveBadge) {
            infraActiveBadge.textContent = activeInfra + " Active";
            infraActiveBadge.className = activeInfra > 0 || totalInfra === 0 ? "good" : "warning";
        }
        setText("infraCctvDesc", "Security cameras & biometric surveillance nodes");
        setText("infraCctvBadge", cctvCount + " Units");
        setText("infraDigitalDesc", "Smart boards and computer workstation labs");
        setText("infraDigitalBadge", digitalCount + " Units");
        setText("infraMaintDesc", maintenanceInfra > 0 ? (maintenanceInfra + " assets flagged for maintenance or offline") : (totalInfra > 0 ? "All registered equipment healthy" : "No maintenance alerts"));
        var infraMaintBadge = document.getElementById("infraMaintBadge");
        if (infraMaintBadge) {
            infraMaintBadge.textContent = maintenanceInfra + " Alerts";
            infraMaintBadge.className = maintenanceInfra > 0 ? "warning" : "good";
        }

        // 12. Compliance & Monitoring Statistics (Section 7)
        setText("complianceScoreBig", complianceScore + "%");
        setText("complianceScoreBadge", complianceScore + "% Operational");
        var compScoreBar = document.getElementById("complianceScoreBar");
        if (compScoreBar) compScoreBar.style.width = complianceScore + "%";
        setText("complianceScoreDesc", totalInfra > 0 ? (activeInfra + " of " + totalInfra + " operational assets verified") : "Based on active centres and asset records");

        setText("complianceFaceRate", faceCoveragePct + "%");
        setText("complianceFaceBadge", faceCoveragePct + "% Enrolled");
        var compFaceBar = document.getElementById("complianceFaceBar");
        if (compFaceBar) compFaceBar.style.width = faceCoveragePct + "%";
        setText("complianceFaceDesc", totalStudents > 0 ? (faceReadyCount + " of " + totalStudents + " students verified") : "No enrolled students registered");

        setText("complianceFeeRate", efficiencyPct + "%");
        setText("complianceFeeBadge", efficiencyPct + "% Collected");
        var compFeeBar = document.getElementById("complianceFeeBar");
        if (compFeeBar) compFeeBar.style.width = efficiencyPct + "%";
        setText("complianceFeeDesc", formatMoney(feeAnalytics.totalCollected) + " collected of " + formatMoney(feeAnalytics.totalAssigned) + " total");

        var hasTelemetry = totalStudents > 0 || totalTeachers > 0 || totalInfra > 0;
        setText("complianceAuditStatus", hasTelemetry ? "Active" : "Pending Setup");
        var auditBadge = document.getElementById("complianceAuditBadge");
        if (auditBadge) {
            auditBadge.textContent = hasTelemetry ? "Live Auditing" : "Idle";
            auditBadge.className = "badge " + (hasTelemetry ? "good" : "warning");
        }

        // 13. Module Shortcuts Metadata
        setText("modStudentMeta", totalStudents + " verified students · View profiles & admissions");
        setText("modFeeMeta", formatMoney(feeAnalytics.totalCollected) + " collected · " + formatMoney(feeAnalytics.totalPending) + " pending");
        setText("modAcademicsMeta", totalTeachers + " teachers · " + totalClasses + " classes configured");
        setText("modInfraMeta", totalInfra + " assets registered · " + totalCentres + " centres");
        setText("modSettingsMeta", "Role: " + ((window.ERP && window.ERP.getCurrentUser) ? window.ERP.getCurrentUser().role : "Admin"));

        // 14. Important Notifications Feeds (Section 8)
        var notifList = document.getElementById("recentNotificationsList");
        if (notifList) {
            if (notifications.length === 0) {
                notifList.innerHTML = '<div class="empty-feed-box"><i class="fa-regular fa-bell-slash" style="font-size:24px;opacity:0.35;margin-bottom:6px;display:block;"></i> No alerts or notifications recorded.</div>';
            } else {
                notifList.innerHTML = notifications.slice(0, 4).map(function (n) {
                    var sev = n.severity === "danger" || n.severity === "warning" ? "warning" : "good";
                    var icon = sev === "warning" ? "fa-triangle-exclamation" : "fa-circle-check";
                    var label = n.severity === "danger" ? "CRITICAL" : (n.severity === "warning" ? "ATTN" : "INFO");
                    var timeText = n.timestamp ? new Date(n.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "";
                    return '<div class="recent-feed-row" style="text-decoration:none; cursor:default;">' +
                        '<div class="recent-feed-main">' +
                            '<div class="recent-feed-avatar" style="' + (sev === "warning" ? "background:#fef3c7; color:#d97706;" : "background:#eff6ff; color:#2563eb;") + '"><i class="fa-solid ' + icon + '"></i></div>' +
                            '<div class="recent-feed-copy">' +
                                '<strong>' + escapeHtml(n.title || "System Notification") + '</strong>' +
                                '<span>' + escapeHtml(n.message || "") + (timeText ? " · " + escapeHtml(timeText) : "") + '</span>' +
                            '</div>' +
                        '</div>' +
                        '<div class="recent-feed-right">' +
                            '<span class="badge ' + sev + '">' + label + '</span>' +
                        '</div>' +
                    '</div>';
                }).join("");
            }
        }

        var alertsPanel = document.querySelector(".panel.alerts");
        if (alertsPanel) {
            var headingEl = alertsPanel.querySelector(".panel-heading");
            alertsPanel.innerHTML = "";
            if (headingEl) alertsPanel.appendChild(headingEl);

            if (notifications.length === 0) {
                var emptyRow = document.createElement("div");
                emptyRow.className = "alert-item";
                emptyRow.innerHTML =
                    '<div class="alert-icon good"><i class="fa-solid fa-circle-info"></i></div>' +
                    '<div class="alert-content"><h4>No Important Notifications</h4><p>Admissions, fee receipts, and system monitoring alerts appear here automatically.</p></div>' +
                    '<span class="badge good">IDLE</span>';
                alertsPanel.appendChild(emptyRow);
            } else {
                notifications.slice(0, 4).forEach(function (n) {
                    var sev = n.severity === "danger" || n.severity === "warning" ? "warning" : "good";
                    var icon = sev === "warning" ? "fa-triangle-exclamation" : "fa-circle-check";
                    var label = n.severity === "danger" ? "CRITICAL" : (n.severity === "warning" ? "ATTN" : "INFO");
                    var timeText = n.timestamp ? new Date(n.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "";

                    var item = document.createElement("div");
                    item.className = "alert-item";
                    item.innerHTML =
                        '<div class="alert-icon ' + sev + '"><i class="fa-solid ' + icon + '"></i></div>' +
                        '<div class="alert-content">' +
                            '<h4>' + escapeHtml(n.title || "System Notification") + '</h4>' +
                            '<p>' + escapeHtml(n.message || "") + (timeText ? " · " + escapeHtml(timeText) : "") + '</p>' +
                        '</div>' +
                        '<span class="badge ' + sev + '">' + label + '</span>';
                    alertsPanel.appendChild(item);
                });
            }
        }

        if (window.ERP && typeof window.ERP.updateNotifBadge === "function") {
            window.ERP.updateNotifBadge();
        }

        redrawAllCharts();
    }

    function setText(id, val) {
        var el = document.getElementById(id);
        if (el) el.textContent = String(val);
    }

    function setAnimatedText(id, val) {
        var el = document.getElementById(id);
        if (!el) return;
        if (window.ERP3D && typeof window.ERP3D.animateStatText === "function") {
            window.ERP3D.animateStatText(el, val);
        } else {
            el.textContent = String(val);
        }
    }

    function setMeta(id, iconCls, text) {
        var el = document.getElementById(id);
        if (!el) return;
        el.innerHTML = '<i class="fa-solid ' + (iconCls || 'fa-circle-info') + '" style="font-size:11px;margin-right:5px;"></i> ' + escapeHtml(text);
    }

    // ---------- Training Centre Status & Management ----------
    function updateCentreCard() {
        var centre = (window.ERP && typeof ERP.getPrimaryCentre === "function")
            ? ERP.getPrimaryCentre()
            : null;

        var centreEmpty = document.getElementById("centreEmptyState");
        var statusEl = document.getElementById("centreDisplayStatus");

        if (!centre || !centre.name) {
            setText("centreDisplayTitle", "No Centre Configured");
            setText("centreDisplayLocation", "Not specified");
            setText("centreDisplayHead", "Not assigned");
            setText("centreDisplayId", "—");
            if (statusEl) {
                statusEl.className = "badge badge-inactive";
                statusEl.innerHTML = '<i class="fa-solid fa-circle-xmark"></i> No Centre Active';
            }
            if (centreEmpty) centreEmpty.removeAttribute("hidden");
        } else {
            setText("centreDisplayTitle", centre.name);
            setText("centreDisplayLocation", centre.location || "Campus Centre");
            setText("centreDisplayHead", centre.head || "Centre Head");
            setText("centreDisplayId", centre.id ? ("Code: " + centre.id) : "—");
            if (statusEl) {
                var isAct = String(centre.status || "Active").toLowerCase() === "active";
                statusEl.className = "badge " + (isAct ? "badge-active" : "badge-inactive");
                statusEl.innerHTML = '<i class="fa-solid ' + (isAct ? "fa-circle-check" : "fa-circle-xmark") + '"></i> ' + escapeHtml(centre.status || "Active");
            }
            if (centreEmpty) centreEmpty.setAttribute("hidden", "");
        }
    }

    window.openEditCentreModal = function () {
        var centre = (window.ERP && typeof ERP.getPrimaryCentre === "function")
            ? ERP.getPrimaryCentre()
            : null;

        var idInput = document.getElementById("editCentreId");
        var nameInput = document.getElementById("editCentreName");
        var locInput = document.getElementById("editCentreLocation");
        var headInput = document.getElementById("editCentreHead");
        var contactInput = document.getElementById("editCentreContact");
        var statusInput = document.getElementById("editCentreStatus");

        if (idInput) idInput.value = centre ? (centre.id || "") : "C001";
        if (nameInput) nameInput.value = centre ? (centre.name || "") : "";
        if (idInput) idInput.value = centre ? (centre.id || "C001") : "C001";
        if (nameInput) nameInput.value = centre ? (centre.name || "") : "";
        if (locInput) locInput.value = centre ? (centre.location || "") : "";
        if (headInput) headInput.value = centre ? (centre.head || "") : "";
        if (contactInput) contactInput.value = centre ? (centre.contact || "") : "";
        if (statusInput) statusInput.value = centre ? (centre.status || "Active") : "Active";

        var modal = document.getElementById("centreModal");
        if (modal) modal.classList.add("active");
    };

    window.closeCentreModal = function () {
        var modal = document.getElementById("centreModal");
        if (modal) modal.classList.remove("active");
    };

    window.saveCentreDetails = function (e) {
        if (e && e.preventDefault) e.preventDefault();
        var name = (document.getElementById("editCentreName").value || "").trim();
        var location = (document.getElementById("editCentreLocation").value || "").trim();
        var head = (document.getElementById("editCentreHead").value || "").trim();
        var contact = (document.getElementById("editCentreContact").value || "").trim();
        var status = document.getElementById("editCentreStatus").value;

        if (!name) {
            if (window.ERP && ERP.showToast) ERP.showToast("Centre name is required.", "warning");
            return;
        }

        if (window.ERP && typeof ERP.updatePrimaryCentre === "function") {
            ERP.updatePrimaryCentre({
                name: name,
                location: location,
                head: head,
                contact: contact,
                status: status
            });
        }

        if (window.ERP && ERP.showToast) {
            ERP.showToast("Centre details updated successfully!", "success");
        }

        closeCentreModal();
        updateCentreCard();
        updateDashboardStats();
    };

    window.addEventListener("click", function (e) {
        var modal = document.getElementById("centreModal");
        if (modal && e.target === modal) {
            closeCentreModal();
        }
    });

    window.addEventListener("keydown", function (e) {
        if (e.key === "Escape") {
            closeCentreModal();
        }
    });

    function initDigitalTwinControls() {
        if (window.Campus3DTwin && typeof window.Campus3DTwin.init === "function") {
            window.Campus3DTwin.init({
                container: "campus3dCanvasHost",
                tooltip: "campus3dTooltip"
            });
        }

        var presetBtns = document.querySelectorAll("[data-twin-preset]");
        presetBtns.forEach(function (btn) {
            btn.addEventListener("click", function () {
                presetBtns.forEach(function (b) { b.classList.remove("active"); });
                btn.classList.add("active");
                if (window.Campus3DTwin && typeof window.Campus3DTwin.setPreset === "function") {
                    window.Campus3DTwin.setPreset(btn.getAttribute("data-twin-preset"));
                }
            });
        });

        var orbitBtn = document.getElementById("twinAutoOrbitBtn");
        if (orbitBtn) {
            orbitBtn.addEventListener("click", function () {
                if (!window.Campus3DTwin || typeof window.Campus3DTwin.toggleAutoOrbit !== "function") return;
                var enabled = window.Campus3DTwin.toggleAutoOrbit();
                orbitBtn.classList.toggle("active", enabled);
                orbitBtn.setAttribute("aria-pressed", enabled ? "true" : "false");
            });
        }
    }

    document.addEventListener("DOMContentLoaded", function () {
        initNavigationControls();
        initGlobalSearch();
        updateLiveClock();
        setInterval(updateLiveClock, 1000);

        initDigitalTwinControls();
        updateDashboardStats();

        if (window.ERP && typeof window.ERP.syncFromDB === "function") {
            window.ERP.syncFromDB().then(function () {
                updateDashboardStats();
            }).catch(function (err) {
                console.warn("[Dashboard] Sync on load:", err.message);
            });
        }

        window.addEventListener("resize", redrawAllCharts);
        window.addEventListener("erp_data_updated", updateDashboardStats);
        window.addEventListener("storage", function (e) {
            if (!e.key || e.key === STUDENT_KEY || e.key === ATTENDANCE_KEY ||
                e.key === CENTRES_KEY || e.key === INFRA_KEY || e.key === NOTIF_KEY ||
                e.key === FEES_KEY || e.key === TEACHERS_KEY || e.key === CLASSES_KEY) {
                updateDashboardStats();
            }
        });
    });
})();
