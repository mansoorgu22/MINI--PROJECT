// ==========================================================
// SMART SCHOOL ERP - COLLEGE LAB STUDENT MANAGEMENT CONTROLLER
// File: student.js
// Central source of student records (localStorage: registeredFaces).
// Handles college lab enrollments, CRUD, unique ID generation,
// Department/Semester/Status filters, biometric status, and CSV export.
// ==========================================================

(function () {
    "use strict";

    var STUDENTS_KEY = (window.ERP && ERP.KEYS.STUDENTS) || "registeredFaces";
    var RECORDS_KEY = (window.ERP && ERP.KEYS.RECORDS) || "faceAttendanceRecords";
    var SIDEBAR_PREF_KEY = "erpSidebarCollapsed";
    var currentPhotoBase64 = "";

    // ---------- DOM Elements ----------
    var form = document.getElementById("studentForm");
    var editIdInput = document.getElementById("editStudentId");
    var idInput = document.getElementById("studentId");
    var generateIdBtn = document.getElementById("generateIdBtn");
    var nameInput = document.getElementById("studentName");
    var dobInput = document.getElementById("dob");
    var genderSelect = document.getElementById("gender");
    var mobileInput = document.getElementById("mobile");
    var emailInput = document.getElementById("email");
    var classInput = document.getElementById("studentClass");       // Department / Branch
    var sectionInput = document.getElementById("studentSection");   // Year / Semester
    var rollInput = document.getElementById("rollNumber");          // Register / Roll No
    var academicYearInput = document.getElementById("academicYear"); // Academic Batch
    var parentNameInput = document.getElementById("parentName");    // Emergency Contact Name
    var parentContactInput = document.getElementById("parentContact"); // Emergency Contact Mobile
    var addressInput = document.getElementById("address");
    var courseSelect = document.getElementById("course");           // Programme / Degree
    var centreSelect = document.getElementById("centre");           // Lab Centre
    var joiningInput = document.getElementById("joiningDate");      // Enrollment Date
    var statusSelect = document.getElementById("studentStatus");    // Status
    var photoInput = document.getElementById("photo");
    var messageEl = document.getElementById("message");
    var formTitle = document.getElementById("formTitle");
    var saveStudentBtn = document.getElementById("saveStudentBtn");

    var tableBody = document.getElementById("studentTable");
    var emptyMessage = document.getElementById("emptyMessage");
    var searchInput = document.getElementById("searchStudent");
    var filterClassSelect = document.getElementById("filterClass");
    var filterSectionSelect = document.getElementById("filterSection");
    var filterStatusSelect = document.getElementById("filterStatus");
    var exportStudentsBtn = document.getElementById("exportStudentsBtn");

    var totalStudentsEl = document.getElementById("totalStudents");
    var presentStudentsEl = document.getElementById("presentStudents");
    var absentStudentsEl = document.getElementById("absentStudents");

    // ---------- Topbar & Shell Helpers ----------
    function setupShellControls() {
        if (window.ERP && typeof window.ERP.initShell === "function") {
            window.ERP.initShell();
        }
        populateCentres();
    }

    function populateCentres() {
        if (!centreSelect) return;
        var centres = (window.ERP && ERP.readStorage) ? ERP.readStorage("erpCentres", []) : [];
        if (centres.length > 0) {
            var curr = centreSelect.value;
            centreSelect.innerHTML = "";
            centres.forEach(function (c) {
                var opt = document.createElement("option");
                opt.value = c.id;
                opt.textContent = c.name;
                centreSelect.appendChild(opt);
            });
            centreSelect.value = curr || centres[0].id;
        }
    }

    // ---------- Photo Upload to Base64 ----------
    if (photoInput) {
        photoInput.addEventListener("change", function () {
            var file = photoInput.files[0];
            if (file) {
                var reader = new FileReader();
                reader.onload = function (e) {
                    currentPhotoBase64 = e.target.result;
                };
                reader.readAsDataURL(file);
            } else {
                currentPhotoBase64 = "";
            }
        });
    }

    // ---------- Auto-Generate Enrollment ID ----------
    function refreshGeneratedId() {
        if (idInput && (!editIdInput || !editIdInput.value)) {
            if (window.ERP && typeof ERP.generateNextStudentId === "function") {
                idInput.value = ERP.generateNextStudentId();
            } else {
                idInput.value = "STU" + (Date.now() % 100000);
            }
        }
    }

    if (generateIdBtn) {
        generateIdBtn.addEventListener("click", function () {
            if (editIdInput && editIdInput.value) {
                if (window.ERP && typeof ERP.showToast === "function") {
                    ERP.showToast("Clear Edit mode first to generate a new Enrollment ID.", "warning");
                }
                return;
            }
            refreshGeneratedId();
        });
    }

    function getStudents() {
        return (window.ERP && ERP.getStudentsSafe) ? ERP.getStudentsSafe() : ERP.readStorage(STUDENTS_KEY, []);
    }

    function getAttendanceRecords() {
        return (window.ERP && typeof ERP.readStorage === "function") ? ERP.readStorage(RECORDS_KEY, []) : [];
    }

    function getRecordStudentId(r) {
        return (window.ERP && ERP.getAttendanceRecordStudentId) ? ERP.getAttendanceRecordStudentId(r) : String(r.studentId || r.id || "").trim();
    }

    // ---------- Dynamic Department & Year/Semester Filters ----------
    function populateFilterDropdowns(students) {
        if (filterClassSelect) {
            var prevClass = filterClassSelect.value;
            var deptMap = {};
            students.forEach(function (s) {
                var dept = String(s.studentClass || s.department || "").trim();
                if (dept) deptMap[dept] = true;
            });
            filterClassSelect.innerHTML = '<option value="">All Departments</option>';
            Object.keys(deptMap).sort().forEach(function (dept) {
                var opt = document.createElement("option");
                opt.value = dept;
                opt.textContent = dept;
                filterClassSelect.appendChild(opt);
            });
            filterClassSelect.value = prevClass;
        }

        if (filterSectionSelect) {
            var prevSec = filterSectionSelect.value;
            var semMap = {};
            students.forEach(function (s) {
                var sem = String(s.section || s.semester || "").trim();
                if (sem) semMap[sem] = true;
            });
            filterSectionSelect.innerHTML = '<option value="">All Years / Semesters</option>';
            Object.keys(semMap).sort().forEach(function (sem) {
                var opt = document.createElement("option");
                opt.value = sem;
                opt.textContent = sem;
                filterSectionSelect.appendChild(opt);
            });
            filterSectionSelect.value = prevSec;
        }
    }

    // ---------- Update Top Stats ----------
    function updateStats(students, records) {
        var today = (window.ERP && ERP.todayKey) ? ERP.todayKey() : new Date().toISOString().slice(0, 10);
        var total = students.length;

        var presentMap = {};
        records.forEach(function (r) {
            var rDate = (window.ERP && ERP.normalizeDate) ? ERP.normalizeDate(r.date || r.canonicalDate || r.attendanceDate || r.timestamp || r.time) : (r.date || "");
            if (rDate === today) {
                var status = String(r.status || "Present").toLowerCase();
                if (status.indexOf("absent") === -1 && status !== "a") {
                    var sId = getRecordStudentId(r).toLowerCase();
                    if (sId) presentMap[sId] = true;
                }
            }
        });

        var presentCount = 0;
        students.forEach(function (s) {
            if (presentMap[String(s.id).toLowerCase()]) {
                presentCount++;
            }
        });

        var absentCount = Math.max(total - presentCount, 0);

        if (totalStudentsEl) totalStudentsEl.textContent = total;
        if (presentStudentsEl) presentStudentsEl.textContent = presentCount;
        if (absentStudentsEl) absentStudentsEl.textContent = absentCount;
    }

    function getFilteredStudents() {
        var students = getStudents();
        var query = (searchInput ? searchInput.value : "").toLowerCase().trim();
        var deptFilter = filterClassSelect ? filterClassSelect.value : "";
        var semFilter = filterSectionSelect ? filterSectionSelect.value : "";
        var statusFilter = filterStatusSelect ? filterStatusSelect.value : "";

        return students.filter(function (s) {
            if (deptFilter && String(s.studentClass || s.department || "").trim() !== deptFilter) return false;
            if (semFilter && String(s.section || s.semester || "").trim() !== semFilter) return false;
            var stuStatus = s.status || "Active";
            if (statusFilter && stuStatus !== statusFilter) return false;

            if (!query) return true;
            var str = [
                s.id, s.name, s.course, s.studentClass, s.department, s.section, s.semester,
                s.rollNumber, s.parentName, s.guardianName, s.parentContact,
                s.centreName, s.centre, s.mobile, s.email, s.address
            ].join(" ").toLowerCase();
            return str.indexOf(query) !== -1;
        });
    }

    // ---------- Render Student Table ----------
    function renderTable() {
        var students = getStudents();
        var records = getAttendanceRecords();
        updateStats(students, records);
        populateFilterDropdowns(students);

        var filtered = getFilteredStudents();
        var today = (window.ERP && ERP.todayKey) ? ERP.todayKey() : new Date().toISOString().slice(0, 10);

        if (!tableBody) return;
        tableBody.innerHTML = "";

        if (filtered.length === 0) {
            if (emptyMessage) emptyMessage.style.display = "block";
            return;
        }

        if (emptyMessage) emptyMessage.style.display = "none";

        filtered.forEach(function (student) {
            var isPresent = records.some(function (r) {
                var rDate = (window.ERP && ERP.normalizeDate) ? ERP.normalizeDate(r.date || r.canonicalDate || r.attendanceDate || r.timestamp || r.time) : (r.date || "");
                var status = String(r.status || "Present").toLowerCase();
                return rDate === today && getRecordStudentId(r).toLowerCase() === String(student.id).toLowerCase() && status.indexOf("absent") === -1;
            });

            var photoSrc = student.photo || "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='40' height='40' viewBox='0 0 24 24' fill='%2394a3b8'><path d='M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z'/></svg>";

            var attendanceBadge = isPresent
                ? '<span class="badge badge-present"><i class="fa-solid fa-circle-check"></i> Present</span>'
                : '<span class="badge badge-absent"><i class="fa-solid fa-circle-xmark"></i> Absent</span>';

            var hasFace = (window.ERP && ERP.hasRegisteredFace) ? ERP.hasRegisteredFace(student) : (student.faceRegistered === true || (Array.isArray(student.descriptor) && student.descriptor.length === 128));
            var faceBadge = hasFace
                ? '<span class="badge badge-present"><i class="fa-solid fa-face-smile"></i> Registered</span>'
                : '<span class="badge badge-warning"><i class="fa-solid fa-clock"></i> Pending</span>';

            var stuStatus = student.status || "Active";
            var stuStatusCls = (stuStatus === "Active") ? "badge-present" : (stuStatus === "On Leave" ? "badge-warning" : "badge-absent");
            var stuStatusBadge = '<span class="badge ' + stuStatusCls + '">' + escapeHTML(stuStatus) + '</span>';

            var progLabel = student.course || "Degree";
            var deptLabel = student.studentClass || student.department || "";
            var semLabel = student.section || student.semester || "-";
            var rollLabel = student.rollNumber || "-";
            var emailLabel = student.email || student.parentContact || "-";
            var contactLabel = student.mobile || "-";
            var profileUrl = "student-profile.html?id=" + encodeURIComponent(student.id);

            var tr = document.createElement("tr");
            tr.innerHTML = [
                '<td><img src="' + photoSrc + '" class="student-photo" alt="' + escapeHTML(student.name) + '"></td>',
                '<td><strong>' + escapeHTML(student.id) + '</strong><br><small style="color:var(--text-muted);">' + escapeHTML(student.joiningDate || "") + '</small></td>',
                '<td><a href="' + profileUrl + '" class="student-name-link" title="Open Student Profile">' + escapeHTML(student.name) + '</a><br><small style="color:var(--text-muted);">' + escapeHTML(emailLabel) + ' · ' + escapeHTML(contactLabel) + '</small></td>',
                '<td><strong>' + escapeHTML(progLabel) + '</strong>' + (deptLabel ? '<br><small style="color:var(--text-secondary);">' + escapeHTML(deptLabel) + '</small>' : '') + '</td>',
                '<td><strong>' + escapeHTML(semLabel) + '</strong><br><small style="color:var(--text-muted);">Roll: ' + escapeHTML(rollLabel) + '</small></td>',
                '<td>' + escapeHTML(student.centreName || student.centre || "Centre 01 – Downtown AI Tech Lab") + '</td>',
                '<td>' + stuStatusBadge + '</td>',
                '<td>' + faceBadge + '</td>',
                '<td>' + attendanceBadge + '</td>',
                '<td>',
                '   <button class="action-btn view-btn" onclick="viewStudentProfile(\'' + escapeHTML(student.id) + '\')" title="View Profile"><i class="fa-solid fa-eye"></i></button>',
                '   <button class="action-btn fee-btn" onclick="openFeeForStudent(\'' + escapeHTML(student.id) + '\')" title="Lab / College Dues"><i class="fa-solid fa-indian-rupee-sign"></i></button>',
                '   <button class="action-btn edit-btn" onclick="editStudent(\'' + escapeHTML(student.id) + '\')" title="Edit Enrollment"><i class="fa-solid fa-pen-to-square"></i></button>',
                '   <button class="action-btn delete-btn" onclick="deleteStudent(\'' + escapeHTML(student.id) + '\')" title="Remove Record"><i class="fa-solid fa-trash"></i></button>',
                '</td>'
            ].join("");

            tableBody.appendChild(tr);
        });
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

    // ---------- Form Submit: Add or Edit Student ----------
    if (form) {
        form.addEventListener("submit", async function (e) {
            e.preventDefault();

            if (window.ERP && !ERP.hasPermission("manage_students") && !ERP.hasPermission("*")) {
                if (typeof ERP.showToast === "function") {
                    ERP.showToast("Permission denied for your active role.", "danger");
                }
                return;
            }

            var editId = editIdInput ? editIdInput.value.trim() : "";
            var id = idInput ? idInput.value.trim() : "";
            var name = nameInput ? nameInput.value.trim() : "";
            var studentClass = classInput ? classInput.value.trim() : "";       // Department
            var section = sectionInput ? sectionInput.value.trim() : "";         // Year / Semester
            var rollNumber = rollInput ? rollInput.value.trim() : "";            // Roll / Reg No
            var classSection = (studentClass && section) ? (studentClass + " – " + section) : (studentClass || section || "");
            var dob = dobInput ? dobInput.value : "";
            var gender = genderSelect ? genderSelect.value : "";
            var mobile = mobileInput ? mobileInput.value.trim() : "";
            var email = emailInput ? emailInput.value.trim() : "";
            var parentName = parentNameInput ? parentNameInput.value.trim() : "";     // Emergency Contact
            var parentContact = parentContactInput ? parentContactInput.value.trim() : ""; // Emergency Mobile
            var address = addressInput ? addressInput.value.trim() : "";
            var academicYear = academicYearInput ? academicYearInput.value.trim() : "2024-2028";
            var course = courseSelect ? courseSelect.value : "";                 // Programme / Degree
            var centreId = centreSelect ? centreSelect.value : "C001";
            var centreName = (centreSelect && centreSelect.selectedIndex >= 0)
                ? centreSelect.options[centreSelect.selectedIndex].text
                : "Centre 01 – Downtown AI Tech Lab";
            var joining = joiningInput ? joiningInput.value : ((window.ERP && ERP.todayKey) ? ERP.todayKey() : new Date().toISOString().slice(0, 10));
            var status = statusSelect ? statusSelect.value : "Active";

            if (!name) {
                showMessage("Student Full Name is required.", "red");
                if (nameInput) nameInput.focus();
                return;
            }

            if (!studentClass) {
                showMessage("Department / Branch is required.", "red");
                if (classInput) classInput.focus();
                return;
            }

            // Auto-generate or resolve unique Enrollment ID if empty / not provided in DOM
            if (!id) {
                if (editId) {
                    id = editId;
                } else if (window.ERP && typeof ERP.generateNextStudentId === "function") {
                    id = ERP.generateNextStudentId();
                } else {
                    id = "STU" + (Date.now() % 100000);
                }
            }

            var btn = saveStudentBtn || document.getElementById("saveStudentBtn");
            var origHtml = btn ? btn.innerHTML : "";
            if (btn) {
                btn.disabled = true;
                btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> ' + (editId ? "Updating..." : "Saving Enrollment...");
            }

            var students = getStudents();

            try {
                if (editId) {
                    var duplicateOnEdit = students.some(function (s) {
                        return String(s.id).toLowerCase() === id.toLowerCase() &&
                               String(s.id).toLowerCase() !== editId.toLowerCase();
                    });
                    if (duplicateOnEdit) {
                        showMessage("A student with ID '" + id + "' already exists!", "red");
                        if (btn) {
                            btn.disabled = false;
                            btn.innerHTML = origHtml;
                        }
                        return;
                    }

                    var idx = students.findIndex(function (s) { return String(s.id).toLowerCase() === editId.toLowerCase(); });
                    var existing = (idx !== -1) ? Object.assign({}, students[idx]) : { id: editId };
                    existing.id = id;
                    existing.name = name;
                    existing.studentClass = studentClass;
                    existing.department = studentClass;
                    existing.section = section;
                    existing.semester = section;
                    existing.rollNumber = rollNumber;
                    existing.classSection = classSection || existing.classSection;
                    existing.dob = dob;
                    existing.gender = gender;
                    existing.mobile = mobile;
                    existing.email = email;
                    existing.parentName = parentName;
                    existing.guardianName = parentName || existing.guardianName;
                    if (!existing.fatherName && parentName) existing.fatherName = parentName;
                    existing.parentContact = parentContact;
                    existing.address = address;
                    existing.parentAddress = address;
                    existing.academicYear = academicYear;
                    existing.course = course;
                    existing.programme = course;
                    existing.centreId = centreId;
                    existing.centreName = centreName;
                    existing.joiningDate = joining;
                    existing.admissionDate = existing.admissionDate || joining;
                    existing.status = status;
                    if (currentPhotoBase64) {
                        existing.photo = currentPhotoBase64;
                    }
                    existing.faceRegistered = (window.ERP && ERP.hasRegisteredFace) ? ERP.hasRegisteredFace(existing) : (existing.faceRegistered || false);

                    // Update via MongoDB API
                    if (window.ERP && ERP.api) {
                        await ERP.api.put("/students/" + encodeURIComponent(editId), existing);
                    }

                    if (idx !== -1) {
                        students[idx] = existing;
                    } else {
                        students.push(existing);
                    }

                    ERP.writeStorage(STUDENTS_KEY, students);
                    showMessage("Student " + name + " updated successfully!", "green");
                    if (typeof ERP.showToast === "function") ERP.showToast("Student " + name + " updated successfully.", "success");
                } else {
                    // Check if ID is taken; if auto-generated, bump to next unique ID
                    if (students.some(function (s) { return String(s.id).toLowerCase() === id.toLowerCase(); })) {
                        if (window.ERP && typeof ERP.generateNextStudentId === "function") {
                            id = ERP.generateNextStudentId();
                        } else {
                            id = "STU" + (Date.now() % 100000);
                        }
                        if (idInput) idInput.value = id;
                    }

                    var newStudent = {
                        id: id,
                        admissionNumber: "ADM-" + id.toUpperCase(),
                        name: name,
                        studentClass: studentClass,
                        department: studentClass,
                        section: section,
                        semester: section,
                        rollNumber: rollNumber,
                        classSection: classSection,
                        dob: dob,
                        gender: gender,
                        mobile: mobile,
                        email: email,
                        parentName: parentName,
                        fatherName: parentName,
                        guardianName: parentName,
                        parentContact: parentContact,
                        address: address,
                        parentAddress: address,
                        academicYear: academicYear,
                        course: course,
                        programme: course,
                        centreId: centreId,
                        centreName: centreName,
                        joiningDate: joining,
                        admissionDate: joining,
                        status: status,
                        photo: currentPhotoBase64 || "",
                        faceRegistered: false,
                        registeredAt: new Date().toISOString()
                    };

                    // Direct POST to create in MongoDB immediately
                    if (window.ERP && ERP.api) {
                        var res = await ERP.api.post("/students", newStudent);
                        if (res && res.data) {
                            newStudent = Object.assign({}, newStudent, res.data);
                        }
                    }

                    students.push(newStudent);
                    ERP.writeStorage(STUDENTS_KEY, students);

                    showMessage("Student " + name + " enrolled successfully!", "green");
                    if (typeof ERP.showToast === "function") ERP.showToast("Student " + name + " enrolled successfully.", "success");

                    if (window.ERP && typeof ERP.addNotification === "function") {
                        ERP.addNotification({
                            title: "New Student Enrolled",
                            message: name + " (" + id + ") enrolled in " + (course || studentClass) + " (" + section + ") at " + centreName + ".",
                            category: "system",
                            severity: "info"
                        });
                    }
                }

                resetForm();
                renderTable();
                window.dispatchEvent(new Event("erp_data_updated"));
            } catch (err) {
                console.error("[Student Save Error]", err);
                var errMsg = (err && (err.message || err.error)) || "Failed to save student record to database.";
                showMessage(errMsg, "red");
                if (typeof ERP.showToast === "function") ERP.showToast(errMsg, "danger");
            } finally {
                if (btn) {
                    btn.disabled = false;
                    btn.innerHTML = (editIdInput && editIdInput.value) ? '<i class="fa-solid fa-pen-to-square"></i> Update Student' : '<i class="fa-solid fa-floppy-disk"></i> Save Enrollment';
                }
            }
        });
    }

    // ---------- Navigation & Action Helpers ----------
    window.viewStudentProfile = function (id) {
        window.location.href = "student-profile.html?id=" + encodeURIComponent(id);
    };

    window.openFeeForStudent = function (id) {
        window.location.href = "fees.html?id=" + encodeURIComponent(id);
    };

    window.editStudent = function (id) {
        var students = getStudents();
        var student = students.find(function (s) { return String(s.id).toLowerCase() === id.toLowerCase(); });
        if (!student) return;

        if (editIdInput) editIdInput.value = student.id;
        if (idInput) {
            idInput.value = student.id;
            idInput.readOnly = true;
        }
        if (nameInput) nameInput.value = student.name || "";
        if (classInput) classInput.value = student.studentClass || student.department || "";
        if (sectionInput) sectionInput.value = student.section || student.semester || "";
        if (rollInput) rollInput.value = student.rollNumber || "";
        if (academicYearInput) academicYearInput.value = student.academicYear || "2024-2028";
        if (parentNameInput) parentNameInput.value = student.parentName || student.guardianName || student.fatherName || "";
        if (parentContactInput) parentContactInput.value = student.parentContact || "";
        if (addressInput) addressInput.value = student.address || "";
        if (statusSelect) statusSelect.value = student.status || "Active";
        if (dobInput) dobInput.value = student.dob || "";
        if (genderSelect) genderSelect.value = student.gender || "Male";
        if (mobileInput) mobileInput.value = student.mobile || "";
        if (emailInput) emailInput.value = student.email || "";
        if (courseSelect) courseSelect.value = student.course || student.programme || "";
        if (centreSelect && student.centreId) centreSelect.value = student.centreId;
        if (joiningInput) joiningInput.value = student.joiningDate || ((window.ERP && ERP.todayKey) ? ERP.todayKey() : new Date().toISOString().slice(0, 10));
        currentPhotoBase64 = student.photo || "";

        if (formTitle) formTitle.textContent = "Edit Student: " + (student.name || "") + " (" + student.id + ")";
        var btn = saveStudentBtn || document.getElementById("saveStudentBtn");
        if (btn) btn.innerHTML = '<i class="fa-solid fa-pen-to-square"></i> Update Student';
        var mc = document.querySelector(".main-content");
        if (mc) mc.scrollTo({ top: 0, behavior: "smooth" });
        window.scrollTo({ top: 0, behavior: "smooth" });
    };

    window.deleteStudent = async function (id) {
        if (!confirm("Are you sure you want to delete student ID: " + id + "? This will also remove any linked face biometric registration.")) return;

        var students = getStudents();
        var studentToDelete = students.find(function (s) { return String(s.id).toLowerCase() === id.toLowerCase(); });
        var filtered = students.filter(function (s) { return String(s.id).toLowerCase() !== id.toLowerCase(); });

        // Update local student storage immediately
        ERP.writeStorage(STUDENTS_KEY, filtered);

        // Delete permanently from MongoDB database
        if (window.ERP && ERP.api) {
            try {
                await ERP.api.delete("/students/" + encodeURIComponent(id));
            } catch (err) {
                console.warn("[Student Delete] API delete failed:", err && err.message);
            }
        }

        // Clean up linked local attendance records
        try {
            var records = ERP.readStorage(RECORDS_KEY, []);
            var cleanRecords = records.filter(function (r) {
                var rSid = (window.ERP && ERP.getAttendanceRecordStudentId) ? ERP.getAttendanceRecordStudentId(r) : (r.studentId || r.id || "");
                return String(rSid).toLowerCase() !== String(id).toLowerCase();
            });
            if (cleanRecords.length !== records.length) {
                ERP.writeStorage(RECORDS_KEY, cleanRecords);
            }
        } catch (e) {}

        if (typeof ERP.showToast === "function") ERP.showToast("Student " + id + " removed.", "danger");

        if (studentToDelete && window.ERP && typeof ERP.addNotification === "function") {
            ERP.addNotification({
                title: "Student Record Removed",
                message: studentToDelete.name + " (" + id + ") was removed from the college lab registry.",
                category: "system",
                severity: "warning"
            });
        }

        renderTable();
        window.dispatchEvent(new Event("erp_data_updated"));
    };

    function resetForm() {
        if (form) form.reset();
        if (editIdInput) editIdInput.value = "";
        if (idInput) idInput.readOnly = false;
        currentPhotoBase64 = "";
        if (formTitle) formTitle.textContent = "Enrol New Student (College / Lab)";
        var btn = saveStudentBtn || document.getElementById("saveStudentBtn");
        if (btn) btn.innerHTML = '<i class="fa-solid fa-floppy-disk"></i> Save Enrollment';
        if (joiningInput) joiningInput.value = (window.ERP && ERP.todayKey) ? ERP.todayKey() : new Date().toISOString().slice(0, 10);
        if (academicYearInput) academicYearInput.value = "2024-2028";
        if (statusSelect) statusSelect.value = "Active";
        refreshGeneratedId();
    }

    var resetBtn = document.getElementById("resetBtn");
    if (resetBtn) resetBtn.addEventListener("click", resetForm);

    function showMessage(text, color) {
        if (messageEl) {
            messageEl.style.color = color;
            messageEl.textContent = text;
            setTimeout(function () {
                if (messageEl.textContent === text) messageEl.textContent = "";
            }, 4500);
        }
    }

    // ---------- Export CSV ----------
    if (exportStudentsBtn) {
        exportStudentsBtn.addEventListener("click", function () {
            var filtered = getFilteredStudents();
            if (filtered.length === 0) {
                if (typeof ERP.showToast === "function") ERP.showToast("No students to export.", "warning");
                return;
            }
            var headers = ["Enrollment ID", "Full Name", "Programme", "Department", "Year / Semester", "Roll No", "Academic Batch", "Email", "Mobile", "Emergency Contact", "Emergency Phone", "Address", "Lab Centre", "Status", "Face Registered", "Enrollment Date"];
            var rows = filtered.map(function (s) {
                return [
                    s.id, s.name, s.course || s.programme || "", s.studentClass || s.department || "", s.section || s.semester || "", s.rollNumber || "",
                    s.academicYear || "", s.email || "", s.mobile || "",
                    s.parentName || s.guardianName || "", s.parentContact || "", s.address || "", s.centreName || "", s.status || "Active",
                    (window.ERP && ERP.hasRegisteredFace) ? (ERP.hasRegisteredFace(s) ? "Yes" : "No") : (s.faceRegistered ? "Yes" : "No"),
                    s.joiningDate || ""
                ];
            });
            ERP.exportToCSV("college-lab-students-" + ((window.ERP && ERP.todayKey) ? ERP.todayKey() : new Date().toISOString().slice(0, 10)) + ".csv", headers, rows);
            if (typeof ERP.showToast === "function") ERP.showToast("College lab directory exported to CSV.", "success");
        });
    }

    // ---------- Search & Filter Listeners ----------
    if (searchInput) searchInput.addEventListener("input", renderTable);
    if (filterClassSelect) filterClassSelect.addEventListener("change", renderTable);
    if (filterSectionSelect) filterSectionSelect.addEventListener("change", renderTable);
    if (filterStatusSelect) filterStatusSelect.addEventListener("change", renderTable);

    // ---------- Initialize ----------
    async function init() {
        setupShellControls();
        if (joiningInput && !joiningInput.value) {
            joiningInput.value = (window.ERP && ERP.todayKey) ? ERP.todayKey() : new Date().toISOString().slice(0, 10);
        }
        if (academicYearInput && !academicYearInput.value) {
            academicYearInput.value = "2024-2028";
        }
        refreshGeneratedId();
        renderTable();

        // Direct fetch from MongoDB to ensure table is immediately populated with authoritative data
        if (window.ERP && ERP.api) {
            try {
                var res = await ERP.api.get("/students");
                if (res && Array.isArray(res.data)) {
                    localStorage.setItem(STUDENTS_KEY, JSON.stringify(res.data));
                    renderTable();
                }
            } catch (err) {
                console.warn("[Student Init] MongoDB fetch error:", err);
            }
        }
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", init);
    } else {
        init();
    }

    window.addEventListener("erp_data_updated", function () {
        populateCentres();
        renderTable();
    });
})();
