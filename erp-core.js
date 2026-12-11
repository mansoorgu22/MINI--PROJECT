/* ==========================================================
   SMART SCHOOL ERP - SHARED CORE LOGIC & DATA LAYER
   File: erp-core.js
   Safe backward-compatible storage, date normalization,
   multi-module bus, theme manager, and notification dispatcher.
   ========================================================== */

(function (root) {
    "use strict";

    // Enforce direct Express server origin locally (redirects file:// or static dev servers to Express on port 5000)
    if (typeof window !== "undefined" && window.location && typeof window.ERP_API_BASE !== "string") {
        var locProto = window.location.protocol;
        var locHost = window.location.hostname;
        var locPort = window.location.port;
        if (locProto === "file:" || ((locHost === "127.0.0.1" || locHost === "localhost") && locPort !== "5000")) {
            var currentPageFile = (window.location.pathname || "").split("/").pop() || "login.html";
            if (!/\.html$/i.test(currentPageFile)) currentPageFile = "index.html";
            window.location.replace("http://localhost:5000/" + currentPageFile + (window.location.search || ""));
            return;
        }
    }

    var ERP = {};

    // ---------- STORAGE KEYS ----------
    ERP.KEYS = {
        STUDENTS: "registeredFaces",
        RECORDS: "faceAttendanceRecords",
        CENTRES: "erpCentres",
        INFRA: "erpInfrastructure",
        NOTIFICATIONS: "erpNotifications",
        FEES: "erpStudentFees",
        MARKS: "erpStudentMarks",
        TEACHERS: "erpTeachers",
        STAFF: "erpStaff",
        CLASSES: "erpClasses",
        TIMETABLE: "erpTimetable",
        SETTINGS: "erpSchoolSettings",
        THEME: "erpTheme"
    };

    ERP.SESSION_KEYS = {
        LOGGED_IN: "erpSessionActive",
        ROLE: "erpUserRole",
        USER_NAME: "erpUserName"
    };

    var _verifiedUser = null;
    var _verifiedAllowedPages = [];
    var _sessionCheckPromise = null;
    var _unauthorizedBannerShown = false;

    function clearLegacyClientTokens() {
        try {
            localStorage.removeItem("erpAuthToken");
            sessionStorage.removeItem("erpAuthToken");
            localStorage.removeItem("erpUserRole");
            localStorage.removeItem("erpUserName");
            localStorage.removeItem("rememberAdmin");
            sessionStorage.removeItem("adminLoggedIn");
            sessionStorage.removeItem("erpUserRole");
            sessionStorage.removeItem("erpUserName");
        } catch (e) {}
    }

    function clearDomainCaches(keysToClear) {
        try {
            var targets = Array.isArray(keysToClear) ? keysToClear : [
                ERP.KEYS.CENTRES, ERP.KEYS.INFRA, ERP.KEYS.STUDENTS, ERP.KEYS.RECORDS,
                ERP.KEYS.NOTIFICATIONS, ERP.KEYS.FEES, ERP.KEYS.MARKS,
                ERP.KEYS.TEACHERS, ERP.KEYS.STAFF, ERP.KEYS.CLASSES, ERP.KEYS.TIMETABLE
            ];
            for (var i = 0; i < targets.length; i++) {
                localStorage.removeItem(targets[i]);
            }
        } catch (e) {}
    }

    // ---------- MONGODB REST API INTEGRATION LAYER ----------
    ERP.API_BASE = (function () {
        if (typeof window !== "undefined") {
            if (typeof window.ERP_API_BASE === "string" && window.ERP_API_BASE.trim()) {
                return window.ERP_API_BASE.trim().replace(/\/+$/, "");
            }
            var metaApi = typeof document !== "undefined" ? document.querySelector('meta[name="erp-api-base"]') : null;
            if (metaApi && metaApi.getAttribute("content")) {
                return metaApi.getAttribute("content").trim().replace(/\/+$/, "");
            }
            if (window.location) {
                var proto = window.location.protocol;
                if (proto === "http:" || proto === "https:") {
                    return "/api";
                }
            }
        }
        return "http://localhost:5000/api";
    })();

    ERP.dbStatus = {
        connected: false,
        checking: false,
        lastChecked: null,
        info: null
    };

    ERP.api = {
        request: async function (endpoint, options) {
            options = options || {};
            var url = (endpoint.startsWith("http://") || endpoint.startsWith("https://"))
                ? endpoint
                : (ERP.API_BASE + (endpoint.startsWith("/") ? endpoint : "/" + endpoint));

            var headers = Object.assign({
                "Content-Type": "application/json",
                "Accept": "application/json"
            }, options.headers || {});

            try {
                var fetchOpts = Object.assign({ credentials: "include" }, options, { headers: headers });
                var res = await fetch(url, fetchOpts);
                var data = await res.json().catch(function () { return null; });
                if (!res.ok) {
                    var errorMsg = (data && data.message) ? data.message : ("HTTP Error " + res.status);
                    var errObj = new Error(errorMsg);
                    errObj.status = res.status;
                    errObj.data = data;

                    // Redirect to login if session expired/revoked on any protected endpoint
                    var cleanEp = String(endpoint || "").split("?")[0];
                    if (res.status === 401 && cleanEp.indexOf("/auth/") !== 0 && !ERP.isLoginPage()) {
                        _verifiedUser = null;
                        _verifiedAllowedPages = [];
                        clearLegacyClientTokens();
                        window.location.replace("login.html?reason=expired");
                    }
                    throw errObj;
                }
                return data;
            } catch (err) {
                console.warn("[ERP API] Request to " + endpoint + " failed:", err.message);
                throw err;
            }
        },
        get: function (endpoint) {
            return ERP.api.request(endpoint, { method: "GET" });
        },
        post: function (endpoint, body) {
            return ERP.api.request(endpoint, { method: "POST", body: JSON.stringify(body) });
        },
        put: function (endpoint, body) {
            return ERP.api.request(endpoint, { method: "PUT", body: JSON.stringify(body) });
        },
        patch: function (endpoint, body) {
            return ERP.api.request(endpoint, { method: "PATCH", body: JSON.stringify(body) });
        },
        delete: function (endpoint) {
            return ERP.api.request(endpoint, { method: "DELETE" });
        }
    };

    // ---------- MONGODB HEALTH & STATUS MONITOR ----------
    ERP.checkDBHealth = async function () {
        try {
            var res = await ERP.api.get("/health");
            if (res && res.database && res.database.connected) {
                ERP.dbStatus.connected = true;
                ERP.dbStatus.info = res.database;
                ERP.updateDBStatusUI("online", "MongoDB: Connected");
            } else {
                ERP.dbStatus.connected = false;
                ERP.updateDBStatusUI("offline", "MongoDB: Disconnected");
            }
            ERP.dbStatus.lastChecked = new Date();
            return ERP.dbStatus.connected;
        } catch (e) {
            ERP.dbStatus.connected = false;
            ERP.updateDBStatusUI("offline", "MongoDB: Offline");
            return false;
        }
    };

    ERP.updateDBStatusUI = function (status, text) {
        var isLiveMonitoring = window.location.pathname.toLowerCase().indexOf("live-monitoring") !== -1;
        var badges = document.querySelectorAll(".db-status-badge");
        badges.forEach(function (badge) {
            if (!isLiveMonitoring) {
                badge.remove();
                return;
            }
            badge.className = "db-status-badge " + status;
            var iconClass = status === "online" ? "fa-database" : (status === "syncing" ? "fa-rotate fa-spin" : "fa-triangle-exclamation");
            badge.innerHTML = '<i class="fa-solid ' + iconClass + '"></i> <span>' + (text || "MongoDB") + '</span>';
            badge.setAttribute("title", "Primary Database: " + (status === "online" ? "MongoDB (Active)" : "MongoDB Server Connecting"));
        });
    };

    // ---------- COMPLETE MONGODB DATA SYNCHRONIZATION ----------
    ERP.syncFromDB = async function () {
        if (ERP.isLoginPage()) return;
        if (!_verifiedUser || !_verifiedUser.role) {
            var sessionOk = await ERP.verifySession().catch(function () { return null; });
            if (!sessionOk) return;
        }

        try {
            ERP.updateDBStatusUI("syncing", "MongoDB: Syncing...");

            var canAttendance = ERP.hasPermission("manage_attendance") || ERP.hasPermission("view_dashboard") || ERP.hasPermission("view_monitoring") || ERP.hasPermission("*");
            var canInfra = ERP.hasPermission("manage_infrastructure") || ERP.hasPermission("view_infrastructure") || ERP.hasPermission("view_dashboard") || ERP.hasPermission("*");
            var canFees = ERP.hasPermission("view_fees") || ERP.hasPermission("manage_fees") || ERP.hasPermission("collect_fees") || ERP.hasPermission("*");

            if (!canAttendance) localStorage.removeItem(ERP.KEYS.RECORDS);
            if (!canInfra) localStorage.removeItem(ERP.KEYS.INFRA);
            if (!canFees) localStorage.removeItem(ERP.KEYS.FEES);

            var skipped = Promise.resolve(null);
            var results = await Promise.allSettled([
                ERP.api.get("/students"),
                canAttendance ? ERP.api.get("/attendance") : skipped,
                canInfra ? ERP.api.get("/infrastructure") : skipped,
                canFees ? ERP.api.get("/fees") : skipped,
                ERP.api.get("/notifications"),
                ERP.api.get("/academics/classes"),
                ERP.api.get("/academics/teachers"),
                ERP.api.get("/settings"),
                ERP.api.get("/centres")
            ]);

            var syncedAny = false;

            if (results[0].status === "fulfilled" && results[0].value && Array.isArray(results[0].value.data)) {
                localStorage.setItem(ERP.KEYS.STUDENTS, JSON.stringify(results[0].value.data));
                syncedAny = true;
            }
            if (results[1].status === "fulfilled" && results[1].value && Array.isArray(results[1].value.data)) {
                localStorage.setItem(ERP.KEYS.RECORDS, JSON.stringify(results[1].value.data));
                syncedAny = true;
            }
            if (results[2].status === "fulfilled" && results[2].value && Array.isArray(results[2].value.data)) {
                localStorage.setItem(ERP.KEYS.INFRA, JSON.stringify(results[2].value.data));
                syncedAny = true;
            }
            if (results[3].status === "fulfilled" && results[3].value && Array.isArray(results[3].value.data)) {
                localStorage.setItem(ERP.KEYS.FEES, JSON.stringify(results[3].value.data));
                syncedAny = true;
            }
            if (results[4].status === "fulfilled" && results[4].value && Array.isArray(results[4].value.data)) {
                localStorage.setItem(ERP.KEYS.NOTIFICATIONS, JSON.stringify(results[4].value.data));
                syncedAny = true;
            }
            if (results[5].status === "fulfilled" && results[5].value && Array.isArray(results[5].value.data)) {
                localStorage.setItem(ERP.KEYS.CLASSES, JSON.stringify(results[5].value.data));
                syncedAny = true;
            }
            if (results[6].status === "fulfilled" && results[6].value && Array.isArray(results[6].value.data)) {
                localStorage.setItem(ERP.KEYS.TEACHERS, JSON.stringify(results[6].value.data));
                syncedAny = true;
            }
            if (results[7].status === "fulfilled" && results[7].value && results[7].value.data) {
                var sData = results[7].value.data;
                var currentSettings = ERP.readStorage(ERP.KEYS.SETTINGS, {});
                var mergedSettings = Object.assign({}, currentSettings, {
                    schoolName: sData.centreName || currentSettings.schoolName,
                    schoolCode: sData.centreCode || currentSettings.schoolCode,
                    address: sData.address || currentSettings.address,
                    phone: sData.phone || currentSettings.phone,
                    email: sData.email || currentSettings.email
                });
                localStorage.setItem(ERP.KEYS.SETTINGS, JSON.stringify(mergedSettings));
                syncedAny = true;
            }
            if (results[8].status === "fulfilled" && results[8].value && Array.isArray(results[8].value.data)) {
                localStorage.setItem(ERP.KEYS.CENTRES, JSON.stringify(results[8].value.data));
                syncedAny = true;
            }

            if (syncedAny) {
                ERP.dbStatus.connected = true;
                ERP.updateDBStatusUI("online", "MongoDB: Connected");
                ERP.updateNotifBadge();
                window.dispatchEvent(new Event("erp_data_updated"));
            }
        } catch (err) {
            console.warn("[ERP Sync] Sync error:", err);
            ERP.updateDBStatusUI("offline", "MongoDB: Offline");
        }
    };

    // ---------- STORAGE ACCESS ----------
    ERP.readStorage = function (key, defaultValue) {
        try {
            var raw = localStorage.getItem(key);
            if (!raw) return defaultValue !== undefined ? defaultValue : [];
            var parsed = JSON.parse(raw);
            if (Array.isArray(parsed)) return parsed;
            if (parsed && typeof parsed === "object") return Object.values(parsed);
            return parsed;
        } catch (e) {
            console.error("ERP storage read error for key '" + key + "':", e);
            return defaultValue !== undefined ? defaultValue : [];
        }
    };

    ERP.writeStorage = function (key, data) {
        try {
            localStorage.setItem(key, JSON.stringify(data));
            // Trigger storage sync event for current window
            window.dispatchEvent(new Event("erp_data_updated"));

            // Asynchronously sync with MongoDB
            ERP.syncWriteToDB(key, data);
            return true;
        } catch (e) {
            console.error("ERP storage write error for key '" + key + "':", e);
            return false;
        }
    };

    ERP.syncWriteToDB = async function (key, data) {
        try {
            if (key === ERP.KEYS.STUDENTS && Array.isArray(data)) {
                for (var i = 0; i < data.length; i++) {
                    var s = data[i];
                    if (s && s.id) {
                        // Only update existing students. NEVER automatically call POST /students from background sync.
                        await ERP.api.put("/students/" + encodeURIComponent(s.id), s).catch(function () {});
                    }
                }
            } else if (key === ERP.KEYS.RECORDS && Array.isArray(data)) {
                await ERP.api.post("/attendance/bulk", { records: data }).catch(function (e) {
                    console.warn("[ERP Sync] Attendance bulk save error:", e.message);
                });
            } else if (key === ERP.KEYS.INFRA && Array.isArray(data)) {
                for (var j = 0; j < data.length; j++) {
                    var item = data[j];
                    if (item && item.id) {
                        await ERP.api.put("/infrastructure/" + encodeURIComponent(item.id), item).catch(function () {
                            return ERP.api.post("/infrastructure", item).catch(function () {});
                        });
                    }
                }
            } else if (key === ERP.KEYS.FEES && Array.isArray(data)) {
                for (var k = 0; k < data.length; k++) {
                    var fee = data[k];
                    if (fee && fee.studentId) {
                        await ERP.api.post("/fees", fee).catch(function () {});
                    }
                }
            } else if (key === ERP.KEYS.SETTINGS && data) {
                await ERP.api.put("/settings", {
                    centreName: data.schoolName,
                    centreCode: data.schoolCode,
                    address: data.address,
                    phone: data.phone,
                    email: data.email
                }).catch(function () {});
            } else if (key === ERP.KEYS.TEACHERS && Array.isArray(data)) {
                for (var t = 0; t < data.length; t++) {
                    var teacher = data[t];
                    if (teacher && teacher.id) {
                        // Only update existing faculty in MongoDB. Never call POST from background sync!
                        await ERP.api.put("/academics/teachers/" + encodeURIComponent(teacher.id), teacher).catch(function () {});
                    }
                }
            } else if (key === ERP.KEYS.CLASSES && Array.isArray(data)) {
                for (var c2 = 0; c2 < data.length; c2++) {
                    var cls = data[c2];
                    if (cls && cls.id) {
                        // Only update existing classes in MongoDB. Never call POST from background sync!
                        await ERP.api.put("/academics/classes/" + encodeURIComponent(cls.id), cls).catch(function () {});
                    }
                }
            } else if (key === ERP.KEYS.CENTRES && Array.isArray(data)) {
                for (var ci = 0; ci < data.length; ci++) {
                    var cItem = data[ci];
                    if (cItem && cItem.id) {
                        await ERP.api.put("/centres/" + encodeURIComponent(cItem.id), cItem).catch(function () {});
                    }
                }
            }
        } catch (err) {
            console.warn("[ERP SyncWrite] Error syncing " + key + " to MongoDB:", err.message);
        }
    };

    // ---------- BULLETPROOF DATE NORMALIZATION ----------
    ERP.pad = function (n) {
        return String(n).padStart(2, "0");
    };

    ERP.todayKey = function () {
        var d = new Date();
        return d.getFullYear() + "-" + ERP.pad(d.getMonth() + 1) + "-" + ERP.pad(d.getDate());
    };

    ERP.formatTime = function (d) {
        if (!d) d = new Date();
        if (typeof d === "string") d = new Date(d);
        if (isNaN(d.getTime())) return "";
        return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
    };

    // Converts ANY date string (YYYY-MM-DD, DD/MM/YYYY, MM/DD/YYYY, DD.MM.YYYY, ISO) into canonical "YYYY-MM-DD"
    ERP.normalizeDate = function (value) {
        if (!value) return "";
        if (value instanceof Date) {
            return isNaN(value.getTime())
                ? ""
                : value.getFullYear() + "-" + ERP.pad(value.getMonth() + 1) + "-" + ERP.pad(value.getDate());
        }

        var str = String(value).trim();
        if (!str) return "";

        // Already ISO YYYY-MM-DD
        if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return str;

        // ISO timestamp like 2026-11-08T...
        if (/^\d{4}-\d{2}-\d{2}T/.test(str)) return str.slice(0, 10);

        // Dates separated by slash, dash or dot
        var parts = str.split(/[\/\-\.]/);
        if (parts.length === 3) {
            var p0 = parseInt(parts[0], 10);
            var p1 = parseInt(parts[1], 10);
            var p2 = parseInt(parts[2], 10);

            // Year is 3rd part (e.g. DD/MM/YYYY or MM/DD/YYYY)
            if (p2 >= 1000) {
                // If 1st part is > 12, it is strictly Day-Month-Year
                if (p0 > 12) {
                    return p2 + "-" + ERP.pad(p1) + "-" + ERP.pad(p0);
                }
                // Check if browser recognizes it or default to Day/Month/Year
                var parsedDate = new Date(str);
                if (!isNaN(parsedDate.getTime()) && parsedDate.getFullYear() === p2) {
                    return parsedDate.getFullYear() + "-" + ERP.pad(parsedDate.getMonth() + 1) + "-" + ERP.pad(parsedDate.getDate());
                }
                return p2 + "-" + ERP.pad(p1) + "-" + ERP.pad(p0);
            }

            // Year is 1st part (e.g. YYYY/MM/DD)
            if (p0 >= 1000) {
                return p0 + "-" + ERP.pad(p1) + "-" + ERP.pad(p2);
            }
        }

        var fallback = new Date(str);
        if (!isNaN(fallback.getTime())) {
            return fallback.getFullYear() + "-" + ERP.pad(fallback.getMonth() + 1) + "-" + ERP.pad(fallback.getDate());
        }

        return str;
    };

    // ---------- SEED DATA (INITIAL SETUP IF EMPTY) ----------
    ERP.seedDefaults = function () {
        // 1. Training Centres: Authoritative source is MongoDB via ERP.syncFromDB().
        // Never auto-seed dummy centres.
        var centres = ERP.readStorage(ERP.KEYS.CENTRES, null);
        if (centres === null) {
            localStorage.setItem(ERP.KEYS.CENTRES, JSON.stringify([]));
        }

        // 2. Infrastructure Data: Authoritative source is MongoDB via ERP.syncFromDB().
        // Never auto-seed dummy infrastructure assets.
        var infra = ERP.readStorage(ERP.KEYS.INFRA, null);
        if (infra === null) {
            localStorage.setItem(ERP.KEYS.INFRA, JSON.stringify([]));
        }

        // 3. Students: Authoritative source is MongoDB via ERP.syncFromDB().
        // Never auto-seed dummy students into localStorage or database.
        var students = ERP.readStorage(ERP.KEYS.STUDENTS, null);
        if (students === null) {
            localStorage.setItem(ERP.KEYS.STUDENTS, JSON.stringify([]));
        }

        // 4. Teachers & Classes: Authoritative source is MongoDB via ERP.syncFromDB().
        // Never auto-seed dummy faculty or classes into localStorage or database.
        var teachers = ERP.readStorage(ERP.KEYS.TEACHERS, null);
        if (teachers === null) {
            localStorage.setItem(ERP.KEYS.TEACHERS, JSON.stringify([]));
        }

        var classes = ERP.readStorage(ERP.KEYS.CLASSES, null);
        if (classes === null) {
            localStorage.setItem(ERP.KEYS.CLASSES, JSON.stringify([]));
        }

        // 5. Attendance Records: Authoritative source is MongoDB via ERP.syncFromDB().
        // Never auto-seed dummy attendance records.
        var records = ERP.readStorage(ERP.KEYS.RECORDS, null);
        if (records === null) {
            localStorage.setItem(ERP.KEYS.RECORDS, JSON.stringify([]));
        }

        // 6. Fee Accounts: Authoritative source is MongoDB via ERP.syncFromDB().
        // Never auto-seed dummy fees.
        var fees = ERP.readStorage(ERP.KEYS.FEES, null);
        if (fees === null) {
            localStorage.setItem(ERP.KEYS.FEES, JSON.stringify([]));
        }

        // 7. Notifications: Authoritative source is MongoDB via ERP.syncFromDB().
        // Never auto-seed dummy notifications.
        var notifs = ERP.readStorage(ERP.KEYS.NOTIFICATIONS, null);
        if (notifs === null) {
            localStorage.setItem(ERP.KEYS.NOTIFICATIONS, JSON.stringify([]));
        }
    };

    // ---------- NOTIFICATION MANAGER ----------
    ERP.addNotification = function (data) {
        var notifs = ERP.readStorage(ERP.KEYS.NOTIFICATIONS, []);
        var newNotif = {
            id: "NOTIF-" + Date.now() + "-" + Math.floor(Math.random() * 1000),
            title: data.title || "Notification",
            message: data.message || "",
            category: data.category || "system", // attendance | infrastructure | system
            severity: data.severity || "info",   // info | success | warning | danger
            timestamp: new Date().toISOString(),
            read: false
        };
        notifs.unshift(newNotif); // latest on top
        ERP.writeStorage(ERP.KEYS.NOTIFICATIONS, notifs);
        ERP.updateNotifBadge();
        return newNotif;
    };

    ERP.updateNotifBadge = function () {
        var notifs = ERP.readStorage(ERP.KEYS.NOTIFICATIONS, []);
        var unreadCount = notifs.filter(function (n) { return !n.read; }).length;

        var badges = document.querySelectorAll(".notif-badge");
        badges.forEach(function (b) {
            b.textContent = unreadCount;
            b.style.display = unreadCount > 0 ? "flex" : "none";
        });
    };

    // ---------- STUDENT & CENTRE HELPERS ----------
    function normalizeText(val) {
        if (val === null || val === undefined) return "";
        return String(val).trim().replace(/\s+/g, " ").toLowerCase();
    }

    ERP.getStudentsSafe = function () {
        var list = ERP.readStorage(ERP.KEYS.STUDENTS, []);
        if (!Array.isArray(list)) return [];
        return list.filter(function (item) {
            return item && typeof item === "object" && String(item.id || "").trim() !== "";
        });
    };

    ERP.findStudentById = function (studentId) {
        var target = normalizeText(studentId);
        if (!target) return null;
        var students = ERP.getStudentsSafe();
        var direct = students.find(function (s) {
            return normalizeText(s.id) === target;
        });
        if (direct) return direct;

        // If target begins with "att-", strip the attendance prefix and match candidate
        if (target.indexOf("att-") === 0) {
            var stripped = target.replace(/^att-\d{4}-\d{2}-\d{2}-/, "");
            var matchStripped = students.find(function (s) {
                return normalizeText(s.id) === stripped;
            });
            if (matchStripped) return matchStripped;

            // Secondary check: look for any registered student id ending or containing target
            for (var i = 0; i < students.length; i++) {
                var sKey = normalizeText(students[i].id);
                if (target.endsWith("-" + sKey) || target.indexOf(sKey) !== -1) {
                    return students[i];
                }
            }
        }
        return null;
    };

    ERP.hasValidFaceDescriptor = function (student) {
        if (!student || typeof student !== "object") return false;
        if (!Array.isArray(student.descriptor) || student.descriptor.length !== 128) return false;
        for (var i = 0; i < 128; i++) {
            if (typeof student.descriptor[i] !== "number" || !isFinite(student.descriptor[i])) {
                return false;
            }
        }
        return true;
    };

    ERP.hasRegisteredFace = function (student) {
        if (!student || typeof student !== "object") return false;
        return student.faceRegistered === true || ERP.hasValidFaceDescriptor(student);
    };

    ERP.verifyStudentForFaceRegistration = function (details) {
        details = details || {};
        var enteredId = normalizeText(details.id);
        var enteredName = normalizeText(details.name);
        var enteredClass = normalizeText(details.studentClass || details.department);
        var enteredSection = normalizeText(details.section || details.semester);
        var enteredRoll = normalizeText(details.rollNumber);
        var enteredCentre = normalizeText(details.centreId);
        var enteredCourse = normalizeText(details.course || details.programme);

        if (!enteredId && !enteredName) {
            return {
                valid: false,
                code: "MISSING_STUDENT",
                message: "Please select an enrolled student."
            };
        }

        // Always read latest Local Storage data before validating
        var student = enteredId ? ERP.findStudentById(enteredId) : null;
        if (!student && enteredName) {
            var allStudents = ERP.getStudentsSafe();
            student = allStudents.find(function (s) {
                return normalizeText(s.name) === enteredName;
            }) || null;
            if (student) enteredId = normalizeText(student.id);
        }

        if (!student) {
            return {
                valid: false,
                code: "NOT_FOUND",
                message: "Student Record Not Found. Please enrol student first in Student Management."
            };
        }

        // Prevent duplicate face registration for same Student
        if (ERP.hasRegisteredFace(student)) {
            return {
                valid: false,
                code: "ALREADY_REGISTERED",
                message: "Face Already Registered for " + student.name + ". Duplicate face registration is not allowed.",
                student: student
            };
        }

        // Verify Full Name (if provided)
        var savedName = normalizeText(student.name);
        if (enteredName && enteredName !== savedName) {
            return {
                valid: false,
                code: "MISMATCH",
                message: "Student Name does not match enrolled record (" + student.name + ").",
                student: student
            };
        }

        // Verify Department / Branch (if provided)
        var savedDept = normalizeText(student.studentClass || student.department);
        if (enteredClass && savedDept && enteredClass !== savedDept) {
            return {
                valid: false,
                code: "MISMATCH",
                message: "Department does not match enrolled record (" + (student.studentClass || student.department) + ").",
                student: student
            };
        }

        // Verify Year / Semester (if provided)
        var savedSection = normalizeText(student.section || student.semester);
        if (enteredSection && savedSection && enteredSection !== savedSection) {
            return {
                valid: false,
                code: "MISMATCH",
                message: "Year / Semester does not match enrolled record (" + (student.section || student.semester) + ").",
                student: student
            };
        }

        // Verify Roll Number (if provided)
        var savedRoll = normalizeText(student.rollNumber);
        if (enteredRoll && savedRoll && enteredRoll !== savedRoll) {
            return {
                valid: false,
                code: "MISMATCH",
                message: "Register / Roll Number does not match enrolled record (" + student.rollNumber + ").",
                student: student
            };
        }

        // Verify Centre ID (if provided)
        var savedCentre = normalizeText(student.centreId);
        if (enteredCentre && savedCentre && enteredCentre !== savedCentre) {
            return {
                valid: false,
                code: "MISMATCH",
                message: "Lab Centre does not match enrolled record (" + (student.centreName || student.centreId) + ").",
                student: student
            };
        }

        var progLabel = student.course || student.programme || student.studentClass || "College Student";
        return {
            valid: true,
            code: "VERIFIED",
            message: "Student Verified Successfully: " + student.name + " (" + progLabel + "). Ready for Face Registration.",
            student: student
        };
    };

    ERP.saveFaceDescriptorForStudent = function (details, descriptorArray, consentGiven) {
        if (!descriptorArray || descriptorArray.length !== 128) {
            return {
                success: false,
                message: "Invalid face descriptor captured. Please try again."
            };
        }

        // Re-validate against latest Local Storage right before writing
        var check = ERP.verifyStudentForFaceRegistration(details);
        if (!check.valid) {
            return {
                success: false,
                code: check.code,
                message: check.message
            };
        }

        var students = ERP.getStudentsSafe();
        var targetId = normalizeText(details.id);
        var idx = students.findIndex(function (s) {
            return normalizeText(s.id) === targetId;
        });

        if (idx === -1) {
            return {
                success: false,
                code: "NOT_FOUND",
                message: "Student Record Not Found. Please Add Student First."
            };
        }

        // Lightweight template integrity checksum for client-side verification metadata
        var arr = Array.from(descriptorArray).map(function (v) { return Number(v); });
        if (arr.some(function (v) { return !isFinite(v); })) {
            return {
                success: false,
                message: "Captured face descriptor contains invalid numeric values. Please try again."
            };
        }
        var sum = arr.reduce(function (acc, val, i) {
            return acc + (val || 0) * ((i % 7) + 1);
        }, 0);

        students[idx].descriptor = arr;
        students[idx].faceRegistered = true;
        students[idx].faceConsent = consentGiven !== false;
        students[idx].faceTemplateHash = "FT-" + Math.abs(Math.round(sum * 100000)).toString(16).toUpperCase();
        students[idx].faceRegisteredAt = new Date().toISOString();

        try {
            localStorage.setItem(ERP.KEYS.STUDENTS, JSON.stringify(students));
            window.dispatchEvent(new Event("erp_data_updated"));
        } catch (storageErr) {
            return {
                success: false,
                message: "Failed to save face registration to Local Storage."
            };
        }

        // Direct PUT to persist face descriptor to MongoDB immediately (never creates new student)
        var syncPromise = Promise.resolve(null);
        if (ERP.api) {
            syncPromise = ERP.api.put("/students/" + encodeURIComponent(students[idx].id), {
                descriptor: arr,
                faceRegistered: true,
                faceConsent: consentGiven !== false,
                faceTemplateHash: students[idx].faceTemplateHash,
                faceRegisteredAt: students[idx].faceRegisteredAt
            });
        }

        return {
            success: true,
            message: "Face registered successfully for " + students[idx].name + "!",
            student: students[idx],
            syncPromise: syncPromise
        };
    };

    // ---------- CENTRALIZED STUDENT CRUD & INTEGRITY ----------
    ERP.generateNextStudentId = function () {
        var students = ERP.getStudentsSafe();
        var maxNum = 100;
        students.forEach(function (s) {
            var m = String(s.id || "").match(/STU[-_]?(\d+)/i);
            if (m) {
                var n = parseInt(m[1], 10);
                if (!isNaN(n) && n > maxNum) maxNum = n;
            }
        });
        var candidate = "STU" + (maxNum + 1);
        while (ERP.findStudentById(candidate)) {
            maxNum++;
            candidate = "STU" + (maxNum + 1);
        }
        return candidate;
    };

    ERP.isStudentEligibleForAttendance = function (studentId) {
        var student = ERP.findStudentById(studentId);
        if (!student) return { eligible: false, reason: "Student Record Not Found. Please Add Student First." };
        var st = normalizeText(student.status || "Active");
        if (st === "inactive" || st === "suspended" || st === "graduated") {
            return { eligible: false, reason: "Student status is '" + student.status + "' and is not eligible for active attendance." };
        }
        return { eligible: true, student: student };
    };

    ERP.getAttendanceRecordStudentId = function (rec) {
        if (!rec || typeof rec !== "object") return "";
        if (rec.studentId) {
            var s1 = ERP.findStudentById(rec.studentId);
            if (s1) return s1.id;
        }
        if (rec.id) {
            var s2 = ERP.findStudentById(rec.id);
            if (s2) return s2.id;
        }
        return String(rec.studentId || rec.id || "").trim();
    };

    /**
     * Centralized query for verified attendance records.
     * Enforces strict validation:
     * - Only includes records for students currently registered in Student Management (registeredFaces).
     * - Extracts verified student details directly from the registration database.
     * - Discards any unregistered, unknown, fake, or corrupted records.
     * - Guarantees accurate fields without inventing or automatically filling fake details.
     */
    ERP.getVerifiedAttendanceRecords = function (options) {
        var registeredStudents = ERP.getStudentsSafe();
        var studentMap = {};
        registeredStudents.forEach(function (s) {
            if (s && s.id) {
                studentMap[normalizeText(s.id)] = s;
            }
        });

        var rawRecords = ERP.readStorage(ERP.KEYS.RECORDS, []);
        if (!Array.isArray(rawRecords)) return [];

        var opts = options || {};
        var filterDate = opts.date ? ERP.normalizeDate(opts.date) : null;
        var filterCentre = opts.centreId ? normalizeText(opts.centreId) : null;
        var filterStatus = opts.status ? normalizeText(opts.status) : null;

        var verified = [];

        rawRecords.forEach(function (rec) {
            if (!rec || typeof rec !== "object") return;

            // Resolve student ID
            var sId = ERP.getAttendanceRecordStudentId(rec);
            var student = sId ? studentMap[normalizeText(sId)] : null;

            // Name fallback only if unique and registered
            if (!student && rec.name) {
                var normName = normalizeText(rec.name);
                if (normName !== "student" && normName !== "unknown" && normName !== "unregistered") {
                    var matches = registeredStudents.filter(function (s) {
                        return normalizeText(s.name) === normName;
                    });
                    if (matches.length === 1) {
                        student = matches[0];
                    }
                }
            }

            // Strictly exclude unregistered students
            if (!student) return;

            // Attendance status verification: must not be unknown or unregistered
            var recStatus = String(rec.status || "Present").trim();
            var normStatus = normalizeText(recStatus);
            if (normStatus === "unknown" || normStatus === "unregistered") return;
            if (filterStatus && normStatus !== filterStatus) return;

            var recCanonicalDate = ERP.normalizeDate(rec.date || rec.canonicalDate || rec.time);
            if (filterDate && recCanonicalDate !== filterDate) return;

            var recCentreId = rec.centreId || student.centreId || "C001";
            if (filterCentre && normalizeText(recCentreId) !== filterCentre) return;

            var dept = student.studentClass || student.department || "";
            var prog = student.course || student.programme || "";
            var sem = student.section || student.semester || "";
            var roll = student.rollNumber || "";

            verified.push({
                id: rec.id || ("ATT-" + recCanonicalDate + "-" + student.id),
                studentId: student.id,
                name: student.name,
                department: dept,
                course: prog,
                section: sem,
                rollNumber: roll,
                centreId: student.centreId || rec.centreId || "C001",
                centreName: student.centreName || rec.centreName || "Centre 01 – Downtown AI Tech Lab",
                date: rec.date || recCanonicalDate,
                canonicalDate: recCanonicalDate,
                time: rec.time || "09:00 AM",
                status: recStatus,
                source: rec.source || "AI Face Recognition",
                session: rec.session || "Regular Session",
                student: student,
                rawRecord: rec
            });
        });

        return verified;
    };

    // ---------- TRAINING CENTRE & INSTITUTION SETTINGS (BACKWARD-COMPATIBLE) ----------
    ERP.getSchoolSettings = function () {
        var defaults = {
            schoolName: "AI-Based Real-Time Monitoring of Training Centres",
            schoolTagline: "of Training Centres",
            schoolAddress: "Central Innovation & Skill Development Campus, Sector 1",
            schoolPhone: "+91 (11) 2345-6789",
            schoolEmail: "director@trainingcentre-monitor.gov.in",
            academicYear: "2026-2027",
            currencySymbol: "\u20B9",
            receiptPrefix: "TRN-REC",
            defaultDueDays: 30
        };
        try {
            var raw = localStorage.getItem(ERP.KEYS.SETTINGS);
            if (!raw) return defaults;
            var parsed = JSON.parse(raw);
            if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
                if (parsed.schoolName === "National AI Training & Skill Hub" || parsed.schoolName === "AI Centre Monitor") {
                    parsed.schoolName = "AI-Based Real-Time Monitoring of Training Centres";
                    localStorage.setItem(ERP.KEYS.SETTINGS, JSON.stringify(parsed));
                }
                return Object.assign({}, defaults, parsed);
            }
            return defaults;
        } catch (e) {
            return defaults;
        }
    };

    ERP.getCentreSettings = ERP.getSchoolSettings;

    ERP.saveSchoolSettings = function (settingsObj) {
        try {
            var merged = Object.assign({}, ERP.getSchoolSettings(), settingsObj || {});
            localStorage.setItem(ERP.KEYS.SETTINGS, JSON.stringify(merged));
            window.dispatchEvent(new Event("erp_data_updated"));
            return true;
        } catch (e) {
            console.error("Error saving centre settings:", e);
            return false;
        }
    };

    ERP.saveCentreSettings = ERP.saveSchoolSettings;

    // ---------- PRIMARY SINGLE CENTRE MANAGEMENT ----------
    ERP.getPrimaryCentre = function () {
        var centres = ERP.readStorage(ERP.KEYS.CENTRES, []);
        if (Array.isArray(centres) && centres.length > 0 && centres[0] && centres[0].name) {
            return centres[0];
        }
        var settings = ERP.readStorage(ERP.KEYS.SETTINGS, {});
        return {
            id: settings.schoolCode || "C001",
            name: settings.schoolName || "Centre 01 - Downtown AI Tech Lab",
            location: settings.address || "Downtown Campus, Block A",
            head: settings.principal || "Dr. Robert Smith",
            contact: settings.phone || "+1 555-0101",
            status: "Active"
        };
    };

    ERP.updatePrimaryCentre = function (updatedData) {
        var current = ERP.getPrimaryCentre() || { id: "C001", status: "Active" };
        var merged = Object.assign({}, current, updatedData || {});
        merged.id = current.id || "C001"; // Keep canonical ID
        ERP.writeStorage(ERP.KEYS.CENTRES, [merged]);

        // Sync with infrastructure records
        var infra = ERP.readStorage(ERP.KEYS.INFRA, []);
        var changed = false;
        infra.forEach(function (item) {
            item.centreId = merged.id;
            item.centreName = merged.name;
            changed = true;
        });
        if (changed) {
            ERP.writeStorage(ERP.KEYS.INFRA, infra);
        }

        // Sync with students
        var students = ERP.readStorage(ERP.KEYS.STUDENTS, []);
        var stChanged = false;
        students.forEach(function (s) {
            if (s.centreId !== merged.id || s.centreName !== merged.name) {
                s.centreId = merged.id;
                s.centreName = merged.name;
                stChanged = true;
            }
        });
        if (stChanged) {
            ERP.writeStorage(ERP.KEYS.STUDENTS, students);
        }

        // Sync with attendance records
        var records = ERP.readStorage(ERP.KEYS.RECORDS, []);
        var recChanged = false;
        records.forEach(function (r) {
            r.centreId = merged.id;
            r.centreName = merged.name;
            recChanged = true;
        });
        if (recChanged) {
            ERP.writeStorage(ERP.KEYS.RECORDS, records);
        }

        window.dispatchEvent(new Event("erp_data_updated"));
        return merged;
    };

    var ROLE_DEFAULT_ROUTES = {
        "Super Admin": "index.html",
        "Admin": "index.html",
        "Principal": "index.html",
        "Accountant": "fees.html",
        "Faculty": "academics.html",
        "Trainer": "attendance.html",
        "Teacher": "academics.html",
        "Auditor": "reports.html"
    };

    var ROLE_PERMISSIONS = {
        "Super Admin": ["*"],
        "Admin": ["*"],
        "Principal": [
            "view_all",
            "view_dashboard",
            "manage_students",
            "view_students",
            "manage_attendance",
            "manage_academics",
            "manage_marks",
            "manage_infrastructure",
            "manage_monitoring",
            "view_fees",
            "view_reports"
        ],
        "Accountant": [
            "view_students",
            "manage_fees",
            "collect_fees",
            "view_fees",
            "view_reports"
        ],
        "Faculty": [
            "view_students",
            "manage_attendance",
            "manage_academics",
            "manage_marks",
            "view_reports"
        ],
        "Trainer": [
            "view_students",
            "manage_attendance",
            "manage_academics",
            "manage_marks",
            "view_reports"
        ],
        "Teacher": [
            "view_students",
            "manage_attendance",
            "manage_academics",
            "manage_marks",
            "view_reports"
        ],
        "Auditor": [
            "view_dashboard",
            "view_students",
            "view_fees",
            "view_reports",
            "view_infrastructure",
            "view_monitoring"
        ]
    };

    var PAGE_ACCESS = {
        "index.html": ["Super Admin", "Admin", "Principal", "Auditor"],
        "student.html": ["Super Admin", "Admin", "Principal", "Accountant", "Faculty", "Trainer", "Teacher"],
        "student-profile.html": ["Super Admin", "Admin", "Principal", "Accountant", "Faculty", "Trainer", "Teacher"],
        "fees.html": ["Super Admin", "Admin", "Principal", "Accountant"],
        "academics.html": ["Super Admin", "Admin", "Principal", "Faculty", "Trainer", "Teacher"],
        "attendance.html": ["Super Admin", "Admin", "Principal", "Faculty", "Trainer", "Teacher"],
        "attendance-manage.html": ["Super Admin", "Admin", "Principal", "Faculty", "Trainer", "Teacher"],
        "infrastructure.html": ["Super Admin", "Admin", "Principal", "Auditor"],
        "live-monitoring.html": ["Super Admin", "Admin", "Principal", "Auditor"],
        "reports.html": ["Super Admin", "Admin", "Principal", "Accountant", "Faculty", "Trainer", "Teacher", "Auditor"],
        "notifications.html": ["Super Admin", "Admin", "Principal", "Accountant", "Faculty", "Trainer", "Teacher", "Auditor"],
        "settings.html": ["Super Admin", "Admin"]
    };

    ERP.ROLE_DEFAULT_ROUTES = ROLE_DEFAULT_ROUTES;
    ERP.ROLE_PERMISSIONS = ROLE_PERMISSIONS;
    ERP.PAGE_ACCESS = PAGE_ACCESS;

    ERP.isLoginPage = function () {
        var path = (typeof window !== "undefined" && window.location && window.location.pathname) ? window.location.pathname.toLowerCase() : "";
        path = path.replace(/\/+$/, "");
        return path.endsWith("/login.html") || path === "login.html" || path.endsWith("/login") || path === "login";
    };

    ERP.getCurrentPageName = function () {
        var path = (typeof window !== "undefined" && window.location && window.location.pathname) ? window.location.pathname : "";
        var clean = path.split("/").pop().split("?")[0].toLowerCase();
        if (!clean) return "index.html";
        if (clean.indexOf(".") === -1) clean += ".html";
        return clean;
    };

    ERP.getDefaultRoute = function (role) {
        var r = role || (_verifiedUser && _verifiedUser.role);
        return ROLE_DEFAULT_ROUTES[r] || "index.html";
    };

    ERP.canAccessPage = function (pageName, role) {
        var r = role || (_verifiedUser && _verifiedUser.role);
        if (!r || !pageName) return false;
        var clean = String(pageName).split("/").pop().split("?")[0].toLowerCase();
        if (clean && clean.indexOf(".") === -1) clean += ".html";
        if (clean === "login.html") return true;
        var allowed = PAGE_ACCESS[clean];
        if (!allowed) return false;
        return allowed.indexOf(r) !== -1;
    };

    ERP.setVerifiedUser = function (payload) {
        if (!payload || !payload.user) return;
        clearLegacyClientTokens();
        var u = payload.user;
        _verifiedUser = {
            id: u.id || "",
            userId: u.userId || "",
            username: u.username || "",
            name: u.name || u.username || "User",
            email: u.email || "",
            phone: u.phone || "",
            role: u.role || "",
            status: u.status || "Active",
            active: u.active !== false,
            centreId: u.centreId || "C001",
            lastLogin: u.lastLogin || null,
            authenticated: true
        };
        _verifiedAllowedPages = Array.isArray(payload.allowedPages) ? payload.allowedPages : [];
        window.dispatchEvent(new CustomEvent("erp_session_verified", { detail: { user: _verifiedUser } }));
        window.dispatchEvent(new Event("erp_data_updated"));
    };

    ERP.getCurrentUser = function () {
        if (_verifiedUser && _verifiedUser.authenticated) {
            return Object.assign({}, _verifiedUser);
        }
        return {
            id: "",
            userId: "",
            username: "",
            name: "Signing in...",
            email: "",
            phone: "",
            role: "",
            status: "",
            active: false,
            authenticated: false
        };
    };

    // Disabled client-side role switching to prevent privilege escalation
    ERP.setCurrentUser = function () {
        console.warn("[Security] Client-side role switching is disabled; user sessions are server-verified.");
    };

    ERP.hasPermission = function (perm) {
        var user = ERP.getCurrentUser();
        if (!user.authenticated || !user.role) return false;
        var allowed = ROLE_PERMISSIONS[user.role];
        if (!allowed) return false;
        return allowed.indexOf("*") !== -1 || allowed.indexOf(perm) !== -1;
    };

    ERP.applyRoleNavFilter = function () {
        if (!_verifiedUser || !_verifiedUser.authenticated) return;
        var currentRole = _verifiedUser.role;

        // Filter sidebar links and dropdown links according to PAGE_ACCESS
        var selectors = [".sidebar nav a[href]", ".dropdown-menu a[href]"];
        selectors.forEach(function (sel) {
            var links = document.querySelectorAll(sel);
            for (var i = 0; i < links.length; i++) {
                var a = links[i];
                if (a.classList.contains("dropdown-logout")) continue;
                var href = a.getAttribute("href") || "";
                if (!href || href.startsWith("#") || href.startsWith("http")) continue;
                var allowed = ERP.canAccessPage(href, currentRole);
                var container = a.closest("li") || a;
                container.style.display = allowed ? "" : "none";
            }
        });

        // Hide empty sidebar section labels when all sibling list items are hidden
        var navLabels = document.querySelectorAll(".sidebar nav .nav-section-label");
        for (var j = 0; j < navLabels.length; j++) {
            var ul = navLabels[j].nextElementSibling;
            if (ul && ul.tagName === "UL") {
                var items = ul.querySelectorAll("li");
                var anyVisible = false;
                for (var k = 0; k < items.length; k++) {
                    if (items[k].style.display !== "none") {
                        anyVisible = true;
                        break;
                    }
                }
                navLabels[j].style.display = anyVisible ? "" : "none";
            }
        }
    };

    ERP.verifySession = function () {
        if (ERP.isLoginPage()) return Promise.resolve(null);
        if (_sessionCheckPromise) return _sessionCheckPromise;

        _sessionCheckPromise = (async function () {
            try {
                clearLegacyClientTokens();
                var res = await ERP.api.get("/auth/me");
                if (!res || !res.success || !res.user) {
                    throw new Error("Invalid session response");
                }

                // Clear cached domain datasets if switching user in the same browser
                var lastUser = localStorage.getItem("erpLastUsername");
                if (lastUser && lastUser !== res.user.username) {
                    clearDomainCaches();
                }
                localStorage.setItem("erpLastUsername", res.user.username);

                ERP.setVerifiedUser(res);

                var currentPage = ERP.getCurrentPageName();
                if (!ERP.canAccessPage(currentPage, res.user.role)) {
                    window.location.replace((res.redirectTo || ERP.getDefaultRoute(res.user.role)) + "?unauthorized=1");
                    return null;
                }

                if (typeof ERP.initShell === "function") ERP.initShell();
                ERP.applyRoleNavFilter();

                // Notify user if redirected from an unauthorized URL
                if (!_unauthorizedBannerShown && window.location.search.indexOf("unauthorized=1") !== -1) {
                    _unauthorizedBannerShown = true;
                    if (typeof ERP.showToast === "function") {
                        ERP.showToast("Access denied: your role does not have permission for that page.", "warning");
                    }
                    if (window.history && typeof window.history.replaceState === "function") {
                        var cleanUrl = window.location.pathname;
                        window.history.replaceState({}, document.title, cleanUrl);
                    }
                }

                return res;
            } catch (err) {
                _verifiedUser = null;
                _verifiedAllowedPages = [];
                clearLegacyClientTokens();
                clearDomainCaches();
                var reason = (err && err.message && err.message.toLowerCase().indexOf("expired") !== -1) ? "expired" : "auth_required";
                window.location.replace("login.html?reason=" + reason);
                return null;
            } finally {
                _sessionCheckPromise = null;
            }
        })();

        return _sessionCheckPromise;
    };

    ERP.logout = async function () {
        try {
            await fetch(ERP.API_BASE + "/auth/logout", {
                method: "POST",
                credentials: "include",
                headers: { "Content-Type": "application/json" }
            });
        } catch (err) {
            console.warn("[ERP Logout] Request error:", err.message);
        }
        _verifiedUser = null;
        _verifiedAllowedPages = [];
        clearLegacyClientTokens();
        clearDomainCaches();
        try { localStorage.removeItem("erpLastUsername"); } catch (e) {}
        window.location.replace("login.html?reason=logged_out");
    };

    // ---------- CENTRALIZED FEE MANAGEMENT ENGINE ----------
    ERP.getFeeRecordsSafe = function () {
        var list = ERP.readStorage(ERP.KEYS.FEES, []);
        return Array.isArray(list) ? list : [];
    };

    ERP.computeStudentFeeSummary = function (account) {
        if (!account) {
            return {
                hasStructure: false,
                totalFees: 0,
                paidFees: 0,
                pendingFees: 0,
                progressPct: 0,
                status: "No Fee Assigned",
                dueDate: "",
                academicYear: "",
                remarks: "",
                categoryBreakdown: {},
                payments: []
            };
        }

        var payments = Array.isArray(account.payments) ? account.payments.filter(function (p) {
            return p && Number(p.amount) > 0 && String(p.status || "Paid").toLowerCase() !== "failed";
        }) : [];

        var totalFees = Math.max(0, Number(account.totalFees) || 0);
        var paidFees = payments.reduce(function (sum, p) {
            return sum + (Number(p.amount) || 0);
        }, 0);
        var pendingFees = Math.max(0, totalFees - paidFees);
        var progressPct = totalFees > 0 ? Math.min(100, Math.round((paidFees / totalFees) * 100)) : 0;

        var status = "No Fee Assigned";
        if (totalFees > 0) {
            if (paidFees >= totalFees) status = "Paid";
            else if (paidFees > 0) status = "Partial";
            else status = "Pending";
        } else if (paidFees > 0) {
            status = "Paid";
        }

        return {
            hasStructure: totalFees > 0 || payments.length > 0,
            totalFees: totalFees,
            paidFees: paidFees,
            pendingFees: pendingFees,
            progressPct: progressPct,
            status: status,
            dueDate: account.dueDate || "",
            academicYear: account.academicYear || "",
            remarks: account.remarks || "",
            category: account.category || "Annual Fee",
            feeItems: Array.isArray(account.feeItems) ? account.feeItems : [],
            payments: payments
        };
    };

    ERP.verifyStudentForFee = function (studentId, checkDetails) {
        var cleanId = String(studentId || "").trim();
        if (!cleanId) {
            return {
                valid: false,
                code: "MISSING_ID",
                message: "Please enter a valid Student ID."
            };
        }

        var student = ERP.findStudentById(cleanId);
        if (!student) {
            return {
                valid: false,
                code: "NOT_FOUND",
                message: "Student Record Not Found. Please Register Student First."
            };
        }

        if (checkDetails && typeof checkDetails === "object") {
            if (checkDetails.name && normalizeText(checkDetails.name) !== normalizeText(student.name)) {
                return {
                    valid: false,
                    code: "MISMATCH",
                    message: "Student Verification Failed. Please Check Student Details.",
                    student: student
                };
            }
            if (checkDetails.studentClass && normalizeText(student.studentClass) &&
                normalizeText(checkDetails.studentClass) !== normalizeText(student.studentClass)) {
                return {
                    valid: false,
                    code: "MISMATCH",
                    message: "Student Verification Failed. Please Check Student Details.",
                    student: student
                };
            }
            if (checkDetails.section && normalizeText(student.section) &&
                normalizeText(checkDetails.section) !== normalizeText(student.section)) {
                return {
                    valid: false,
                    code: "MISMATCH",
                    message: "Student Verification Failed. Please Check Student Details.",
                    student: student
                };
            }
        }

        var allFees = ERP.getFeeRecordsSafe();
        var account = allFees.find(function (f) {
            return normalizeText(f.studentId) === normalizeText(student.id);
        }) || null;

        return {
            valid: true,
            code: "VERIFIED",
            message: "Student Verified Successfully.",
            student: student,
            account: account,
            summary: ERP.computeStudentFeeSummary(account)
        };
    };

    ERP.assignStudentFee = function (payload) {
        if (!ERP.hasPermission("manage_fees")) {
            return { success: false, message: "Permission denied: Your role cannot modify fee structures." };
        }
        payload = payload || {};
        var verify = ERP.verifyStudentForFee(payload.studentId);
        if (!verify.valid) {
            return { success: false, code: verify.code, message: verify.message };
        }

        var amount = parseFloat(payload.totalFees);
        if (isNaN(amount) || amount < 0) {
            return { success: false, message: "Please enter a valid non-negative Total Fee amount." };
        }

        var student = verify.student;
        var allFees = ERP.getFeeRecordsSafe();
        var idx = allFees.findIndex(function (f) {
            return normalizeText(f.studentId) === normalizeText(student.id);
        });

        var feeItem = payload.category ? {
            id: "ITEM-" + Date.now(),
            category: payload.category,
            amount: amount,
            addedAt: new Date().toISOString(),
            remarks: payload.remarks || ""
        } : null;

        if (idx !== -1) {
            if (payload.mode === "add") {
                allFees[idx].totalFees = (Number(allFees[idx].totalFees) || 0) + amount;
                if (!Array.isArray(allFees[idx].feeItems)) allFees[idx].feeItems = [];
                if (feeItem) allFees[idx].feeItems.push(feeItem);
            } else {
                allFees[idx].totalFees = amount;
            }
            if (payload.dueDate) allFees[idx].dueDate = payload.dueDate;
            if (payload.academicYear) allFees[idx].academicYear = payload.academicYear;
            if (payload.category) allFees[idx].category = payload.category;
            if (payload.remarks) allFees[idx].remarks = payload.remarks;
        } else {
            allFees.push({
                studentId: student.id,
                totalFees: amount,
                category: payload.category || "Annual Fee",
                dueDate: payload.dueDate || ERP.todayKey(),
                academicYear: payload.academicYear || student.academicYear || ERP.getSchoolSettings().academicYear,
                remarks: payload.remarks || "Academic Fee Structure",
                feeItems: feeItem ? [feeItem] : [],
                payments: []
            });
        }

        ERP.writeStorage(ERP.KEYS.FEES, allFees);
        return {
            success: true,
            student: student,
            message: "Fee assignment saved successfully for " + student.name + " (" + student.id + ")."
        };
    };

    ERP.collectFeePayment = function (payload) {
        if (!ERP.hasPermission("collect_fees") && !ERP.hasPermission("manage_fees")) {
            return { success: false, message: "Permission denied: Your role cannot collect fee payments." };
        }
        payload = payload || {};
        var verify = ERP.verifyStudentForFee(payload.studentId, payload.checkDetails);
        if (!verify.valid) {
            return { success: false, code: verify.code, message: verify.message };
        }

        var amount = parseFloat(payload.amount);
        if (isNaN(amount) || amount <= 0) {
            return { success: false, message: "Please enter a valid payment amount greater than zero." };
        }

        var student = verify.student;
        var allFees = ERP.getFeeRecordsSafe();
        var idx = allFees.findIndex(function (f) {
            return normalizeText(f.studentId) === normalizeText(student.id);
        });

        // Require fee structure or optional initial total fee assignment
        var currentSummary = ERP.computeStudentFeeSummary(idx !== -1 ? allFees[idx] : null);
        var initTotal = parseFloat(payload.initialTotalFees);
        if (idx === -1 || currentSummary.totalFees <= 0) {
            if (isNaN(initTotal) || initTotal <= 0) {
                return { success: false, message: "Please assign a Total Fee amount before collecting payment." };
            }
        }

        var effectiveTotal = (idx !== -1 && (Number(allFees[idx].totalFees) || 0) > 0)
            ? Number(allFees[idx].totalFees)
            : initTotal;
        var currentPaid = currentSummary.paidFees;
        var remainingBefore = Math.max(0, effectiveTotal - currentPaid);

        if (amount > remainingBefore + 0.01) {
            return {
                success: false,
                message: remainingBefore <= 0
                    ? "Total assigned fee is already fully paid. Assign additional fees before collecting more."
                    : "Payment exceeds remaining pending fee (" + remainingBefore.toFixed(2) + ")."
            };
        }

        var txnId = String(payload.transactionId || "").trim() || ("TXN-" + Date.now() + "-" + Math.floor(100 + Math.random() * 900));
        var receiptNo = String(payload.receiptNo || "").trim() || (ERP.getSchoolSettings().receiptPrefix + "-" + student.id.toUpperCase() + "-" + Math.floor(1000 + Math.random() * 9000));
        var token = String(payload.submissionToken || "").trim();

        // Duplicate transaction & double-submission protection
        var duplicateTxn = allFees.some(function (acc) {
            return Array.isArray(acc.payments) && acc.payments.some(function (p) {
                if (normalizeText(p.transactionId) === normalizeText(txnId)) return true;
                if (token && p.submissionToken && p.submissionToken === token) return true;
                return false;
            });
        });

        if (duplicateTxn) {
            return {
                success: false,
                code: "DUPLICATE_TXN",
                message: "Duplicate transaction prevented (" + txnId + " already recorded)."
            };
        }

        var user = ERP.getCurrentUser();
        var paymentEntry = {
            id: "PAY-" + Date.now() + "-" + Math.floor(Math.random() * 100),
            transactionId: txnId,
            receiptNo: receiptNo,
            category: payload.category || "Monthly Fee",
            amount: amount,
            date: payload.date || ERP.todayKey(),
            method: payload.method || "UPI",
            status: "Paid",
            notes: payload.notes || "",
            collectedBy: user.name + " (" + user.role + ")",
            submissionToken: token || txnId,
            recordedAt: new Date().toISOString()
        };

        if (idx !== -1) {
            if ((!allFees[idx].totalFees || Number(allFees[idx].totalFees) <= 0) && initTotal > 0) {
                allFees[idx].totalFees = initTotal;
            }
            if (!Array.isArray(allFees[idx].payments)) allFees[idx].payments = [];
            allFees[idx].payments.push(paymentEntry);
        } else {
            allFees.push({
                studentId: student.id,
                totalFees: effectiveTotal,
                category: payload.category || "Monthly Fee",
                dueDate: payload.date || ERP.todayKey(),
                academicYear: student.academicYear || ERP.getSchoolSettings().academicYear,
                remarks: payload.notes || "Academic Tuition Fee",
                payments: [paymentEntry]
            });
        }

        ERP.writeStorage(ERP.KEYS.FEES, allFees);

        // Also fire a direct payment API call so the entry appears in MongoDB immediately
        if (ERP.api) {
            ERP.api.post("/fees/" + encodeURIComponent(student.id) + "/payment", paymentEntry).catch(function (err) {
                console.warn("[ERP] Direct fee-payment API failed, bulk-sync will cover it:", err && err.message);
            });
        }

        var updatedAcc = allFees.find(function (f) { return normalizeText(f.studentId) === normalizeText(student.id); });
        var updatedSummary = ERP.computeStudentFeeSummary(updatedAcc);

        ERP.addNotification({
            title: "Fee Payment Collected",
            message: ERP.getSchoolSettings().currencySymbol + amount.toLocaleString("en-IN") + " collected from " + student.name + " (" + student.id + ") · " + txnId,
            category: "fees",
            severity: "success"
        });

        return {
            success: true,
            student: student,
            payment: paymentEntry,
            summary: updatedSummary,
            message: "Payment recorded successfully (Receipt: " + receiptNo + ")."
        };
    };

    ERP.getAllFeeAnalytics = function () {
        var students = ERP.getStudentsSafe();
        var feeAccounts = ERP.getFeeRecordsSafe();
        var totalAssigned = 0;
        var totalCollected = 0;
        var totalPending = 0;
        var transactions = [];
        var studentMap = {};

        students.forEach(function (s) {
            studentMap[normalizeText(s.id)] = s;
        });

        feeAccounts.forEach(function (acc) {
            var summary = ERP.computeStudentFeeSummary(acc);
            totalAssigned += summary.totalFees;
            totalCollected += summary.paidFees;
            totalPending += summary.pendingFees;

            var stu = studentMap[normalizeText(acc.studentId)] || {
                id: acc.studentId,
                name: acc.studentId,
                studentClass: "-",
                section: "-",
                rollNumber: "-"
            };

            summary.payments.forEach(function (p) {
                transactions.push({
                    id: p.id,
                    transactionId: p.transactionId || p.receiptNo || p.id,
                    receiptNo: p.receiptNo || p.transactionId || p.id,
                    studentId: stu.id,
                    studentName: stu.name,
                    studentClass: stu.studentClass || "",
                    section: stu.section || "",
                    classSection: stu.classSection || (stu.studentClass ? stu.studentClass + (stu.section ? "-" + stu.section : "") : (stu.course || "-")),
                    category: p.category || acc.category || "Tuition Fee",
                    amount: Number(p.amount) || 0,
                    date: ERP.normalizeDate(p.date) || ERP.todayKey(),
                    method: p.method || "Cash",
                    status: p.status || "Paid",
                    notes: p.notes || "",
                    collectedBy: p.collectedBy || "Admin",
                    totalFees: summary.totalFees,
                    paidFees: summary.paidFees,
                    pendingFees: summary.pendingFees,
                    recordedAt: p.recordedAt || p.date || ""
                });
            });
        });

        transactions.sort(function (a, b) {
            return String(b.recordedAt || b.date).localeCompare(String(a.recordedAt || a.date));
        });

        return {
            totalAssigned: totalAssigned,
            totalCollected: totalCollected,
            totalPending: totalPending,
            transactions: transactions
        };
    };

    ERP.getStudentCentre = function (studentId) {
        var students = ERP.readStorage(ERP.KEYS.STUDENTS, []);
        var student = students.find(function (s) {
            return String(s.id).toLowerCase() === String(studentId).toLowerCase();
        });

        if (student && student.centreId) {
            return {
                id: student.centreId,
                name: student.centreName || ("Centre " + student.centreId)
            };
        }

        // Fallback default centre
        return {
            id: "C001",
            name: "Centre 01 - Downtown AI Tech Lab"
        };
    };

    // ---------- TOAST MESSAGES ----------
    ERP.showToast = function (message, type) {
        type = type || "info";
        var container = document.querySelector(".toast-container");
        if (!container) {
            container = document.createElement("div");
            container.className = "toast-container";
            document.body.appendChild(container);
        }

        var toast = document.createElement("div");
        toast.className = "toast toast-" + type;
        var icon = type === "success" ? "fa-circle-check text-green" :
                   type === "danger" ? "fa-triangle-exclamation text-red" :
                   type === "warning" ? "fa-circle-exclamation text-orange" : "fa-circle-info text-blue";

        toast.innerHTML = '<i class="fa-solid ' + icon + '"></i><span>' + message + '</span>';
        container.appendChild(toast);

        setTimeout(function () {
            toast.style.opacity = "0";
            toast.style.transform = "translateX(50px)";
            toast.style.transition = "all 0.3s ease";
            setTimeout(function () {
                if (toast.parentNode) toast.parentNode.removeChild(toast);
            }, 300);
        }, 3500);
    };

    // ---------- THEME TOGGLE (LIGHT / DARK) ----------
    ERP.updateThemeUI = function (isDark) {
        var btns = document.querySelectorAll("#themeToggle, .theme-toggle-btn");
        var iconHtml = isDark ? '<i class="fa-solid fa-sun"></i>' : '<i class="fa-solid fa-moon"></i>';
        var label = isDark ? "Switch to Light Theme" : "Switch to Dark Theme";
        btns.forEach(function (btn) {
            btn.innerHTML = iconHtml;
            btn.setAttribute("title", label);
            btn.setAttribute("aria-label", label);
        });
    };

    ERP.initTheme = function () {
        var current = localStorage.getItem(ERP.KEYS.THEME) || "dark";
        var isDark = current === "dark";
        if (isDark) {
            document.body.classList.add("dark-theme");
        } else {
            document.body.classList.remove("dark-theme");
        }

        ERP.updateThemeUI(isDark);

        var btns = document.querySelectorAll("#themeToggle, .theme-toggle-btn");
        btns.forEach(function (btn) {
            if (!btn._themeBound) {
                btn._themeBound = true;
                btn.onclick = function (e) {
                    if (e && e.preventDefault) e.preventDefault();
                    ERP.toggleTheme();
                };
            }
        });
    };

    ERP.toggleTheme = function () {
        var isDark = document.body.classList.toggle("dark-theme");
        var val = isDark ? "dark" : "light";
        localStorage.setItem(ERP.KEYS.THEME, val);
        ERP.updateThemeUI(isDark);
        try {
            window.dispatchEvent(new CustomEvent("erp_theme_changed", { detail: { isDark: isDark, theme: val } }));
        } catch (e) {
            // older browser fallback
        }
        return isDark;
    };

    // ---------- EXPORT TO CSV ----------
    ERP.exportToCSV = function (filename, headers, rows) {
        var csvContent = "data:text/csv;charset=utf-8,";
        csvContent += headers.map(function (h) { return '"' + h.replace(/"/g, '""') + '"'; }).join(",") + "\r\n";

        rows.forEach(function (row) {
            var line = row.map(function (cell) {
                var val = cell === null || cell === undefined ? "" : String(cell);
                return '"' + val.replace(/"/g, '""') + '"';
            }).join(",");
            csvContent += line + "\r\n";
        });

        var encodedUri = encodeURI(csvContent);
        var link = document.createElement("a");
        link.setAttribute("href", encodedUri);
        link.setAttribute("download", filename);
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
    };

    // ---------- AUTO INITIALIZE ----------
    clearLegacyClientTokens();
    ERP.seedDefaults();

    document.addEventListener("DOMContentLoaded", function () {
        ERP.initTheme();

        // Login page manages its own form and auth bootstrap without protected API calls
        if (ERP.isLoginPage()) {
            return;
        }

        ERP.initShell();
        ERP.updateNotifBadge();
        ERP.verifySession().then(function (authRes) {
            if (!authRes) return;
            ERP.checkDBHealth().then(function (connected) {
                if (connected) ERP.syncFromDB();
            });
            if (!window._dbHealthTimer) {
                window._dbHealthTimer = setInterval(ERP.checkDBHealth, 25000);
            }
        });
    });

    window.addEventListener("storage", function (e) {
        if (!e || !e.key || e.key === ERP.KEYS.THEME) {
            var current = localStorage.getItem(ERP.KEYS.THEME) || "dark";
            var isDark = current === "dark";
            if (isDark) {
                document.body.classList.add("dark-theme");
            } else {
                document.body.classList.remove("dark-theme");
            }
            if (typeof ERP.updateThemeUI === "function") ERP.updateThemeUI(isDark);
            try {
                window.dispatchEvent(new CustomEvent("erp_theme_changed", { detail: { isDark: isDark, theme: current } }));
            } catch (err) {}
        }
        ERP.updateNotifBadge();
        if (typeof ERP.initShell === "function") ERP.initShell();
    });

    window.addEventListener("erp_data_updated", function () {
        if (typeof ERP.initShell === "function") ERP.initShell();
    });

    // ---------- UNIFIED SHELL CONTROLLER ----------
    ERP.toggleSidebar = function (collapse) {
        var isCollapsed = typeof collapse === "boolean" ? collapse : !document.body.classList.contains("sidebar-collapsed");
        document.body.classList.toggle("sidebar-collapsed", isCollapsed);
        localStorage.setItem("erpSidebarCollapsed", isCollapsed ? "1" : "0");
        var toggleBtn = document.getElementById("sidebarToggle");
        if (toggleBtn) {
            toggleBtn.setAttribute("aria-expanded", isCollapsed ? "false" : "true");
            toggleBtn.setAttribute("title", isCollapsed ? "Expand Sidebar" : "Collapse Sidebar");
        }
        window.dispatchEvent(new CustomEvent("erp_sidebar_toggled", { detail: { collapsed: isCollapsed } }));
        setTimeout(function () {
            window.dispatchEvent(new Event("resize"));
        }, 260);
    };

    ERP.toggleMobileSidebar = function (open) {
        var isOpen = typeof open === "boolean" ? open : !document.body.classList.contains("sidebar-open");
        document.body.classList.toggle("sidebar-open", isOpen);
        var mobBtn = document.getElementById("mobileMenuBtn");
        if (mobBtn) {
            mobBtn.setAttribute("aria-expanded", isOpen ? "true" : "false");
        }
    };

    ERP.closeMobileSidebar = function () {
        document.body.classList.remove("sidebar-open");
        var mobBtn = document.getElementById("mobileMenuBtn");
        if (mobBtn) mobBtn.setAttribute("aria-expanded", "false");
    };

    ERP.initShell = function () {
        // Ensure MongoDB Status Badge is mounted ONLY in the Live Monitoring section
        var isLiveMonitoring = window.location.pathname.toLowerCase().indexOf("live-monitoring") !== -1;
        var topbarActions = document.querySelector(".topbar-actions, .topbar-right, .topbar .profile");
        if (isLiveMonitoring && topbarActions && !document.getElementById("dbStatusBadge")) {
            var dbBadge = document.createElement("div");
            dbBadge.id = "dbStatusBadge";
            dbBadge.className = "db-status-badge syncing";
            dbBadge.innerHTML = '<i class="fa-solid fa-rotate fa-spin"></i> <span>MongoDB</span>';
            dbBadge.title = "Primary Database: MongoDB (Connecting...)";
            topbarActions.insertBefore(dbBadge, topbarActions.firstChild);
        } else if (!isLiveMonitoring) {
            var existingBadge = document.getElementById("dbStatusBadge");
            if (existingBadge) existingBadge.remove();
        }

        var SIDEBAR_PREF_KEY = "erpSidebarCollapsed";
        var isCollapsed = localStorage.getItem(SIDEBAR_PREF_KEY) === "1";
        if (isCollapsed) {
            document.body.classList.add("sidebar-collapsed");
        }

        var sidebarToggle = document.getElementById("sidebarToggle");
        if (sidebarToggle) {
            sidebarToggle.setAttribute("aria-expanded", isCollapsed ? "false" : "true");
            sidebarToggle.setAttribute("title", isCollapsed ? "Expand Sidebar" : "Collapse Sidebar");
            if (!sidebarToggle._bound) {
                sidebarToggle._bound = true;
                sidebarToggle.addEventListener("click", function (e) {
                    if (e && e.preventDefault) e.preventDefault();
                    if (window.innerWidth <= 1024) {
                        ERP.toggleMobileSidebar();
                    } else {
                        ERP.toggleSidebar();
                    }
                });
            }
        }

        var mobileMenuBtn = document.getElementById("mobileMenuBtn");
        if (mobileMenuBtn && !mobileMenuBtn._bound) {
            mobileMenuBtn._bound = true;
            mobileMenuBtn.addEventListener("click", function (e) {
                if (e && e.preventDefault) e.preventDefault();
                ERP.toggleMobileSidebar();
            });
        }

        var sidebarBackdrop = document.getElementById("sidebarBackdrop");
        if (sidebarBackdrop && !sidebarBackdrop._bound) {
            sidebarBackdrop._bound = true;
            sidebarBackdrop.addEventListener("click", function (e) {
                if (e && e.preventDefault) e.preventDefault();
                ERP.closeMobileSidebar();
            });
        }

        // Close mobile drawer on Escape key
        if (!document._shellEscBound) {
            document._shellEscBound = true;
            document.addEventListener("keydown", function (e) {
                if (e.key === "Escape" && document.body.classList.contains("sidebar-open")) {
                    ERP.closeMobileSidebar();
                }
            });
        }

        // Auto-close mobile drawer when navigation links are clicked
        var sidebarEl = document.querySelector(".sidebar nav");
        if (sidebarEl && !sidebarEl._linkClickBound) {
            sidebarEl._linkClickBound = true;
            sidebarEl.addEventListener("click", function (e) {
                if (window.innerWidth <= 1024 && e.target.closest("a")) {
                    ERP.closeMobileSidebar();
                }
            });
        }

        var userMenuBtn = document.getElementById("userMenuBtn");
        var userMenuDropdown = document.getElementById("userMenuDropdown");
        if (userMenuBtn && userMenuDropdown && !userMenuBtn._bound) {
            userMenuBtn._bound = true;
            userMenuBtn.addEventListener("click", function (e) {
                e.stopPropagation();
                var isHidden = userMenuDropdown.hasAttribute("hidden") || userMenuDropdown.style.display === "none";
                if (isHidden) {
                    userMenuDropdown.removeAttribute("hidden");
                    userMenuDropdown.style.display = "block";
                    userMenuBtn.setAttribute("aria-expanded", "true");
                } else {
                    userMenuDropdown.setAttribute("hidden", "");
                    userMenuDropdown.style.display = "none";
                    userMenuBtn.setAttribute("aria-expanded", "false");
                }
            });

            document.addEventListener("click", function (e) {
                if (!userMenuDropdown.hasAttribute("hidden") &&
                    !userMenuDropdown.contains(e.target) &&
                    !userMenuBtn.contains(e.target)) {
                    userMenuDropdown.setAttribute("hidden", "");
                    userMenuDropdown.style.display = "none";
                    userMenuBtn.setAttribute("aria-expanded", "false");
                }
            });
        }

        function updateClock() {
            var clockEl = document.getElementById("liveClock");
            if (!clockEl) return;
            var now = new Date();
            clockEl.textContent = now.toLocaleDateString(undefined, {
                month: "short",
                day: "numeric"
            }) + " · " + now.toLocaleTimeString([], {
                hour: "2-digit",
                minute: "2-digit",
                second: "2-digit"
            });
        }
        updateClock();
        if (!ERP._clockTimer) {
            ERP._clockTimer = setInterval(updateClock, 1000);
        }

        // Delegate real server logout on all Sign Out triggers
        if (!document._logoutDelegated) {
            document._logoutDelegated = true;
            document.addEventListener("click", function (e) {
                var logoutLink = e.target && e.target.closest ? e.target.closest(".dropdown-logout, [data-erp-logout]") : null;
                if (logoutLink) {
                    e.preventDefault();
                    ERP.logout();
                }
            });
        }

        // Sync branding and verified user identity
        var settings = ERP.getSchoolSettings ? ERP.getSchoolSettings() : { schoolName: "AI-Based Real-Time Monitoring of Training Centres" };
        var user = ERP.getCurrentUser ? ERP.getCurrentUser() : { role: "", name: "Signing in...", authenticated: false };
        var titleEl = document.getElementById("sidebarSchoolName");
        var subtitleEl = document.querySelector(".logo-subtitle");
        if (titleEl) {
            if (settings.schoolName === "AI-Based Real-Time Monitoring of Training Centres" || !settings.schoolName) {
                titleEl.textContent = "AI-Based Real-Time Monitoring";
                if (subtitleEl) subtitleEl.textContent = "of Training Centres";
            } else {
                titleEl.textContent = settings.schoolName;
                if (subtitleEl && settings.schoolTagline) subtitleEl.textContent = settings.schoolTagline;
            }
            titleEl.setAttribute("title", settings.schoolName || "AI-Based Real-Time Monitoring of Training Centres");
        }

        var displayName = user.authenticated ? (user.name || user.username || "User") : "Verifying...";
        var displayRole = user.authenticated && user.role ? user.role : "...";
        var initials = String(user.authenticated ? displayName : "AI").split(/\s+/).map(function (w) { return w[0] || ""; }).join("").slice(0, 2).toUpperCase() || "ER";
        var els = {
            topbarUserAvatar: initials,
            topbarUserRoleLabel: displayRole,
            dropdownUserName: displayName,
            dropdownUserRole: "Access Role: " + displayRole
        };
        Object.keys(els).forEach(function (id) {
            var el = document.getElementById(id);
            if (el) el.textContent = els[id];
        });
        if (user.authenticated) {
            ERP.applyRoleNavFilter();
        }
    };

    root.ERP = ERP;

})(typeof window !== "undefined" ? window : this);
