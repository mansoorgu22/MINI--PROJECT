// ==========================================================
// SMART SCHOOL ERP - MANUAL STUDENT FEE MANAGEMENT CONTROLLER
// File: fees.js
// Manual fee insertion, real-time pending calculation,
// MongoDB persistence, payment receipt generator, and financial reports.
// ==========================================================

(function () {
    "use strict";

    var selectedStudent = null;
    var activeReportTab = "history"; // "history" | "student" | "class" | "monthly" | "outstanding"
    var isSaving = false;

    function formatMoney(val) {
        var sym = (window.ERP && ERP.getSchoolSettings) ? ERP.getSchoolSettings().currencySymbol : "₹";
        return sym + (Number(val) || 0).toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
    }

    function escapeHtml(str) {
        return String(str == null ? "" : str)
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#39;");
    }

    function setText(id, val) {
        var el = document.getElementById(id);
        if (el) el.textContent = String(val == null ? "" : val);
    }

    // ---------- Populate Registered Students Dropdown ----------
    function populateStudentSelect() {
        var select = document.getElementById("manualFeeStudent");
        if (!select) return;

        var students = ERP.getStudentsSafe();
        var currentVal = select.value;

        select.innerHTML = '<option value="">-- Choose Registered Student --</option>';
        students.forEach(function (s) {
            var opt = document.createElement("option");
            opt.value = s.id;
            var cls = s.classSection || (s.studentClass ? ("Class " + s.studentClass + (s.section ? "-" + s.section : "")) : (s.course || "General"));
            opt.textContent = s.name + " (" + s.id + ") · " + cls;
            select.appendChild(opt);
        });

        if (currentVal) {
            select.value = currentVal;
        }
    }

    // ---------- Student Selection Change Handler ----------
    function onStudentSelectChange() {
        var select = document.getElementById("manualFeeStudent");
        var sId = select ? select.value.trim() : "";

        if (!sId) {
            selectedStudent = null;
            resetPreviewCard();
            calculatePendingAmount();
            return;
        }

        var students = ERP.getStudentsSafe();
        selectedStudent = students.find(function (s) {
            return String(s.id).toLowerCase() === sId.toLowerCase();
        }) || null;

        if (!selectedStudent) {
            resetPreviewCard();
            return;
        }

        var feeAccounts = ERP.getFeeRecordsSafe();
        var feeAcc = feeAccounts.find(function (f) {
            return String(f.studentId).toLowerCase() === sId.toLowerCase();
        });

        var summary = ERP.computeStudentFeeSummary(feeAcc);

        // Update preview card
        var s = selectedStudent;
        var clsSec = s.classSection || (s.studentClass ? ("Class " + s.studentClass + (s.section ? "-" + s.section : "")) : (s.course || "-"));

        setText("previewStudentName", s.name);
        setText("previewStudentId", "ID: " + s.id + (s.email ? " · " + s.email : ""));
        setText("previewClassSec", clsSec);
        setText("previewRoll", s.rollNumber || "-");
        setText("previewTotalFee", formatMoney(summary.totalFees));
        setText("previewPreviouslyPaid", formatMoney(summary.paidFees));
        setText("previewPendingFee", formatMoney(summary.pendingFees));
        setText("previewTxnCount", feeAcc && Array.isArray(feeAcc.payments) ? feeAcc.payments.length : 0);

        var statusBadge = document.getElementById("previewFeeStatusBadge");
        if (statusBadge) {
            statusBadge.textContent = summary.status;
            statusBadge.className = "badge " + (summary.status === "Paid" ? "badge-present" : (summary.status === "Partial" ? "badge-warning" : "badge-absent"));
        }

        // Pre-fill form inputs
        var totalInput = document.getElementById("manualFeeTotal");
        if (totalInput && summary.totalFees > 0) {
            totalInput.value = summary.totalFees;
        }

        var yearInput = document.getElementById("manualFeeYear");
        if (yearInput && s.academicYear) {
            yearInput.value = s.academicYear;
        }

        var dueInput = document.getElementById("manualFeeDueDate");
        if (dueInput && feeAcc && feeAcc.dueDate) {
            dueInput.value = feeAcc.dueDate;
        }

        var catSelect = document.getElementById("manualFeeCategory");
        if (catSelect && feeAcc && feeAcc.category) {
            catSelect.value = feeAcc.category;
        }

        calculatePendingAmount();
    }

    function resetPreviewCard() {
        setText("previewStudentName", "No Student Selected");
        setText("previewStudentId", "-");
        setText("previewClassSec", "-");
        setText("previewRoll", "-");
        setText("previewTotalFee", "₹0");
        setText("previewPreviouslyPaid", "₹0");
        setText("previewPendingFee", "₹0");
        setText("previewTxnCount", "0");

        var statusBadge = document.getElementById("previewFeeStatusBadge");
        if (statusBadge) {
            statusBadge.textContent = "Pending";
            statusBadge.className = "badge badge-absent";
        }
    }

    // ---------- Real-Time Auto-Calculation of Pending Amount ----------
    function calculatePendingAmount() {
        var totalVal = parseFloat(document.getElementById("manualFeeTotal").value) || 0;
        var paidVal = parseFloat(document.getElementById("manualFeePaid").value) || 0;

        var prevPaid = 0;
        if (selectedStudent) {
            var feeAccounts = ERP.getFeeRecordsSafe();
            var feeAcc = feeAccounts.find(function (f) {
                return String(f.studentId).toLowerCase() === String(selectedStudent.id).toLowerCase();
            });
            var sum = ERP.computeStudentFeeSummary(feeAcc);
            prevPaid = sum.paidFees;
        }

        var pending = Math.max(0, totalVal - (prevPaid + paidVal));
        var pendingInput = document.getElementById("manualFeePending");
        if (pendingInput) {
            pendingInput.value = formatMoney(pending);
        }
    }

    // ---------- Submit Manual Student Fee Entry ----------
    async function handleSaveManualFee(e) {
        if (e && e.preventDefault) e.preventDefault();
        if (isSaving) return;

        var studentSelect = document.getElementById("manualFeeStudent");
        var sId = studentSelect ? studentSelect.value.trim() : "";
        if (!sId || !selectedStudent) {
            ERP.showToast("Please choose a registered student.", "warning");
            return;
        }

        var totalAmount = parseFloat(document.getElementById("manualFeeTotal").value);
        if (isNaN(totalAmount) || totalAmount < 0) {
            ERP.showToast("Please enter a valid Total Fee amount.", "warning");
            return;
        }

        var paidAmount = parseFloat(document.getElementById("manualFeePaid").value) || 0;
        if (paidAmount < 0) {
            ERP.showToast("Paid amount cannot be negative.", "warning");
            return;
        }

        var category = document.getElementById("manualFeeCategory").value;
        var academicYear = document.getElementById("manualFeeYear").value.trim() || "2026-2027";
        var paymentDate = document.getElementById("manualFeeDate").value || ERP.todayKey();
        var dueDate = document.getElementById("manualFeeDueDate").value || "";
        var method = document.getElementById("manualFeeMethod").value;
        var remarks = document.getElementById("manualFeeRemarks").value.trim();

        // Enforce max collection check
        var feeAccounts = ERP.getFeeRecordsSafe();
        var feeAcc = feeAccounts.find(function (f) {
            return String(f.studentId).toLowerCase() === String(selectedStudent.id).toLowerCase();
        });
        var currentSummary = ERP.computeStudentFeeSummary(feeAcc);
        var existingPaid = currentSummary.paidFees;

        if (existingPaid + paidAmount > totalAmount + 0.01) {
            ERP.showToast("Paid amount exceeds the remaining total fee for this student.", "danger");
            return;
        }

        isSaving = true;
        var saveBtn = document.getElementById("saveManualFeeBtn");
        var originalBtnHtml = saveBtn ? saveBtn.innerHTML : "";
        if (saveBtn) {
            saveBtn.disabled = true;
            saveBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Saving to MongoDB...';
        }

        try {
            // 1. Save or update Fee structure in MongoDB
            var feePayload = {
                studentId: selectedStudent.id,
                totalFees: totalAmount,
                category: category,
                dueDate: dueDate,
                academicYear: academicYear,
                remarks: remarks
            };

            if (ERP.api) {
                await ERP.api.post("/fees", feePayload);
            }

            // Also update local storage fee structure
            var allFees = ERP.getFeeRecordsSafe();
            var accIdx = allFees.findIndex(function (f) {
                return String(f.studentId).toLowerCase() === String(selectedStudent.id).toLowerCase();
            });

            if (accIdx !== -1) {
                allFees[accIdx].totalFees = totalAmount;
                allFees[accIdx].category = category;
                allFees[accIdx].dueDate = dueDate;
                allFees[accIdx].academicYear = academicYear;
                allFees[accIdx].remarks = remarks;
            } else {
                allFees.push({
                    studentId: selectedStudent.id,
                    totalFees: totalAmount,
                    category: category,
                    dueDate: dueDate,
                    academicYear: academicYear,
                    remarks: remarks,
                    payments: []
                });
                accIdx = allFees.length - 1;
            }

            // 2. If payment amount was entered (> 0), record the payment transaction
            var recordedPayment = null;
            if (paidAmount > 0) {
                var currentUser = ERP.getCurrentUser();
                var paymentData = {
                    amount: paidAmount,
                    method: method,
                    category: category,
                    date: paymentDate,
                    notes: remarks || "Payment recorded manually",
                    collectedBy: currentUser.name + " (" + currentUser.role + ")",
                    totalFees: totalAmount
                };

                if (ERP.api) {
                    var payRes = await ERP.api.post("/fees/" + encodeURIComponent(selectedStudent.id) + "/payment", paymentData);
                    if (payRes && payRes.data) {
                        recordedPayment = payRes.data;
                    }
                }

                if (!recordedPayment) {
                    recordedPayment = {
                        id: "PAY-" + Date.now(),
                        transactionId: "TXN-" + Math.floor(100000 + Math.random() * 900000),
                        receiptNo: ERP.getSchoolSettings().receiptPrefix + "-" + selectedStudent.id.toUpperCase() + "-" + Math.floor(1000 + Math.random() * 9000),
                        amount: paidAmount,
                        method: method,
                        category: category,
                        date: paymentDate,
                        status: "Paid",
                        notes: remarks,
                        collectedBy: currentUser.name
                    };
                }

                if (!Array.isArray(allFees[accIdx].payments)) {
                    allFees[accIdx].payments = [];
                }
                allFees[accIdx].payments.push(recordedPayment);
            }

            ERP.writeStorage(ERP.KEYS.FEES, allFees);

            ERP.showToast("Student fee details saved successfully to MongoDB!", "success");

            ERP.addNotification({
                title: "Student Fee Saved",
                message: "Fee details updated for " + selectedStudent.name + " (" + selectedStudent.id + ")" + (paidAmount > 0 ? " · Paid: " + formatMoney(paidAmount) : ""),
                category: "fees",
                severity: "success"
            });

            // If a payment was made, show the receipt modal automatically
            if (recordedPayment) {
                var clsSec = selectedStudent.classSection || (selectedStudent.studentClass ? selectedStudent.studentClass + (selectedStudent.section ? "-" + selectedStudent.section : "") : (selectedStudent.course || "-"));
                var updatedSummary = ERP.computeStudentFeeSummary(allFees[accIdx]);
                showReceiptModal({
                    studentName: selectedStudent.name,
                    studentId: selectedStudent.id,
                    classSection: clsSec,
                    transactionId: recordedPayment.transactionId,
                    receiptNo: recordedPayment.receiptNo,
                    method: recordedPayment.method,
                    category: recordedPayment.category,
                    date: recordedPayment.date,
                    amount: recordedPayment.amount,
                    totalFees: updatedSummary.totalFees,
                    pendingFees: updatedSummary.pendingFees
                });
            }

            // Clear payment input and refresh views
            document.getElementById("manualFeePaid").value = "";
            document.getElementById("manualFeeRemarks").value = "";
            onStudentSelectChange();
            renderDashboardAndReports();

        } catch (err) {
            console.error("[Fees] Save error:", err);
            ERP.showToast("Failed to save fee details: " + (err.message || "Network error"), "danger");
        } finally {
            isSaving = false;
            if (saveBtn) {
                saveBtn.disabled = false;
                saveBtn.innerHTML = originalBtnHtml;
            }
        }
    }

    // ---------- Quick Select Student for Fee From Table ----------
    window.quickSelectStudentForFee = function (studentId) {
        var select = document.getElementById("manualFeeStudent");
        if (select) {
            select.value = studentId;
            onStudentSelectChange();
        }
        var mc = document.querySelector(".main-content");
        if (mc) mc.scrollTo({ top: 0, behavior: "smooth" });
        window.scrollTo({ top: 0, behavior: "smooth" });
    };

    // ---------- KPI & Report Rendering ----------
    function renderDashboardAndReports() {
        var students = ERP.getStudentsSafe();
        var analytics = ERP.getAllFeeAnalytics();
        var accounts = ERP.getFeeRecordsSafe();

        var eff = analytics.totalAssigned > 0 ? Math.round((analytics.totalCollected / analytics.totalAssigned) * 100) : 0;
        var pendingAccounts = accounts.filter(function (acc) {
            return ERP.computeStudentFeeSummary(acc).pendingFees > 0;
        }).length;

        setText("feeKpiAssigned", formatMoney(analytics.totalAssigned));
        setText("feeKpiAccountsMeta", accounts.length + " student fee accounts configured");
        setText("feeKpiCollected", formatMoney(analytics.totalCollected));
        setText("feeKpiRateMeta", eff + "% of assigned fees collected");
        setText("feeKpiPending", formatMoney(analytics.totalPending));
        setText("feeKpiDuesMeta", pendingAccounts + " students with outstanding dues");
        setText("feeKpiTxnCount", analytics.transactions.length);

        renderFeeReportTable(students, analytics, accounts);
    }

    function getFilteredTransactions(analytics) {
        var q = (document.getElementById("feeSearchInput").value || "").toLowerCase().trim();
        var cat = document.getElementById("feeFilterCategory").value;
        var method = document.getElementById("feeFilterMethod").value;
        var month = document.getElementById("feeFilterMonth").value;

        return analytics.transactions.filter(function (t) {
            if (cat && t.category !== cat) return false;
            if (method && t.method !== method) return false;
            if (month && String(t.date || "").slice(0, 7) !== month) return false;
            if (q) {
                var hay = [t.studentId, t.studentName, t.transactionId, t.receiptNo, t.category, t.method, t.classSection].join(" ").toLowerCase();
                if (hay.indexOf(q) === -1) return false;
            }
            return true;
        });
    }

    function renderFeeReportTable(students, analytics, accounts) {
        var thead = document.getElementById("feeReportHead");
        var tbody = document.getElementById("feeReportBody");
        if (!thead || !tbody) return;

        var q = (document.getElementById("feeSearchInput").value || "").toLowerCase().trim();
        var accMap = {};
        accounts.forEach(function (a) { accMap[String(a.studentId).toLowerCase()] = a; });

        if (activeReportTab === "history") {
            thead.innerHTML = '<tr><th>Transaction ID</th><th>Student</th><th>Class / Sec</th><th>Category</th><th>Amount</th><th>Date</th><th>Method</th><th>Pending Bal.</th><th>Receipt</th></tr>';
            var txns = getFilteredTransactions(analytics);
            if (txns.length === 0) {
                tbody.innerHTML = '<tr><td colspan="9" style="text-align:center; padding:26px; color:#94a3b8;">No fee transactions recorded matching filters.</td></tr>';
                return;
            }
            tbody.innerHTML = txns.map(function (t) {
                return '<tr>' +
                    '<td><strong>' + escapeHtml(t.transactionId) + '</strong><br><small style="color:#64748b;">' + escapeHtml(t.receiptNo) + '</small></td>' +
                    '<td><strong>' + escapeHtml(t.studentName) + '</strong><br><small style="color:#64748b;">' + escapeHtml(t.studentId) + '</small></td>' +
                    '<td>' + escapeHtml(t.classSection) + '</td>' +
                    '<td><span class="badge badge-info">' + escapeHtml(t.category) + '</span></td>' +
                    '<td><strong style="color:#059669;">' + formatMoney(t.amount) + '</strong></td>' +
                    '<td>' + escapeHtml(t.date) + '</td>' +
                    '<td>' + escapeHtml(t.method) + '</td>' +
                    '<td>' + formatMoney(t.pendingFees) + '</td>' +
                    '<td><button type="button" class="btn btn-outline btn-sm" onclick="openReceiptByTxn(\'' + escapeHtml(t.id) + '\')"><i class="fa-solid fa-print"></i> Receipt</button></td>' +
                '</tr>';
            }).join("");
        } else if (activeReportTab === "student" || activeReportTab === "outstanding") {
            thead.innerHTML = '<tr><th>Student ID</th><th>Student Name</th><th>Class / Section</th><th>Roll No</th><th>Total Fee</th><th>Paid Fee</th><th>Pending Fee</th><th>Status</th><th>Action</th></tr>';
            var rows = students.map(function (s) {
                var acc = accMap[String(s.id).toLowerCase()] || null;
                var sum = ERP.computeStudentFeeSummary(acc);
                return { student: s, summary: sum };
            }).filter(function (item) {
                if (activeReportTab === "outstanding" && item.summary.pendingFees <= 0) return false;
                if (q) {
                    var hay = [item.student.id, item.student.name, item.student.studentClass, item.student.section].join(" ").toLowerCase();
                    if (hay.indexOf(q) === -1) return false;
                }
                return true;
            });

            if (rows.length === 0) {
                tbody.innerHTML = '<tr><td colspan="9" style="text-align:center; padding:26px; color:#94a3b8;">No matching student fee records found.</td></tr>';
                return;
            }
            tbody.innerHTML = rows.map(function (r) {
                var s = r.student;
                var sum = r.summary;
                var clsSec = s.classSection || (s.studentClass ? s.studentClass + (s.section ? "-" + s.section : "") : (s.course || "-"));
                var badgeCls = sum.status === "Paid" ? "badge-present" : (sum.status === "Partial" ? "badge-warning" : "badge-absent");
                return '<tr>' +
                    '<td><strong>' + escapeHtml(s.id) + '</strong></td>' +
                    '<td><a href="student-profile.html?id=' + encodeURIComponent(s.id) + '" style="color:#2563eb; font-weight:600; text-decoration:none;">' + escapeHtml(s.name) + '</a></td>' +
                    '<td>' + escapeHtml(clsSec) + '</td>' +
                    '<td>' + escapeHtml(s.rollNumber || "-") + '</td>' +
                    '<td>' + formatMoney(sum.totalFees) + '</td>' +
                    '<td style="color:#059669;"><strong>' + formatMoney(sum.paidFees) + '</strong></td>' +
                    '<td style="color:#b91c1c;"><strong>' + formatMoney(sum.pendingFees) + '</strong></td>' +
                    '<td><span class="badge ' + badgeCls + '">' + escapeHtml(sum.status) + '</span></td>' +
                    '<td><button type="button" class="btn btn-outline btn-sm" onclick="quickSelectStudentForFee(\'' + escapeHtml(s.id) + '\')"><i class="fa-solid fa-pen-to-square"></i> Edit / Collect</button></td>' +
                '</tr>';
            }).join("");
        } else if (activeReportTab === "class") {
            thead.innerHTML = '<tr><th>Class / Course</th><th>Students</th><th>Total Assigned</th><th>Total Collected</th><th>Pending Balance</th><th>Collection %</th></tr>';
            var classAgg = {};
            students.forEach(function (s) {
                var cls = s.classSection || (s.studentClass ? "Class " + s.studentClass : (s.course || "Unassigned"));
                if (!classAgg[cls]) classAgg[cls] = { students: 0, assigned: 0, paid: 0, pending: 0 };
                classAgg[cls].students++;
                var sum = ERP.computeStudentFeeSummary(accMap[String(s.id).toLowerCase()]);
                classAgg[cls].assigned += sum.totalFees;
                classAgg[cls].paid += sum.paidFees;
                classAgg[cls].pending += sum.pendingFees;
            });
            var keys = Object.keys(classAgg).sort();
            if (keys.length === 0) {
                tbody.innerHTML = '<tr><td colspan="6" style="text-align:center; padding:26px; color:#94a3b8;">No class fee data available.</td></tr>';
                return;
            }
            tbody.innerHTML = keys.map(function (k) {
                var g = classAgg[k];
                var pct = g.assigned > 0 ? Math.round((g.paid / g.assigned) * 100) : 0;
                return '<tr>' +
                    '<td><strong>' + escapeHtml(k) + '</strong></td>' +
                    '<td>' + g.students + '</td>' +
                    '<td>' + formatMoney(g.assigned) + '</td>' +
                    '<td style="color:#059669;"><strong>' + formatMoney(g.paid) + '</strong></td>' +
                    '<td style="color:#b91c1c;"><strong>' + formatMoney(g.pending) + '</strong></td>' +
                    '<td><strong>' + pct + '%</strong></td>' +
                '</tr>';
            }).join("");
        } else if (activeReportTab === "monthly") {
            thead.innerHTML = '<tr><th>Month (YYYY-MM)</th><th>Transactions</th><th>Total Collected</th><th>Primary Methods</th></tr>';
            var monthAgg = {};
            analytics.transactions.forEach(function (t) {
                var m = String(t.date || "").slice(0, 7) || "Unknown";
                if (!monthAgg[m]) monthAgg[m] = { count: 0, amount: 0, methods: {} };
                monthAgg[m].count++;
                monthAgg[m].amount += t.amount;
                monthAgg[m].methods[t.method] = (monthAgg[m].methods[t.method] || 0) + 1;
            });
            var mKeys = Object.keys(monthAgg).sort().reverse();
            if (mKeys.length === 0) {
                tbody.innerHTML = '<tr><td colspan="4" style="text-align:center; padding:26px; color:#94a3b8;">No monthly fee collections recorded yet.</td></tr>';
                return;
            }
            tbody.innerHTML = mKeys.map(function (m) {
                var g = monthAgg[m];
                return '<tr>' +
                    '<td><strong>' + escapeHtml(m) + '</strong></td>' +
                    '<td>' + g.count + '</td>' +
                    '<td style="color:#059669;"><strong>' + formatMoney(g.amount) + '</strong></td>' +
                    '<td>' + escapeHtml(Object.keys(g.methods).join(", ")) + '</td>' +
                '</tr>';
            }).join("");
        }
    }

    // ---------- Printable Receipt Modal ----------
    window.openReceiptByTxn = function (paymentId) {
        var analytics = ERP.getAllFeeAnalytics();
        var txn = analytics.transactions.find(function (t) { return t.id === paymentId || t.transactionId === paymentId; });
        if (!txn) return;
        showReceiptModal(txn);
    };

    function showReceiptModal(txn) {
        var settings = ERP.getSchoolSettings();
        setText("recSchoolName", settings.schoolName);
        setText("recSchoolMeta", settings.schoolAddress + " · " + settings.schoolPhone);
        setText("recDateLabel", "Academic Year " + settings.academicYear);
        setText("recStudentName", txn.studentName);
        setText("recStudentId", txn.studentId);
        setText("recClassSection", txn.classSection);
        setText("recTxnId", txn.transactionId);
        setText("recReceiptNo", txn.receiptNo);
        setText("recMethod", txn.method);
        setText("recCategory", txn.category);
        setText("recPayDate", txn.date);
        setText("recTotalFee", formatMoney(txn.totalFees));
        setText("recPaidAmount", formatMoney(txn.amount));
        setText("recRemaining", formatMoney(txn.pendingFees));

        document.getElementById("receiptModal").classList.add("active");
    }

    // ---------- Event Listeners ----------
    document.addEventListener("DOMContentLoaded", function () {
        populateStudentSelect();

        var studentSelect = document.getElementById("manualFeeStudent");
        if (studentSelect) {
            studentSelect.addEventListener("change", onStudentSelectChange);
        }

        var totalInput = document.getElementById("manualFeeTotal");
        var paidInput = document.getElementById("manualFeePaid");
        if (totalInput) totalInput.addEventListener("input", calculatePendingAmount);
        if (paidInput) paidInput.addEventListener("input", calculatePendingAmount);

        var dateInput = document.getElementById("manualFeeDate");
        if (dateInput && !dateInput.value) {
            dateInput.value = ERP.todayKey();
        }

        var feeForm = document.getElementById("manualFeeForm");
        if (feeForm) {
            feeForm.addEventListener("submit", handleSaveManualFee);
        }

        var resetBtn = document.getElementById("resetManualFeeBtn");
        if (resetBtn) {
            resetBtn.addEventListener("click", function () {
                if (feeForm) feeForm.reset();
                selectedStudent = null;
                resetPreviewCard();
                if (dateInput) dateInput.value = ERP.todayKey();
                calculatePendingAmount();
            });
        }

        // Report Tabs
        document.querySelectorAll("#feeReportTabs .fee-tab-btn").forEach(function (btn) {
            btn.addEventListener("click", function () {
                document.querySelectorAll("#feeReportTabs .fee-tab-btn").forEach(function (b) { b.classList.remove("active"); });
                btn.classList.add("active");
                activeReportTab = btn.getAttribute("data-report");
                renderDashboardAndReports();
            });
        });

        // Filters
        ["feeSearchInput", "feeFilterCategory", "feeFilterMethod", "feeFilterMonth"].forEach(function (id) {
            var el = document.getElementById(id);
            if (el) el.addEventListener(id === "feeSearchInput" ? "input" : "change", renderDashboardAndReports);
        });

        // Export CSV
        var exportBtn = document.getElementById("exportFeeCsvBtn");
        if (exportBtn) {
            exportBtn.addEventListener("click", function () {
                var analytics = ERP.getAllFeeAnalytics();
                var txns = getFilteredTransactions(analytics);
                if (txns.length === 0) {
                    ERP.showToast("No fee transactions to export.", "warning");
                    return;
                }
                var headers = ["Transaction ID", "Receipt No", "Student ID", "Student Name", "Class", "Category", "Paid Amount", "Date", "Method", "Total Fee", "Pending Balance"];
                var rows = txns.map(function (t) {
                    return [t.transactionId, t.receiptNo, t.studentId, t.studentName, t.classSection, t.category, t.amount, t.date, t.method, t.totalFees, t.pendingFees];
                });
                ERP.exportToCSV("fee-transactions-" + ERP.todayKey() + ".csv", headers, rows);
                ERP.showToast("Fee report CSV exported.", "success");
            });
        }

        var closeRecBtn = document.getElementById("closeReceiptBtn");
        if (closeRecBtn) {
            closeRecBtn.addEventListener("click", function () {
                document.getElementById("receiptModal").classList.remove("active");
            });
        }

        if (window.ERP && typeof window.ERP.initShell === "function") {
            window.ERP.initShell();
        }

        renderDashboardAndReports();

        // Check if URL has ?id= to pre-select student
        var params = new URLSearchParams(window.location.search);
        var qId = (params.get("id") || "").trim();
        if (qId && studentSelect) {
            studentSelect.value = qId;
            onStudentSelectChange();
        }
    });

    window.addEventListener("erp_data_updated", function () {
        populateStudentSelect();
        renderDashboardAndReports();
    });
})();
