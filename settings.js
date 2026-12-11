// ==========================================================
// AI TRAINING CENTRE MONITOR - SETTINGS, PROFILE & USER MGMT
// File: settings.js
// ==========================================================

(function () {
    "use strict";

    var ROLE_LABELS = {
        "Super Admin": ["Full System Governance (*)", "User & Role Management", "Student CRUD & Biometrics", "Fees & Financial Controls", "Academics & Attendance", "Infrastructure & Backups"],
        "Admin": ["All Modules (*)", "Create & Manage Users", "Student CRUD & Face IDs", "Fee Assignment & Collection", "Faculty & Timetable Admin", "Reports & System Backup"],
        "Principal": ["View All Dashboards", "Manage Students", "Manage Attendance", "Manage Academics", "Infrastructure Compliance", "View Fees & Reports"],
        "Accountant": ["Fee Assignment & Collection", "Fee Receipt Generation", "Verify Student IDs", "View Student Profiles", "Export Financial Reports"],
        "Faculty": ["Mark Attendance", "View Attendance History", "Manage Academics & Batches", "Record Marks", "View Student Profiles"],
        "Trainer": ["Mark Attendance & Face Terminal", "View Attendance History", "Manage Classes", "Record Marks", "View Student Profiles"],
        "Teacher": ["Mark Manual Attendance", "View Attendance History", "Record Exam Marks", "View Student Profiles", "View Reports"],
        "Auditor": ["Read-Only Dashboard", "View Infrastructure", "View Live Monitoring", "Inspect Audit & Financial Reports"]
    };

    var allUsersCache = [];
    var resetTargetUser = null;

    function escapeHtml(str) {
        return String(str == null ? "" : str)
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#39;");
    }

    function renderRolePermissions(role) {
        var box = document.getElementById("rolePermissionsPreview");
        if (!box) return;
        var list = ROLE_LABELS[role] || [];
        box.innerHTML = list.map(function (p) {
            return '<span class="perm-pill">' + escapeHtml(p) + "</span>";
        }).join("");
    }

    function renderIntegrityStats() {
        var box = document.getElementById("integrityReportBox");
        if (!box) return;

        var students = ERP.getStudentsSafe();
        var attendance = ERP.readStorage(ERP.KEYS.RECORDS, []);
        var fees = ERP.getFeeRecordsSafe();
        var teachers = ERP.readStorage(ERP.KEYS.TEACHERS, []);
        var marks = ERP.readStorage(ERP.KEYS.MARKS, []);

        var items = [
            { label: "Central Students", val: students.length },
            { label: "Attendance Logs", val: attendance.length },
            { label: "Fee Accounts", val: fees.length },
            { label: "Faculty Records", val: teachers.length },
            { label: "Exam Marks", val: marks.length }
        ];

        box.innerHTML = items.map(function (item) {
            return '<div style="padding:14px; border-radius:10px; border:1px solid var(--erp-border); background:var(--erp-surface-muted); text-align:center;">' +
                '<strong style="display:block; font-size:20px; color:var(--erp-navy-800);">' + item.val + "</strong>" +
                '<span style="font-size:11.5px; color:var(--erp-slate-500);">' + item.label + "</span>" +
            "</div>";
        }).join("");
    }

    function populateVerifiedUserUI() {
        var user = ERP.getCurrentUser();
        if (!user || !user.authenticated) return;

        var nameBanner = document.getElementById("verifiedIdentityName");
        var metaBanner = document.getElementById("verifiedIdentityMeta");
        var roleBadge = document.getElementById("verifiedRoleBadge");
        if (nameBanner) nameBanner.textContent = user.name || user.username;
        if (metaBanner) metaBanner.textContent = "Username: " + user.username + (user.userId ? (" · " + user.userId) : "");
        if (roleBadge) roleBadge.innerHTML = '<i class="fa-solid fa-shield-halved"></i> ' + escapeHtml(user.role);

        var nameIn = document.getElementById("setUserName");
        var roleIn = document.getElementById("setUserRole");
        var emailIn = document.getElementById("setUserEmail");
        var phoneIn = document.getElementById("setUserPhone");
        if (nameIn) nameIn.value = user.name || "";
        if (roleIn) roleIn.value = user.role || "";
        if (emailIn) emailIn.value = user.email || "";
        if (phoneIn) phoneIn.value = user.phone || "";

        renderRolePermissions(user.role);

        // Allow Super Admin option inside modal only if current user is Super Admin
        var uaRole = document.getElementById("uaRole");
        if (uaRole) {
            var hasSuper = Boolean(uaRole.querySelector('option[value="Super Admin"]'));
            if (user.role === "Super Admin" && !hasSuper) {
                var opt = document.createElement("option");
                opt.value = "Super Admin";
                opt.textContent = "Super Admin";
                uaRole.insertBefore(opt, uaRole.firstChild);
            }
        }
    }

    // ---------- Admin User Accounts Management ----------
    async function loadUserAccounts() {
        var tbody = document.getElementById("usersTableBody");
        if (!tbody) return;
        try {
            var res = await ERP.api.get("/auth/users");
            allUsersCache = (res && Array.isArray(res.data)) ? res.data : [];
            renderUsersTable();
        } catch (err) {
            tbody.innerHTML = '<tr><td colspan="7" style="text-align:center; color:#dc2626; padding:16px;">' + escapeHtml(err.message || "Unable to load users.") + "</td></tr>";
        }
    }

    function renderUsersTable() {
        var tbody = document.getElementById("usersTableBody");
        if (!tbody) return;
        var filterRole = (document.getElementById("filterUserRole") && document.getElementById("filterUserRole").value) || "All";
        var currentUser = ERP.getCurrentUser();

        var filtered = allUsersCache.filter(function (u) {
            return filterRole === "All" || u.role === filterRole;
        });

        if (filtered.length === 0) {
            tbody.innerHTML = '<tr><td colspan="7" style="text-align:center; color:var(--erp-slate-500); padding:18px;">No matching user accounts found in MongoDB.</td></tr>';
            return;
        }

        tbody.innerHTML = filtered.map(function (u) {
            var uid = String(u._id || u.id || "");
            var isSelf = currentUser && currentUser.id && uid === currentUser.id;
            var status = u.status || (u.active ? "Active" : "Inactive");
            var statusCls = status.toLowerCase();
            var lastLoginStr = u.lastLogin ? new Date(u.lastLogin).toLocaleString() : "Never";
            var selfBadge = isSelf ? ' <span style="font-size:10.5px; color:#2563eb; font-weight:700;">(You)</span>' : "";
            var disableProtected = isSelf || (u.role === "Super Admin" && currentUser.role !== "Super Admin");

            return "<tr>" +
                "<td><strong>" + escapeHtml(u.userId || "—") + "</strong></td>" +
                "<td><div style=\"font-weight:600; color:var(--erp-navy-800);\">" + escapeHtml(u.name) + selfBadge + "</div>" +
                "<div style=\"font-size:11.5px; color:var(--erp-slate-500);\">@" + escapeHtml(u.username) + "</div></td>" +
                "<td><div>" + escapeHtml(u.email || "—") + "</div><div style=\"font-size:11.5px; color:var(--erp-slate-500);\">" + escapeHtml(u.phone || "") + "</div></td>" +
                '<td><span class="role-pill">' + escapeHtml(u.role) + "</span></td>" +
                '<td><span class="status-badge ' + escapeHtml(statusCls) + '">' + escapeHtml(status) + "</span></td>" +
                '<td style="font-size:12px; color:var(--erp-slate-500);">' + escapeHtml(lastLoginStr) + "</td>" +
                "<td><div class=\"action-btn-group\">" +
                    '<button type="button" class="btn btn-outline btn-xs ua-edit-btn" data-id="' + escapeHtml(uid) + '"><i class="fa-solid fa-pen"></i> Edit</button>' +
                    '<button type="button" class="btn btn-outline btn-xs ua-reset-btn" data-id="' + escapeHtml(uid) + '"><i class="fa-solid fa-key"></i> Reset</button>' +
                    (!disableProtected
                        ? '<button type="button" class="btn btn-outline btn-xs ua-toggle-btn" data-id="' + escapeHtml(uid) + '">' + (status === "Active" ? "Deactivate" : "Activate") + "</button>"
                        : "") +
                    (!disableProtected
                        ? '<button type="button" class="btn btn-outline btn-xs ua-delete-btn" data-id="' + escapeHtml(uid) + '" style="color:#dc2626; border-color:#fecaca;"><i class="fa-solid fa-trash"></i></button>'
                        : "") +
                "</div></td>" +
            "</tr>";
        }).join("");
    }

    function openUserModal(userObj) {
        var modal = document.getElementById("userAccountModal");
        var form = document.getElementById("userAccountForm");
        var title = document.getElementById("userModalTitle");
        var passRow = document.getElementById("uaPasswordRow");
        var passInput = document.getElementById("uaPassword");
        var usernameInput = document.getElementById("uaUsername");

        if (!modal || !form) return;
        form.reset();

        if (userObj) {
            document.getElementById("uaUserId").value = String(userObj._id || userObj.id || "");
            document.getElementById("uaName").value = userObj.name || "";
            usernameInput.value = userObj.username || "";
            usernameInput.readOnly = true;
            document.getElementById("uaEmail").value = userObj.email || "";
            document.getElementById("uaPhone").value = userObj.phone || "";
            document.getElementById("uaRole").value = userObj.role || "Teacher";
            document.getElementById("uaStatus").value = userObj.status || (userObj.active ? "Active" : "Inactive");
            if (passRow) passRow.style.display = "none";
            if (passInput) passInput.required = false;
            if (title) title.innerHTML = '<i class="fa-solid fa-user-pen"></i> Edit User Account';
        } else {
            document.getElementById("uaUserId").value = "";
            usernameInput.readOnly = false;
            document.getElementById("uaRole").value = "Teacher";
            document.getElementById("uaStatus").value = "Active";
            if (passRow) passRow.style.display = "block";
            if (passInput) passInput.required = true;
            if (title) title.innerHTML = '<i class="fa-solid fa-user-plus"></i> Create User Account';
        }

        modal.hidden = false;
    }

    function closeUserModal() {
        var modal = document.getElementById("userAccountModal");
        if (modal) modal.hidden = true;
    }

    function openResetModal(userObj) {
        resetTargetUser = userObj;
        var modal = document.getElementById("adminResetModal");
        var lbl = document.getElementById("resetModalUserLabel");
        var directForm = document.getElementById("adminDirectResetForm");
        if (!modal || !userObj) return;
        if (lbl) lbl.textContent = "Target User: " + userObj.name + " (@" + userObj.username + " · " + userObj.role + ")";
        if (directForm) directForm.reset();
        modal.hidden = false;
    }

    function closeResetModal() {
        var modal = document.getElementById("adminResetModal");
        if (modal) modal.hidden = true;
        resetTargetUser = null;
    }

    // ---------- Admin SMTP Email Config Management ----------
    async function loadEmailConfig() {
        var badge = document.getElementById("smtpStatusBadge");
        try {
            var res = await ERP.api.get("/settings/email-config");
            var d = res && res.data;
            if (!d) return;

            var hostIn = document.getElementById("smtpHostInput");
            var portIn = document.getElementById("smtpPortInput");
            var secSel = document.getElementById("smtpSecureSelect");
            var userIn = document.getElementById("smtpUserInput");
            var passIn = document.getElementById("smtpPassInput");
            var fromIn = document.getElementById("smtpFromInput");

            if (hostIn) hostIn.value = d.smtpHost || "";
            if (portIn) portIn.value = d.smtpPort || 587;
            if (secSel) secSel.value = d.smtpSecure ? "true" : "false";
            if (userIn) userIn.value = d.smtpUser || "";
            if (fromIn) fromIn.value = d.smtpFrom || "";
            if (passIn) {
                passIn.value = "";
                passIn.placeholder = d.hasPassword
                    ? "Password saved securely (leave blank to keep)"
                    : "16-char Google App Password (encrypted at rest)";
            }
            if (badge) {
                if (d.configured) {
                    badge.className = "status-badge active";
                    badge.textContent = d.source === "env" ? "Configured (.env)" : "Configured (MongoDB)";
                } else {
                    badge.className = "status-badge inactive";
                    badge.textContent = "Not Configured";
                }
            }
        } catch (err) {
            if (badge) {
                badge.className = "status-badge inactive";
                badge.textContent = "Status Unavailable";
            }
        }
    }

    document.addEventListener("DOMContentLoaded", function () {
        var s = ERP.getSchoolSettings();
        document.getElementById("setSchoolName").value = s.schoolName || "";
        document.getElementById("setTagline").value = s.schoolTagline || "";
        document.getElementById("setAddress").value = s.schoolAddress || "";
        document.getElementById("setPhone").value = s.schoolPhone || "";
        document.getElementById("setEmail").value = s.schoolEmail || "";
        document.getElementById("setAcademicYear").value = s.academicYear || "";
        document.getElementById("setReceiptPrefix").value = s.receiptPrefix || "REC";

        populateVerifiedUserUI();
        renderIntegrityStats();

        window.addEventListener("erp_session_verified", function () {
            populateVerifiedUserUI();
            loadUserAccounts();
            loadEmailConfig();
        });

        window.addEventListener("erp_data_updated", function () {
            renderIntegrityStats();
        });

        // If already verified before DOMContentLoaded resolved
        if (ERP.getCurrentUser().authenticated) {
            loadUserAccounts();
            loadEmailConfig();
        }

        // Centre Settings Form
        document.getElementById("schoolSettingsForm").addEventListener("submit", function (e) {
            e.preventDefault();
            ERP.saveSchoolSettings({
                schoolName: document.getElementById("setSchoolName").value.trim(),
                schoolTagline: document.getElementById("setTagline").value.trim(),
                schoolAddress: document.getElementById("setAddress").value.trim(),
                schoolPhone: document.getElementById("setPhone").value.trim(),
                schoolEmail: document.getElementById("setEmail").value.trim(),
                academicYear: document.getElementById("setAcademicYear").value.trim(),
                receiptPrefix: document.getElementById("setReceiptPrefix").value.trim() || "REC"
            });
            ERP.showToast("Centre settings saved successfully.", "success");
        });

        // Self-service Profile Update (never sends or alters role!)
        document.getElementById("userProfileForm").addEventListener("submit", async function (e) {
            e.preventDefault();
            try {
                var res = await ERP.api.put("/auth/profile", {
                    name: document.getElementById("setUserName").value.trim(),
                    email: document.getElementById("setUserEmail").value.trim(),
                    phone: document.getElementById("setUserPhone").value.trim()
                });
                if (res && res.user) {
                    ERP.setVerifiedUser(res);
                    populateVerifiedUserUI();
                    loadUserAccounts();
                    ERP.showToast(res.message || "Profile updated.", "success");
                }
            } catch (err) {
                ERP.showToast(err.message || "Failed to update profile.", "danger");
            }
        });

        // Self-service Change Password
        var changePwForm = document.getElementById("changePasswordForm");
        if (changePwForm) {
            changePwForm.addEventListener("submit", async function (e) {
                e.preventDefault();
                var currentPassword = document.getElementById("currentPasswordInput").value;
                var newPassword = document.getElementById("newPasswordInput").value;
                var confirmPassword = document.getElementById("confirmNewPasswordInput").value;

                if (newPassword !== confirmPassword) {
                    ERP.showToast("New password and confirmation do not match.", "warning");
                    return;
                }
                try {
                    var res = await ERP.api.post("/auth/change-password", {
                        currentPassword: currentPassword,
                        newPassword: newPassword
                    });
                    changePwForm.reset();
                    ERP.showToast((res && res.message) || "Password changed successfully.", "success");
                } catch (err) {
                    ERP.showToast(err.message || "Failed to update password.", "danger");
                }
            });
        }

        // User Management Event Bindings
        var openCreateBtn = document.getElementById("openCreateUserModalBtn");
        var closeModalBtn = document.getElementById("closeUserModalBtn");
        var cancelModalBtn = document.getElementById("cancelUserModalBtn");
        var refreshUsersBtn = document.getElementById("refreshUsersBtn");
        var filterRoleSelect = document.getElementById("filterUserRole");

        if (openCreateBtn) openCreateBtn.addEventListener("click", function () { openUserModal(null); });
        if (closeModalBtn) closeModalBtn.addEventListener("click", closeUserModal);
        if (cancelModalBtn) cancelModalBtn.addEventListener("click", closeUserModal);
        if (refreshUsersBtn) refreshUsersBtn.addEventListener("click", loadUserAccounts);
        if (filterRoleSelect) filterRoleSelect.addEventListener("change", renderUsersTable);

        var closeResetBtn = document.getElementById("closeResetModalBtn");
        var cancelResetBtn = document.getElementById("cancelResetModalBtn");
        if (closeResetBtn) closeResetBtn.addEventListener("click", closeResetModal);
        if (cancelResetBtn) cancelResetBtn.addEventListener("click", closeResetModal);

        // Save Create/Edit User Form
        var uaForm = document.getElementById("userAccountForm");
        if (uaForm) {
            uaForm.addEventListener("submit", async function (e) {
                e.preventDefault();
                var editId = document.getElementById("uaUserId").value.trim();
                var payload = {
                    name: document.getElementById("uaName").value.trim(),
                    username: document.getElementById("uaUsername").value.trim(),
                    email: document.getElementById("uaEmail").value.trim(),
                    phone: document.getElementById("uaPhone").value.trim(),
                    role: document.getElementById("uaRole").value,
                    status: document.getElementById("uaStatus").value
                };
                if (!editId) {
                    payload.password = document.getElementById("uaPassword").value;
                }

                try {
                    var res = editId
                        ? await ERP.api.put("/auth/users/" + encodeURIComponent(editId), payload)
                        : await ERP.api.post("/auth/users", payload);
                    closeUserModal();
                    await loadUserAccounts();
                    ERP.showToast((res && res.message) || "User account saved.", "success");
                } catch (err) {
                    ERP.showToast(err.message || "Failed to save user.", "danger");
                }
            });
        }

        // Table Row Actions Delegation
        var usersTbody = document.getElementById("usersTableBody");
        if (usersTbody) {
            usersTbody.addEventListener("click", async function (e) {
                var btn = e.target.closest("button[data-id]");
                if (!btn) return;
                var id = btn.getAttribute("data-id");
                var target = allUsersCache.find(function (u) { return String(u._id || u.id) === id; });
                if (!target) return;

                if (btn.classList.contains("ua-edit-btn")) {
                    openUserModal(target);
                } else if (btn.classList.contains("ua-reset-btn")) {
                    openResetModal(target);
                } else if (btn.classList.contains("ua-toggle-btn")) {
                    var nextActive = !(target.status === "Active" && target.active !== false);
                    try {
                        var res = await ERP.api.patch("/auth/users/" + encodeURIComponent(id) + "/status", {
                            active: nextActive,
                            status: nextActive ? "Active" : "Inactive"
                        });
                        await loadUserAccounts();
                        ERP.showToast((res && res.message) || "Status updated.", "success");
                    } catch (err) {
                        ERP.showToast(err.message || "Status update failed.", "danger");
                    }
                } else if (btn.classList.contains("ua-delete-btn")) {
                    if (!window.confirm("Delete user account '" + target.username + "' permanently from MongoDB?")) return;
                    try {
                        var delRes = await ERP.api.delete("/auth/users/" + encodeURIComponent(id));
                        await loadUserAccounts();
                        ERP.showToast((delRes && delRes.message) || "User deleted.", "success");
                    } catch (err) {
                        ERP.showToast(err.message || "Delete failed.", "danger");
                    }
                }
            });
        }

        var directResetForm = document.getElementById("adminDirectResetForm");
        if (directResetForm) {
            directResetForm.addEventListener("submit", async function (e) {
                e.preventDefault();
                if (!resetTargetUser) return;
                var uid = String(resetTargetUser._id || resetTargetUser.id);
                var newPassword = document.getElementById("adminDirectNewPassword").value;
                try {
                    var res = await ERP.api.post("/auth/users/" + encodeURIComponent(uid) + "/reset-password", {
                        newPassword: newPassword
                    });
                    closeResetModal();
                    await loadUserAccounts();
                    ERP.showToast((res && res.message) || "Password reset complete.", "success");
                } catch (err) {
                    ERP.showToast(err.message || "Failed to reset password.", "danger");
                }
            });
        }

        var smtpPresetBtn = document.getElementById("presetGmailSmtpBtn");
        if (smtpPresetBtn) {
            smtpPresetBtn.addEventListener("click", function () {
                document.getElementById("smtpHostInput").value = "smtp.gmail.com";
                document.getElementById("smtpPortInput").value = "587";
                document.getElementById("smtpSecureSelect").value = "false";
                ERP.showToast("Applied Gmail SMTP preset (smtp.gmail.com:587 STARTTLS). Enter your Gmail address and 16-char App Password.", "info");
            });
        }

        var smtpForm = document.getElementById("smtpConfigForm");
        if (smtpForm) {
            smtpForm.addEventListener("submit", async function (e) {
                e.preventDefault();
                var btn = document.getElementById("saveSmtpConfigBtn");
                if (btn) btn.disabled = true;
                try {
                    var res = await ERP.api.put("/settings/email-config", {
                        smtpHost: document.getElementById("smtpHostInput").value.trim(),
                        smtpPort: Number(document.getElementById("smtpPortInput").value || 587),
                        smtpSecure: document.getElementById("smtpSecureSelect").value === "true",
                        smtpUser: document.getElementById("smtpUserInput").value.trim(),
                        smtpPass: document.getElementById("smtpPassInput").value,
                        smtpFrom: document.getElementById("smtpFromInput").value.trim()
                    });
                    await loadEmailConfig();
                    ERP.showToast((res && res.message) || "SMTP settings saved.", "success");
                } catch (err) {
                    ERP.showToast(err.message || "Failed to save SMTP settings.", "danger");
                } finally {
                    if (btn) btn.disabled = false;
                }
            });
        }

        var testEmailBtn = document.getElementById("sendTestEmailBtn");
        if (testEmailBtn) {
            testEmailBtn.addEventListener("click", async function () {
                var to = (document.getElementById("smtpTestRecipient").value || "").trim() || (ERP.getCurrentUser().email || "");
                testEmailBtn.disabled = true;
                try {
                    var res = await ERP.api.post("/settings/test-email", { to: to });
                    ERP.showToast((res && res.message) || "Test email sent!", "success");
                } catch (err) {
                    ERP.showToast(err.message || "Failed to send test email.", "danger");
                } finally {
                    testEmailBtn.disabled = false;
                }
            });
        }

        // Data Integrity Check & JSON Export
        document.getElementById("runIntegrityCheckBtn").addEventListener("click", function () {
            var students = ERP.getStudentsSafe();
            var studentIds = {};
            students.forEach(function (st) { studentIds[String(st.id).toLowerCase()] = true; });
            var orphanFees = ERP.getFeeRecordsSafe().filter(function (f) { return !studentIds[String(f.studentId).toLowerCase()]; }).length;
            var orphanMarks = ERP.readStorage(ERP.KEYS.MARKS, []).filter(function (m) { return !studentIds[String(m.studentId).toLowerCase()]; }).length;
            renderIntegrityStats();
            if (orphanFees === 0 && orphanMarks === 0) {
                ERP.showToast("Integrity check passed: all fees & marks link to valid Student IDs.", "success");
            } else {
                ERP.showToast("Found " + orphanFees + " unmatched fee records and " + orphanMarks + " unmatched marks.", "warning");
            }
        });

        document.getElementById("exportBackupBtn").addEventListener("click", function () {
            var snapshot = {
                exportedAt: new Date().toISOString(),
                settings: ERP.getSchoolSettings(),
                students: ERP.getStudentsSafe(),
                attendance: ERP.readStorage(ERP.KEYS.RECORDS, []),
                fees: ERP.getFeeRecordsSafe(),
                marks: ERP.readStorage(ERP.KEYS.MARKS, []),
                teachers: ERP.readStorage(ERP.KEYS.TEACHERS, []),
                staff: ERP.readStorage(ERP.KEYS.STAFF, []),
                classes: ERP.readStorage(ERP.KEYS.CLASSES, []),
                timetable: ERP.readStorage(ERP.KEYS.TIMETABLE, []),
                centres: ERP.readStorage(ERP.KEYS.CENTRES, []),
                infrastructure: ERP.readStorage(ERP.KEYS.INFRA, [])
            };
            var blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: "application/json" });
            var url = URL.createObjectURL(blob);
            var a = document.createElement("a");
            a.href = url;
            a.download = "training-centre-monitor-backup-" + ERP.todayKey() + ".json";
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            URL.revokeObjectURL(url);
            ERP.showToast("Full ERP backup JSON downloaded.", "success");
        });
    });
})();
