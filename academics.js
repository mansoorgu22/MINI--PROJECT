// ==========================================================
// SMART SCHOOL ERP - ACADEMICS, TEACHERS, TIMETABLE & EXAMS
// File: academics.js
// Connects Teachers, Classes, Timetable, Marks (erpStudentMarks),
// and Parent Directory directly to central Student records.
// ==========================================================

(function () {
    "use strict";

    var TEACHERS_KEY = ERP.KEYS.TEACHERS || "erpTeachers";
    var CLASSES_KEY = ERP.KEYS.CLASSES || "erpClasses";
    var TIMETABLE_KEY = ERP.KEYS.TIMETABLE || "erpTimetable";
    var MARKS_KEY = ERP.KEYS.MARKS || "erpStudentMarks";

    function escapeHtml(s) {
        return String(s == null ? "" : s)
            .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
    }

    function setText(id, val) {
        var el = document.getElementById(id);
        if (el) el.textContent = String(val);
    }

    function renderAll() {
        var teachers = ERP.readStorage(TEACHERS_KEY, []);
        var classes = ERP.readStorage(CLASSES_KEY, []);
        var timetable = ERP.readStorage(TIMETABLE_KEY, []);
        var marks = ERP.readStorage(MARKS_KEY, []);
        var students = ERP.getStudentsSafe();

        setText("acadKpiTeachers", teachers.length);
        setText("acadKpiClasses", classes.length);
        setText("acadKpiMarks", marks.length);

        // 1. Faculty Directory Table (Staff details removed)
        var tBody = document.getElementById("teachersTableBody");
        if (tBody) {
            if (teachers.length === 0) {
                tBody.innerHTML = '<tr><td colspan="8" style="text-align:center; padding:24px; color:#94a3b8;">No faculty members added yet.</td></tr>';
            } else {
                tBody.innerHTML = teachers.map(function (p) {
                    var badgeCls = p.status === "Active" ? "badge-present" : (p.status === "On Leave" ? "badge-warning" : "badge-absent");
                    return '<tr>' +
                        '<td><strong>' + escapeHtml(p.id) + '</strong></td>' +
                        '<td>' + escapeHtml(p.name) + '</td>' +
                        '<td><span class="badge badge-info">' + escapeHtml(p.category || "Faculty") + '</span></td>' +
                        '<td>' + escapeHtml(p.subject || "-") + '</td>' +
                        '<td>' + escapeHtml(p.assignedClass || "-") + '</td>' +
                        '<td>' + escapeHtml(p.phone || "-") + '<br><small style="color:#64748b;">' + escapeHtml(p.email || "") + '</small></td>' +
                        '<td><span class="badge ' + badgeCls + '">' + escapeHtml(p.status || "Active") + '</span></td>' +
                        '<td><button class="btn btn-danger btn-sm" onclick="deleteFaculty(\'' + escapeHtml(p.id) + '\')"><i class="fa-solid fa-trash"></i></button></td>' +
                    '</tr>';
                }).join("");
            }
        }

        // 2. Classes Table
        var cBody = document.getElementById("classesTableBody");
        if (cBody) {
            if (classes.length === 0) {
                cBody.innerHTML = '<tr><td colspan="6" style="text-align:center; padding:24px; color:#94a3b8;">No classes configured yet.</td></tr>';
            } else {
                cBody.innerHTML = classes.map(function (c) {
                    var count = students.filter(function (s) {
                        var sc = String(s.studentClass || "").trim().toLowerCase();
                        var cc = String(c.className || "").trim().toLowerCase();
                        var ss = String(s.section || "").trim().toLowerCase();
                        var cs = String(c.section || "").trim().toLowerCase();
                        return sc === cc && (!cs || ss === cs);
                    }).length;
                    return '<tr>' +
                        '<td><strong>' + escapeHtml(c.className) + '</strong></td>' +
                        '<td>' + escapeHtml(c.section) + '</td>' +
                        '<td>' + escapeHtml(c.teacher || "-") + '</td>' +
                        '<td>' + escapeHtml(c.room || "-") + '</td>' +
                        '<td><strong>' + count + '</strong> Students</td>' +
                        '<td><button class="btn btn-danger btn-sm" onclick="deleteClassRow(\'' + escapeHtml(c.id) + '\')"><i class="fa-solid fa-trash"></i></button></td>' +
                    '</tr>';
                }).join("");
            }
        }

        // 3. Timetable Table
        var ttBody = document.getElementById("timetableBody");
        if (ttBody) {
            if (timetable.length === 0) {
                ttBody.innerHTML = '<tr><td colspan="5" style="text-align:center; padding:24px; color:#94a3b8;">No timetable periods configured.</td></tr>';
            } else {
                ttBody.innerHTML = timetable.map(function (tt) {
                    return '<tr>' +
                        '<td><strong>' + escapeHtml(tt.classSection) + '</strong></td>' +
                        '<td><span class="badge badge-info">' + escapeHtml(tt.day) + '</span></td>' +
                        '<td>' + escapeHtml(tt.timeSlot) + '</td>' +
                        '<td>' + escapeHtml(tt.subject) + '</td>' +
                        '<td><button class="btn btn-danger btn-sm" onclick="deleteTimetableRow(\'' + escapeHtml(tt.id) + '\')"><i class="fa-solid fa-trash"></i></button></td>' +
                    '</tr>';
                }).join("");
            }
        }

        // 4. Student Select for Marks + Marks Table
        var mSel = document.getElementById("mStudentSelect");
        if (mSel) {
            var curVal = mSel.value;
            mSel.innerHTML = '<option value="">-- Select Registered Student --</option>';
            students.forEach(function (s) {
                var opt = document.createElement("option");
                opt.value = s.id;
                opt.textContent = s.id + " - " + s.name + (s.studentClass ? " (Class " + s.studentClass + (s.section ? "-" + s.section : "") + ")" : "");
                mSel.appendChild(opt);
            });
            mSel.value = curVal;
        }

        var studentMap = {};
        students.forEach(function (s) { studentMap[String(s.id).toLowerCase()] = s; });

        var mBody = document.getElementById("marksBody");
        if (mBody) {
            if (marks.length === 0) {
                mBody.innerHTML = '<tr><td colspan="8" style="text-align:center; padding:24px; color:#94a3b8;">No examination marks recorded yet.</td></tr>';
            } else {
                mBody.innerHTML = marks.slice().reverse().map(function (m) {
                    var stu = studentMap[String(m.studentId).toLowerCase()];
                    var pct = m.maxMarks > 0 ? ((Number(m.obtainedMarks) / Number(m.maxMarks)) * 100) : 0;
                    var badgeCls = pct >= 35 ? "badge-present" : "badge-absent";
                    return '<tr>' +
                        '<td><strong>' + escapeHtml(stu ? stu.name : m.studentId) + '</strong><br><small style="color:#64748b;">' + escapeHtml(m.studentId) + '</small></td>' +
                        '<td>' + escapeHtml(m.subjectName) + '</td>' +
                        '<td><span class="badge badge-info">' + escapeHtml(m.examType) + '</span></td>' +
                        '<td>' + escapeHtml(m.examName) + '</td>' +
                        '<td>' + escapeHtml(m.examDate) + '</td>' +
                        '<td><strong>' + m.obtainedMarks + ' / ' + m.maxMarks + '</strong></td>' +
                        '<td><span class="badge ' + badgeCls + '">' + pct.toFixed(1) + '%</span></td>' +
                        '<td><button class="btn btn-danger btn-sm" onclick="deleteMarkRow(\'' + escapeHtml(m.id) + '\')"><i class="fa-solid fa-trash"></i></button></td>' +
                    '</tr>';
                }).join("");
            }
        }

        // 5. Parent Directory (Centralized from Student Management)
        renderParentsTable(students);
    }

    function renderParentsTable(students) {
        var pBody = document.getElementById("parentsBody");
        if (!pBody) return;
        var q = ((document.getElementById("parentSearchInput") || {}).value || "").toLowerCase().trim();
        var filtered = students.filter(function (s) {
            if (!q) return true;
            return [s.id, s.name, s.parentName, s.fatherName, s.guardianName, s.parentContact, s.address].join(" ").toLowerCase().indexOf(q) !== -1;
        });
        if (filtered.length === 0) {
            pBody.innerHTML = '<tr><td colspan="7" style="text-align:center; padding:24px; color:#94a3b8;">No matching parent/guardian records found.</td></tr>';
            return;
        }
        pBody.innerHTML = filtered.map(function (s) {
            var pName = s.parentName || s.guardianName || s.fatherName || "Not Listed";
            var pPhone = s.parentContact || s.mobile || "-";
            var cls = s.classSection || (s.studentClass ? s.studentClass + (s.section ? "-" + s.section : "") : "-");
            return '<tr>' +
                '<td><strong>' + escapeHtml(s.id) + '</strong></td>' +
                '<td>' + escapeHtml(s.name) + '</td>' +
                '<td>' + escapeHtml(cls) + '</td>' +
                '<td><strong>' + escapeHtml(pName) + '</strong></td>' +
                '<td>' + escapeHtml(pPhone) + '</td>' +
                '<td>' + escapeHtml(s.address || "-") + '</td>' +
                '<td><a class="btn btn-outline btn-sm" href="student-profile.html?id=' + encodeURIComponent(s.id) + '">Profile</a></td>' +
            '</tr>';
        }).join("");
    }

    window.deleteFaculty = async function (id) {
        if (!confirm("Delete faculty member ID: " + id + "?")) return;
        var list = ERP.readStorage(TEACHERS_KEY, []).filter(function (x) { return String(x.id).toLowerCase() !== String(id).toLowerCase(); });
        ERP.writeStorage(TEACHERS_KEY, list);
        // Permanently delete from MongoDB
        if (window.ERP && ERP.api) {
            try {
                await ERP.api.delete("/academics/teachers/" + encodeURIComponent(id));
            } catch (err) {
                console.warn("[Faculty Delete] Error deleting from MongoDB:", err && err.message);
            }
        }
        ERP.showToast("Faculty member removed.", "danger");
        renderAll();
    };
    window.deletePersonnel = window.deleteFaculty;

    window.deleteClassRow = async function (id) {
        if (!confirm("Delete this class configuration?")) return;
        var list = ERP.readStorage(CLASSES_KEY, []).filter(function (x) { return x.id !== id; });
        ERP.writeStorage(CLASSES_KEY, list);
        // Permanently delete from MongoDB
        if (window.ERP && ERP.api) {
            try {
                await ERP.api.delete("/academics/classes/" + encodeURIComponent(id));
            } catch (err) {
                console.warn("[Class Delete] Error deleting from MongoDB:", err && err.message);
            }
        }
        renderAll();
    };

    window.deleteTimetableRow = function (id) {
        var list = ERP.readStorage(TIMETABLE_KEY, []).filter(function (x) { return x.id !== id; });
        ERP.writeStorage(TIMETABLE_KEY, list);
        renderAll();
    };

    window.deleteMarkRow = function (id) {
        if (!confirm("Delete this examination mark record?")) return;
        var list = ERP.readStorage(MARKS_KEY, []).filter(function (x) { return x.id !== id; });
        ERP.writeStorage(MARKS_KEY, list);
        renderAll();
    };

    document.addEventListener("DOMContentLoaded", function () {
        // Clear any lingering staff storage
        try { localStorage.removeItem("erpStaff"); } catch (e) {}

        document.querySelectorAll("#acadTabs .acad-tab-btn").forEach(function (btn) {
            btn.addEventListener("click", function () {
                document.querySelectorAll("#acadTabs .acad-tab-btn").forEach(function (b) { b.classList.remove("active"); });
                document.querySelectorAll(".acad-section").forEach(function (sec) { sec.classList.remove("active"); });
                btn.classList.add("active");
                var target = document.getElementById("sec-" + btn.getAttribute("data-tab"));
                if (target) target.classList.add("active");
            });
        });

        // Faculty Form (Staff details removed)
        document.getElementById("teacherForm").addEventListener("submit", function (e) {
            e.preventDefault();
            var id = document.getElementById("tId").value.trim();
            var name = document.getElementById("tName").value.trim();
            var cat = document.getElementById("tCategory").value;
            var list = ERP.readStorage(TEACHERS_KEY, []);
            if (list.some(function (x) { return String(x.id).toLowerCase() === id.toLowerCase(); })) {
                ERP.showToast("Duplicate ID '" + id + "' already exists.", "danger");
                return;
            }
            var newTeacher = {
                id: id,
                name: name,
                category: cat,
                subject: document.getElementById("tSubject").value.trim(),
                assignedClass: document.getElementById("tClass").value.trim(),
                phone: document.getElementById("tPhone").value.trim(),
                email: document.getElementById("tEmail").value.trim(),
                status: document.getElementById("tStatus").value
            };
            list.push(newTeacher);
            ERP.writeStorage(TEACHERS_KEY, list);
            // Direct API call to persist immediately
            if (window.ERP && ERP.api) {
                ERP.api.post("/academics/teachers", newTeacher).catch(function () {});
            }
            ERP.showToast(cat + " " + name + " added.", "success");
            e.target.reset();
            renderAll();
        });

        // Class Form
        document.getElementById("classForm").addEventListener("submit", function (e) {
            e.preventDefault();
            var cls = document.getElementById("cName").value.trim();
            var sec = document.getElementById("cSection").value.trim().toUpperCase();
            var list = ERP.readStorage(CLASSES_KEY, []);
            if (list.some(function (c) { return c.className.toLowerCase() === cls.toLowerCase() && c.section.toLowerCase() === sec.toLowerCase(); })) {
                ERP.showToast("Class " + cls + " - " + sec + " already exists.", "warning");
                return;
            }
            var newClass = {
                id: "CLS-" + Date.now(),
                className: cls,
                section: sec,
                teacher: document.getElementById("cTeacher").value.trim(),
                room: document.getElementById("cRoom").value.trim()
            };
            list.push(newClass);
            ERP.writeStorage(CLASSES_KEY, list);
            // Direct API call to persist immediately
            if (window.ERP && ERP.api) {
                ERP.api.post("/academics/classes", newClass).catch(function () {});
            }
            ERP.showToast("Class " + cls + " - " + sec + " saved.", "success");
            e.target.reset();
            renderAll();
        });

        // Timetable Form
        document.getElementById("timetableForm").addEventListener("submit", function (e) {
            e.preventDefault();
            var list = ERP.readStorage(TIMETABLE_KEY, []);
            list.push({
                id: "TT-" + Date.now(),
                classSection: document.getElementById("ttClass").value.trim(),
                day: document.getElementById("ttDay").value,
                timeSlot: document.getElementById("ttTime").value.trim(),
                subject: document.getElementById("ttSubject").value.trim()
            });
            ERP.writeStorage(TIMETABLE_KEY, list);
            ERP.showToast("Timetable slot added.", "success");
            e.target.reset();
            renderAll();
        });

        // Marks Form
        var mDate = document.getElementById("mDate");
        if (mDate) mDate.value = ERP.todayKey();
        document.getElementById("marksForm").addEventListener("submit", function (e) {
            e.preventDefault();
            var sid = document.getElementById("mStudentSelect").value;
            if (!ERP.findStudentById(sid)) {
                ERP.showToast("Student Record Not Found. Please Add Student First.", "danger");
                return;
            }
            var maxM = parseFloat(document.getElementById("mMax").value);
            var obtM = parseFloat(document.getElementById("mObtained").value);
            if (isNaN(maxM) || isNaN(obtM) || obtM < 0 || obtM > maxM) {
                ERP.showToast("Obtained marks must be between 0 and Max Marks.", "danger");
                return;
            }
            var marks = ERP.readStorage(MARKS_KEY, []);
            marks.push({
                id: "MRK-" + Date.now(),
                studentId: sid,
                subjectName: document.getElementById("mSubject").value.trim(),
                examType: document.getElementById("mType").value,
                examName: document.getElementById("mName").value.trim(),
                examDate: document.getElementById("mDate").value,
                maxMarks: maxM,
                obtainedMarks: obtM
            });
            ERP.writeStorage(MARKS_KEY, marks);
            ERP.showToast("Exam marks recorded and synced to Student Profile.", "success");
            e.target.reset();
            document.getElementById("mDate").value = ERP.todayKey();
            document.getElementById("mMax").value = "100";
            renderAll();
        });

        var pSearch = document.getElementById("parentSearchInput");
        if (pSearch) pSearch.addEventListener("input", function () { renderParentsTable(ERP.getStudentsSafe()); });

        if (window.ERP && typeof window.ERP.initShell === "function") {
            window.ERP.initShell();
        }

        renderAll();
    });

    window.addEventListener("erp_data_updated", renderAll);
})();
