// ==========================================================
// SMART SCHOOL ERP - INFRASTRUCTURE MANAGEMENT MODULE
// File: infrastructure.js
// CRUD operations, condition tracking, maintenance status,
// metric counters, and report generation
// ==========================================================

(function () {
    "use strict";

    var INFRA_KEY = "erpInfrastructure";
    var CENTRES_KEY = "erpCentres";

    // ---------- Load & Populate Single Centre ----------
    function loadCentres() {
        var centre = (window.ERP && typeof ERP.getPrimaryCentre === "function" && ERP.getPrimaryCentre()) || {
            id: "C001",
            name: "Centre 01 - Downtown AI Tech Lab",
            location: "Downtown Campus, Block A",
            head: "Dr. Robert Smith",
            contact: "+1 555-0101",
            status: "Active"
        };

        // Update Centre Banner Card
        setText("centreDisplayTitle", centre.name || "Centre 01 - Downtown AI Tech Lab");
        setText("centreDisplayLocation", centre.location || "Downtown Campus, Block A");
        setText("centreDisplayHead", centre.head || "Dr. Robert Smith");
        setText("centreDisplayContact", centre.contact || "+1 555-0101");
        setText("centreDisplayId", "Code: " + (centre.id || "C001"));

        var statusEl = document.getElementById("centreDisplayStatus");
        if (statusEl) {
            var isAct = String(centre.status || "Active").toLowerCase() === "active";
            statusEl.className = "badge " + (isAct ? "badge-active" : "badge-inactive");
            statusEl.innerHTML = '<i class="fa-solid ' + (isAct ? "fa-circle-check" : "fa-circle-xmark") + '"></i> ' + (centre.status || "Active");
        }

        var filterSelect = document.getElementById("filterCentre");
        if (filterSelect) {
            var cName = centre.name || "Downtown AI Tech Lab";
            var cId = centre.id || "C001";
            filterSelect.innerHTML = '<option value="" selected>All Assets (' + escapeHTML(cName) + ')</option><option value="' + escapeHTML(cId) + '">' + escapeHTML(cName) + '</option>';
        }

        var modalSelect = document.getElementById("infraCentre");
        if (modalSelect) {
            var mcName = centre.name || "Downtown AI Tech Lab";
            var mcId = centre.id || "C001";
            modalSelect.innerHTML = '<option value="' + escapeHTML(mcId) + '" selected>' + escapeHTML(mcName) + '</option>';
            modalSelect.value = mcId;
        }

        var invCentreEl = document.getElementById("inventoryCentreName");
        if (invCentreEl) {
            invCentreEl.textContent = centre.name || "Centre 01 - Downtown AI Tech Lab";
        }
    }

    // ---------- Helper: Equipment Icons & Prefix Generators ----------
    function getPrefixForType(type) {
        if (/cctv/i.test(type)) return "CCTV";
        if (/camera|webcam/i.test(type)) return "CAM";
        if (/computer|workstation|pc/i.test(type)) return "PC";
        if (/classroom|lab/i.test(type)) return "LAB";
        if (/smart\s*board|display/i.test(type)) return "SB";
        if (/internet|network|wifi/i.test(type)) return "NET";
        if (/biometric|terminal/i.test(type)) return "BIO";
        if (/server|storage|ups/i.test(type)) return "SRV";
        return "INF";
    }

    function generateNextAssetId(type) {
        var prefix = getPrefixForType(type);
        var items = ERP.readStorage(INFRA_KEY, []);
        var maxNum = 100;
        var re = new RegExp("^" + prefix + "[-_]?(\\d+)", "i");
        items.forEach(function (i) {
            var m = String(i.id || "").match(re);
            if (m) {
                var n = parseInt(m[1], 10);
                if (!isNaN(n) && n > maxNum) maxNum = n;
            }
        });
        return prefix + "-" + (maxNum + 1);
    }

    function getIconForType(type) {
        if (/cctv/i.test(type)) return "fa-solid fa-video";
        if (/camera|webcam/i.test(type)) return "fa-solid fa-camera";
        if (/computer|workstation|pc|laptop/i.test(type)) return "fa-solid fa-desktop";
        if (/classroom|lab|workshop/i.test(type)) return "fa-solid fa-flask-vial";
        if (/smart\s*board|board|display|projector/i.test(type)) return "fa-solid fa-chalkboard";
        if (/internet|network|wifi/i.test(type)) return "fa-solid fa-wifi";
        if (/biometric|fingerprint/i.test(type)) return "fa-solid fa-fingerprint";
        if (/server|storage|ups|power/i.test(type)) return "fa-solid fa-server";
        return "fa-solid fa-cube";
    }

    window.handleTypeChange = function () {
        var typeSelect = document.getElementById("infraType");
        if (!typeSelect) return;
        var type = typeSelect.value;
        var editId = (document.getElementById("infraEditId") || {}).value;
        if (!editId) {
            applyTypePresets(type);
            var title = document.getElementById("modalTitle");
            if (title) {
                var icon = getIconForType(type);
                title.innerHTML = '<i class="' + icon + '"></i> Add New ' + escapeHTML(type);
            }
        }
    };

    function applyTypePresets(type) {
        var idInput = document.getElementById("infraId");
        var nameInput = document.getElementById("infraName");
        var roomInput = document.getElementById("infraRoom");

        if (idInput && !document.getElementById("infraEditId").value) {
            idInput.value = generateNextAssetId(type);
        }

        if (nameInput) {
            if (/camera|webcam/i.test(type) && !/cctv/i.test(type)) {
                nameInput.placeholder = "e.g. Logitech HD 1080p AI Face Recognition Camera";
            } else if (/cctv/i.test(type)) {
                nameInput.placeholder = "e.g. Hikvision 4K IP Dome Surveillance CCTV Camera";
            } else if (/computer/i.test(type)) {
                nameInput.placeholder = "e.g. Dell OptiPlex AI Lab Workstation (Intel i7, 32GB, RTX 4070)";
            } else if (/classroom|lab/i.test(type)) {
                nameInput.placeholder = "e.g. Advanced AI & Robotics Laboratory 201";
            } else if (/smart\s*board/i.test(type)) {
                nameInput.placeholder = "e.g. ViewSonic 86-inch 4K Interactive Smart Touch Board";
            } else if (/internet|network/i.test(type)) {
                nameInput.placeholder = "e.g. 1 Gbps Leased Optical Fibre & Cisco Gateway Router";
            } else if (/biometric/i.test(type)) {
                nameInput.placeholder = "e.g. ZKTeco Dual-Camera Biometric Face & Fingerprint Terminal";
            } else if (/server/i.test(type)) {
                nameInput.placeholder = "e.g. Dell PowerEdge AI Inference Server (Dual Xeon, 128GB RAM)";
            } else {
                nameInput.placeholder = "e.g. Equipment Name / Specification";
            }
        }

        if (roomInput) {
            if (/camera|webcam/i.test(type) && !/cctv/i.test(type)) {
                roomInput.placeholder = "e.g. Lab Entry Terminal / Main Entrance AI Kiosk";
            } else if (/cctv/i.test(type)) {
                roomInput.placeholder = "e.g. 2nd Floor Corridor / Main Gate Surveillance";
            } else if (/computer/i.test(type)) {
                roomInput.placeholder = "e.g. Lab 101 - Workstation Row B";
            } else if (/classroom|lab/i.test(type)) {
                roomInput.placeholder = "e.g. Tech Block A, Room 201";
            } else {
                roomInput.placeholder = "e.g. Lab 201, 2nd Floor";
            }
        }
    }

    // ---------- Update 9 Dashboard KPI Counters ----------
    function updateKPICounters(items) {
        var classrooms = items.filter(function (i) { return /classroom|lab|workshop/i.test(i.type); }).length;
        var computers = items.filter(function (i) { return /computer|workstation|pc|laptop/i.test(i.type); }).length;
        var cctv = items.filter(function (i) { return /cctv/i.test(i.type); }).length;
        var cameras = items.filter(function (i) { return /camera|webcam/i.test(i.type) && !/cctv/i.test(i.type); }).length;
        var smartboards = items.filter(function (i) { return /smart\s*board|board|display/i.test(i.type); }).length;
        var internet = items.filter(function (i) { return /internet|wifi|network/i.test(i.type); }).length;

        var active = items.filter(function (i) { return i.status === "Active"; }).length;
        var maintenance = items.filter(function (i) { return i.status === "Under Maintenance" || i.status === "Needs Attention"; }).length;
        var inactive = items.filter(function (i) { return i.status === "Inactive"; }).length;

        setText("statClassrooms", classrooms);
        setText("statComputers", computers);
        setText("statCCTV", cctv);
        setText("statCameras", cameras);
        setText("statSmartBoards", smartboards);
        setText("statInternet", internet);
        setText("statActive", active);
        setText("statMaintenance", maintenance);
        setText("statInactive", inactive);
    }

    function setText(id, val) {
        var el = document.getElementById(id);
        if (el) el.textContent = val;
    }

    // ---------- Render Infrastructure Table ----------
    window.renderInfraTable = function () {
        var centre = (window.ERP && typeof ERP.getPrimaryCentre === "function" && ERP.getPrimaryCentre()) || {
            id: "C001",
            name: "Centre 01 - Downtown AI Tech Lab"
        };
        var items = ERP.readStorage(INFRA_KEY, []);
        updateKPICounters(items);

        var centreFilter = (document.getElementById("filterCentre") || {}).value || "";
        var typeFilter = (document.getElementById("filterType") || {}).value || "";
        var statusFilter = (document.getElementById("filterStatus") || {}).value || "";
        var conditionFilter = (document.getElementById("filterCondition") || {}).value || "";
        var search = ((document.getElementById("searchQuery") || {}).value || "").toLowerCase().trim();

        var filtered = items.filter(function (item) {
            if (centreFilter && item.centreId && item.centreId !== centreFilter && item.centreId !== centre.id) return false;
            if (typeFilter) {
                var tf = typeFilter.toLowerCase();
                var it = (item.type || "").toLowerCase();
                if (tf === "cameras" && (!/camera|webcam/i.test(it) || /cctv/i.test(it))) return false;
                else if (tf === "computers" && !/computer|workstation|pc|laptop/i.test(it)) return false;
                else if (tf === "cctv" && !/cctv/i.test(it)) return false;
                else if (tf === "classrooms" && !/classroom|lab/i.test(it)) return false;
                else if (tf === "smart boards" && !/smart\s*board|board|display/i.test(it)) return false;
                else if (tf === "internet" && !/internet|network|wifi/i.test(it)) return false;
                else if (tf === "biometric" && !/biometric/i.test(it)) return false;
                else if (tf === "other" && (/camera|cctv|computer|classroom|smart\s*board|internet|biometric/i.test(it))) return false;
                else if (["cameras", "computers", "cctv", "classrooms", "smart boards", "internet", "biometric", "other"].indexOf(tf) === -1 && it !== tf) return false;
            }
            if (statusFilter && item.status !== statusFilter) return false;
            if (conditionFilter && item.condition !== conditionFilter) return false;
            if (search) {
                var queryStr = (item.id + " " + item.name + " " + item.room + " " + (item.type || "") + " " + (item.centreName || "")).toLowerCase();
                if (queryStr.indexOf(search) === -1) return false;
            }
            return true;
        });

        var tbody = document.getElementById("infraTableBody");
        if (!tbody) return;
        tbody.innerHTML = "";

        if (filtered.length === 0) {
            tbody.innerHTML = '<tr><td colspan="9" style="text-align:center; padding:30px; color:#94a3b8;">No infrastructure records found matching criteria.</td></tr>';
            return;
        }

        filtered.forEach(function (item) {
            var tr = document.createElement("tr");

            var statusBadge = "badge-active";
            var statusIcon = "fa-circle-check";
            if (item.status === "Inactive") { statusBadge = "badge-inactive"; statusIcon = "fa-circle-xmark"; }
            else if (item.status === "Under Maintenance") { statusBadge = "badge-maintenance"; statusIcon = "fa-wrench"; }
            else if (item.status === "Needs Attention") { statusBadge = "badge-attention"; statusIcon = "fa-triangle-exclamation"; }

            var condBadge = "badge-good";
            if (item.condition === "Fair") condBadge = "badge-fair";
            if (item.condition === "Poor") condBadge = "badge-poor";
            if (item.condition === "Critical") condBadge = "badge-critical";

            var iconCls = getIconForType(item.type);
            var centreDisplayName = item.centreName || centre.name || "Centre 01 - Downtown AI Tech Lab";

            tr.innerHTML = [
                '<td><strong>' + escapeHTML(item.id) + '</strong></td>',
                '<td><strong style="color:var(--text-primary);">' + escapeHTML(item.name) + '</strong>' + (item.notes ? '<br><small style="color:var(--text-secondary);">' + escapeHTML(item.notes) + '</small>' : '') + '</td>',
                '<td><span class="badge badge-info" style="display:inline-flex; align-items:center; gap:6px;"><i class="' + iconCls + '"></i> ' + escapeHTML(item.type) + '</span></td>',
                '<td><i class="fa-solid fa-building-columns" style="color:var(--text-muted);margin-right:5px;"></i>' + escapeHTML(centreDisplayName) + '</td>',
                '<td>' + escapeHTML(item.room || "-") + '</td>',
                '<td><span class="badge ' + condBadge + '">' + escapeHTML(item.condition) + '</span></td>',
                '<td><span class="badge ' + statusBadge + '"><i class="fa-solid ' + statusIcon + '"></i> ' + escapeHTML(item.status) + '</span></td>',
                '<td>' + escapeHTML(item.lastInspection || "-") + '</td>',
                '<td class="actions">',
                '   <button class="btn btn-outline btn-sm" onclick="openEditModal(\'' + escapeHTML(item.id) + '\')" title="Edit Asset"><i class="fa-solid fa-pen-to-square"></i> Edit</button>',
                '   <button class="btn btn-danger btn-sm" onclick="deleteInfra(\'' + escapeHTML(item.id) + '\')" title="Delete Asset"><i class="fa-solid fa-trash"></i></button>',
                '</td>'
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

    // ---------- Centre Modal Controls (Editable Option) ----------
    window.openEditCentreModal = function () {
        var centre = (window.ERP && typeof ERP.getPrimaryCentre === "function" && ERP.getPrimaryCentre()) || {
            id: "C001",
            name: "Centre 01 - Downtown AI Tech Lab",
            location: "Downtown Campus, Block A",
            head: "Dr. Robert Smith",
            contact: "+1 555-0101",
            status: "Active"
        };

        var idInput = document.getElementById("editCentreId");
        var nameInput = document.getElementById("editCentreName");
        var locInput = document.getElementById("editCentreLocation");
        var headInput = document.getElementById("editCentreHead");
        var contactInput = document.getElementById("editCentreContact");
        var statusInput = document.getElementById("editCentreStatus");

        if (idInput) idInput.value = centre.id || "C001";
        if (nameInput) nameInput.value = centre.name || "Centre 01 - Downtown AI Tech Lab";
        if (locInput) locInput.value = centre.location || "Downtown Campus, Block A";
        if (headInput) headInput.value = centre.head || "Dr. Robert Smith";
        if (contactInput) contactInput.value = centre.contact || "+1 555-0101";
        if (statusInput) statusInput.value = centre.status || "Active";

        var modal = document.getElementById("centreModal");
        if (modal) {
            modal.classList.add("active");
            modal.style.display = "flex";
        }
    };

    window.closeCentreModal = function () {
        var modal = document.getElementById("centreModal");
        if (modal) {
            modal.classList.remove("active");
            modal.style.display = "none";
        }
    };

    window.saveCentreDetails = async function (e) {
        if (e && e.preventDefault) e.preventDefault();
        var id = (document.getElementById("editCentreId").value || "C001").trim();
        var name = (document.getElementById("editCentreName").value || "").trim();
        var location = (document.getElementById("editCentreLocation").value || "").trim();
        var head = (document.getElementById("editCentreHead").value || "").trim();
        var contact = (document.getElementById("editCentreContact").value || "").trim();
        var status = document.getElementById("editCentreStatus").value;

        if (!name) {
            if (window.ERP && ERP.showToast) ERP.showToast("Centre name is required.", "warning");
            return;
        }

        var saveBtn = document.getElementById("saveCentreBtn");
        var origHtml = saveBtn ? saveBtn.innerHTML : "";
        if (saveBtn) {
            saveBtn.disabled = true;
            saveBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Updating Centre...';
        }

        var updatedCentre = {
            id: id,
            name: name,
            location: location,
            head: head,
            contact: contact,
            status: status
        };

        try {
            if (window.ERP && typeof ERP.updatePrimaryCentre === "function") {
                ERP.updatePrimaryCentre(updatedCentre);
            }

            // Direct PUT/POST to MongoDB
            if (window.ERP && ERP.api) {
                await ERP.api.put("/centres/" + encodeURIComponent(id), updatedCentre).catch(function () {
                    return ERP.api.post("/centres", updatedCentre).catch(function () {});
                });
            }

            if (window.ERP && ERP.showToast) {
                ERP.showToast("Centre details updated successfully!", "success");
            }

            closeCentreModal();
            loadCentres();
            renderInfraTable();
        } catch (err) {
            console.error("Save centre error:", err);
            if (window.ERP && ERP.showToast) ERP.showToast("Failed to update centre: " + err.message, "danger");
        } finally {
            if (saveBtn) {
                saveBtn.disabled = false;
                saveBtn.innerHTML = origHtml;
            }
        }
    };

    // ---------- Infrastructure Modal Controls ----------
    window.openAddModal = function (presetType) {
        loadCentres();
        var form = document.getElementById("infraForm");
        if (form) form.reset();
        document.getElementById("infraEditId").value = "";
        document.getElementById("infraId").readOnly = false;
        document.getElementById("infraDate").value = ERP.todayKey();

        var typeSelect = document.getElementById("infraType");
        if (typeSelect) {
            if (presetType) {
                var pLow = presetType.toLowerCase();
                for (var i = 0; i < typeSelect.options.length; i++) {
                    var optVal = typeSelect.options[i].value.toLowerCase();
                    if (optVal.indexOf(pLow) !== -1 || pLow.indexOf(optVal) !== -1 ||
                        (/camera/i.test(pLow) && /camera/i.test(optVal) && !/cctv/i.test(optVal)) ||
                        (/cctv/i.test(pLow) && /cctv/i.test(optVal)) ||
                        (/computer/i.test(pLow) && /computer/i.test(optVal)) ||
                        (/classroom|lab/i.test(pLow) && /classroom/i.test(optVal)) ||
                        (/internet|network/i.test(pLow) && /internet/i.test(optVal))) {
                        typeSelect.selectedIndex = i;
                        break;
                    }
                }
            }
            applyTypePresets(typeSelect.value);
        }

        var activeType = typeSelect ? typeSelect.value : (presetType || "Infrastructure Asset");
        var icon = getIconForType(activeType);
        var title = document.getElementById("modalTitle");
        if (title) title.innerHTML = '<i class="' + icon + '"></i> Add New ' + escapeHTML(activeType);

        var saveBtn = document.getElementById("saveBtn");
        if (saveBtn) saveBtn.innerHTML = '<i class="fa-solid fa-floppy-disk"></i> Save Infrastructure Asset';
        document.getElementById("infraModal").classList.add("active");
    };

    window.openEditModal = function (id) {
        loadCentres();
        var items = ERP.readStorage(INFRA_KEY, []);
        var item = items.find(function (i) { return i.id === id; });
        if (!item) return;

        document.getElementById("infraEditId").value = item.id;
        document.getElementById("infraId").value = item.id;
        document.getElementById("infraId").readOnly = true;

        var typeSelect = document.getElementById("infraType");
        if (typeSelect) {
            var matched = false;
            for (var i = 0; i < typeSelect.options.length; i++) {
                if (typeSelect.options[i].value === item.type) {
                    typeSelect.selectedIndex = i;
                    matched = true;
                    break;
                }
            }
            if (!matched) {
                for (var j = 0; j < typeSelect.options.length; j++) {
                    if (item.type && typeSelect.options[j].value.toLowerCase().includes(item.type.toLowerCase())) {
                        typeSelect.selectedIndex = j;
                        matched = true;
                        break;
                    }
                }
            }
            if (!matched && item.type) {
                var opt = document.createElement("option");
                opt.value = item.type;
                opt.textContent = item.type;
                typeSelect.appendChild(opt);
                typeSelect.value = item.type;
            }
        }

        document.getElementById("infraName").value = item.name;
        document.getElementById("infraCentre").value = item.centreId;
        document.getElementById("infraRoom").value = item.room || "";
        document.getElementById("infraCondition").value = item.condition;
        document.getElementById("infraStatus").value = item.status;
        document.getElementById("infraDate").value = item.lastInspection || ERP.todayKey();
        document.getElementById("infraNotes").value = item.notes || "";

        var title = document.getElementById("modalTitle");
        if (title) title.innerHTML = '<i class="fa-solid fa-pen-to-square"></i> Edit Infrastructure (' + escapeHTML(item.id) + ')';
        var saveBtn = document.getElementById("saveBtn");
        if (saveBtn) saveBtn.innerHTML = '<i class="fa-solid fa-floppy-disk"></i> Update Infrastructure Asset';
        document.getElementById("infraModal").classList.add("active");
    };

    window.closeModal = function () {
        var modal = document.getElementById("infraModal");
        if (modal) modal.classList.remove("active");
    };

    // Close on click outside
    window.onclick = function (event) {
        var modal = document.getElementById("infraModal");
        var cModal = document.getElementById("centreModal");
        if (event.target === modal) {
            closeModal();
        }
        if (event.target === cModal) {
            closeCentreModal();
        }
    };

    // ---------- Save Infrastructure (Add or Edit) ----------
    window.saveInfrastructure = async function (e) {
        if (e && e.preventDefault) e.preventDefault();
        var editId = document.getElementById("infraEditId").value;
        var id = document.getElementById("infraId").value.trim();
        var type = document.getElementById("infraType").value;
        var name = document.getElementById("infraName").value.trim();
        var centreSelect = document.getElementById("infraCentre");
        var centreId = centreSelect.value;
        var centreName = centreSelect.options[centreSelect.selectedIndex].text;
        var room = document.getElementById("infraRoom").value.trim();
        var condition = document.getElementById("infraCondition").value;
        var status = document.getElementById("infraStatus").value;
        var lastInspection = document.getElementById("infraDate").value;
        var notes = document.getElementById("infraNotes").value.trim();

        if (!id || !name) {
            ERP.showToast("Please fill all required fields.", "warning");
            return;
        }

        var saveBtn = document.getElementById("saveBtn");
        var originalBtnHtml = saveBtn ? saveBtn.innerHTML : "";
        if (saveBtn) {
            saveBtn.disabled = true;
            saveBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Saving to Database...';
        }

        var items = ERP.readStorage(INFRA_KEY, []);

        try {
            if (editId) {
                // Edit existing
                var idx = items.findIndex(function (i) { return i.id === editId; });
                if (idx === -1) {
                    ERP.showToast("Asset not found to update.", "danger");
                    return;
                }

                var prevStatus = items[idx].status;
                var updatedAsset = {
                    id: id,
                    type: type,
                    name: name,
                    centreId: centreId,
                    centreName: centreName,
                    room: room,
                    condition: condition,
                    status: status,
                    lastInspection: lastInspection,
                    notes: notes
                };

                // Update in MongoDB via PUT /api/infrastructure/:id
                if (window.ERP && ERP.api) {
                    await ERP.api.put("/infrastructure/" + encodeURIComponent(editId), updatedAsset);
                }

                items[idx] = updatedAsset;
                ERP.writeStorage(INFRA_KEY, items);

                // Notification on status downgrade
                if (status !== "Active" && prevStatus === "Active") {
                    ERP.addNotification({
                        title: "Equipment Status Alert: " + status,
                        message: name + " at " + centreName + " marked as " + status + ".",
                        category: "infrastructure",
                        severity: status === "Inactive" ? "danger" : "warning"
                    });
                }

                ERP.showToast("Infrastructure asset updated in MongoDB successfully!", "success");
            } else {
                // Check for duplicate ID
                if (items.some(function (i) { return i.id === id; })) {
                    ERP.showToast("An asset with ID " + id + " already exists.", "danger");
                    return;
                }

                var newAsset = {
                    id: id,
                    type: type,
                    name: name,
                    centreId: centreId,
                    centreName: centreName,
                    room: room,
                    condition: condition,
                    status: status,
                    lastInspection: lastInspection,
                    notes: notes
                };

                // Direct POST to create new asset in MongoDB
                if (window.ERP && ERP.api) {
                    await ERP.api.post("/infrastructure", newAsset);
                }

                items.push(newAsset);
                ERP.writeStorage(INFRA_KEY, items);

                ERP.showToast("New " + type + " added to MongoDB successfully!", "success");

                ERP.addNotification({
                    title: "New " + type + " Registered",
                    message: name + " (" + id + ") registered at " + centreName + ".",
                    category: "infrastructure",
                    severity: "info"
                });
            }

            closeModal();
            renderInfraTable();

        } catch (err) {
            console.error("[Infrastructure] Save error:", err);
            ERP.showToast("Failed to save infrastructure: " + (err.message || "Database error"), "danger");
        } finally {
            if (saveBtn) {
                saveBtn.disabled = false;
                saveBtn.innerHTML = originalBtnHtml;
            }
        }
    };

    // ---------- Delete Infrastructure ----------
    window.deleteInfra = function (id) {
        if (!confirm("Are you sure you want to delete infrastructure asset " + id + "?")) {
            return;
        }

        var items = ERP.readStorage(INFRA_KEY, []);
        var itemToDelete = items.find(function (i) { return i.id === id; });
        var filtered = items.filter(function (i) { return i.id !== id; });

        ERP.writeStorage(INFRA_KEY, filtered);
        ERP.showToast("Asset " + id + " deleted.", "danger");
        // Direct DELETE to remove from MongoDB immediately
        if (window.ERP && ERP.api) {
            ERP.api.delete("/infrastructure/" + encodeURIComponent(id)).catch(function () {});
        }

        if (itemToDelete) {
            ERP.addNotification({
                title: "Infrastructure Asset Removed",
                message: itemToDelete.name + " (" + id + ") was removed from " + itemToDelete.centreName + ".",
                category: "infrastructure",
                severity: "warning"
            });
        }

        renderInfraTable();
    };

    // ---------- Export CSV ----------
    window.exportInfraCSV = function () {
        var items = ERP.readStorage(INFRA_KEY, []);
        var headers = ["Asset ID", "Asset Name", "Type", "Centre ID", "Centre Name", "Room", "Condition", "Status", "Last Inspection", "Notes"];
        var rows = items.map(function (i) {
            return [i.id, i.name, i.type, i.centreId, i.centreName, i.room, i.condition, i.status, i.lastInspection, i.notes || ""];
        });
        ERP.exportToCSV("Infrastructure_Report_" + ERP.todayKey() + ".csv", headers, rows);
    };

    // ---------- Initialize ----------
    async function init() {
        if (window.ERP && typeof window.ERP.initShell === "function") {
            window.ERP.initShell();
        }
        loadCentres();
        renderInfraTable();

        // Direct event listener binding for Edit Centre Details buttons
        var editBtn1 = document.getElementById("btnEditCentre");
        if (editBtn1) {
            editBtn1.onclick = function (e) {
                if (e) e.preventDefault();
                openEditCentreModal();
            };
        }

        // Direct sync from MongoDB so latest infrastructure and centre details are loaded
        if (window.ERP && ERP.api) {
            try {
                var res = await ERP.api.get("/infrastructure");
                if (res && Array.isArray(res.data)) {
                    localStorage.setItem(INFRA_KEY, JSON.stringify(res.data));
                    renderInfraTable();
                }
            } catch (err) {
                console.warn("[Infra Init] Fetch error:", err);
            }

            try {
                var cRes = await ERP.api.get("/centres");
                if (cRes && Array.isArray(cRes.data) && cRes.data.length > 0) {
                    localStorage.setItem(CENTRES_KEY, JSON.stringify(cRes.data));
                    loadCentres();
                    renderInfraTable();
                }
            } catch (err) {
                console.warn("[Centres Init] Fetch error:", err);
            }
        }
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", init);
    } else {
        init();
    }

    window.addEventListener("storage", function (e) {
        if (!e || e.key === INFRA_KEY || e.key === CENTRES_KEY || e.key === null) {
            loadCentres();
            renderInfraTable();
        }
    });

    window.addEventListener("erp_data_updated", function () {
        loadCentres();
        renderInfraTable();
    });

})();
