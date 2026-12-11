/* ==========================================================
   AI TRAINING CENTRE MONITOR - INTERACTIVE 3D CAMPUS DIGITAL TWIN
   File: campus-3d.js
   Lazy-loads Three.js UMD (vendor/three.min.js) on intersection,
   renders an interactive 3D Training Centre building & AI sensor
   network driven strictly by live MongoDB/ERP metrics, and
   provides an animated 2.5D SVG fallback if WebGL is unavailable.
   ========================================================== */

(function () {
    "use strict";

    var state = {
        initialized: false,
        initializing: false,
        mode: "idle", // "three" | "fallback"
        container: null,
        tooltipEl: null,
        telemetry: {
            totalCentres: 0,
            activeCentres: 0,
            totalStudents: 0,
            presentStudents: 0,
            attendancePct: 0,
            complianceScore: 0,
            faceReadyCount: 0,
            centres: []
        },
        scene: null,
        camera: null,
        renderer: null,
        campusGroup: null,
        centrePodsGroup: null,
        networkGroup: null,
        networkPulses: [],
        holoRings: [],
        scanRing: null,
        particles: null,
        beaconCore: null,
        interactives: [],
        hoveredMesh: null,
        rafId: null,
        isTabHidden: false,
        isOffscreen: false,
        autoOrbit: true,
        isDragging: false,
        dragStart: { x: 0, y: 0 },
        pointerNdc: { x: 0, y: 0, active: false },
        spherical: { theta: 0.72, phi: 1.06, radius: 15.2 },
        targetSpherical: { theta: 0.72, phi: 1.06, radius: 15.2 },
        resizeObserver: null,
        visObserver: null,
        threePromise: null
    };

    var CAMERA_PRESETS = {
        overview: { theta: 0.72, phi: 1.06, radius: 15.2 },
        network: { theta: 0.28, phi: 0.84, radius: 16.8 },
        aerial: { theta: 0.78, phi: 0.42, radius: 17.5 }
    };

    function escapeHtml(val) {
        return String(val == null ? "" : val)
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;");
    }

    function hasWebGLSupport() {
        if (window.__FORCE_WEBGL_FALLBACK === true) return false;
        try {
            var testCanvas = document.createElement("canvas");
            return !!(
                window.WebGLRenderingContext &&
                (testCanvas.getContext("webgl2") ||
                    testCanvas.getContext("webgl") ||
                    testCanvas.getContext("experimental-webgl"))
            );
        } catch (e) {
            return false;
        }
    }

    function loadThreeScript() {
        if (window.THREE) return Promise.resolve(window.THREE);
        if (state.threePromise) return state.threePromise;

        state.threePromise = new Promise(function (resolve, reject) {
            var script = document.createElement("script");
            script.src = "vendor/three.min.js?v=0.149.0";
            script.async = true;
            script.onload = function () {
                if (window.THREE) resolve(window.THREE);
                else reject(new Error("Three.js loaded without THREE global"));
            };
            script.onerror = function () {
                reject(new Error("Failed to load Three.js script"));
            };
            document.head.appendChild(script);
        });
        return state.threePromise;
    }

    function stopLoop() {
        if (state.rafId !== null) {
            window.cancelAnimationFrame(state.rafId);
            state.rafId = null;
        }
    }

    function startLoop() {
        if (state.mode !== "three" || state.rafId !== null || state.isTabHidden || state.isOffscreen) return;
        var startTs = performance.now();

        function frame(now) {
            if (state.mode !== "three" || state.isTabHidden || state.isOffscreen) {
                state.rafId = null;
                return;
            }
            var t = (now - startTs) * 0.001;

            // Gentle idle orbit + smooth spherical damping
            if (state.autoOrbit && !state.isDragging) {
                state.targetSpherical.theta += 0.0022;
            }

            var parallaxX = state.pointerNdc.active && !state.isDragging ? state.pointerNdc.x * 0.08 : 0;
            var parallaxY = state.pointerNdc.active && !state.isDragging ? state.pointerNdc.y * 0.04 : 0;

            state.spherical.theta += (state.targetSpherical.theta + parallaxX - state.spherical.theta) * 0.075;
            state.spherical.phi += (state.targetSpherical.phi + parallaxY - state.spherical.phi) * 0.075;
            state.spherical.radius += (state.targetSpherical.radius - state.spherical.radius) * 0.08;

            var clampedPhi = Math.max(0.32, Math.min(1.42, state.spherical.phi));
            var sinPhi = Math.sin(clampedPhi);
            state.camera.position.set(
                state.spherical.radius * sinPhi * Math.sin(state.spherical.theta),
                state.spherical.radius * Math.cos(clampedPhi),
                state.spherical.radius * sinPhi * Math.cos(state.spherical.theta)
            );
            state.camera.lookAt(0, 1.3, 0);

            // Subtle architectural floating & holographic motion
            if (state.campusGroup) {
                state.campusGroup.position.y = Math.sin(t * 0.9) * 0.09;
            }
            if (state.holoRings.length >= 2) {
                state.holoRings[0].rotation.z = t * 0.75;
                state.holoRings[1].rotation.x = t * 0.58;
                state.holoRings[1].rotation.y = t * 0.35;
            }
            if (state.beaconCore) {
                var s = 1 + Math.sin(t * 2.6) * 0.1;
                state.beaconCore.scale.set(s, s, s);
            }
            if (state.scanRing) {
                var ringScale = 0.65 + ((t * 0.32) % 1) * 1.45;
                state.scanRing.scale.set(ringScale, ringScale, 1);
                state.scanRing.material.opacity = Math.max(0, (1 - ((t * 0.32) % 1)) * 0.42);
            }
            if (state.particles) {
                state.particles.rotation.y = t * 0.045;
            }

            // Animate network pulses traveling along AI curves
            for (var i = 0; i < state.networkPulses.length; i++) {
                var pulse = state.networkPulses[i];
                var u = (t * pulse.speed + pulse.offset) % 1;
                pulse.curve.getPointAt(u, pulse.mesh.position);
            }

            state.renderer.render(state.scene, state.camera);
            state.rafId = window.requestAnimationFrame(frame);
        }

        state.rafId = window.requestAnimationFrame(frame);
    }

    function disposeGroup(group) {
        if (!group) return;
        group.traverse(function (obj) {
            if (obj.geometry) obj.geometry.dispose();
            if (obj.material) {
                if (Array.isArray(obj.material)) {
                    obj.material.forEach(function (m) { m.dispose(); });
                } else {
                    obj.material.dispose();
                }
            }
        });
    }

    // ---------- Build Centre Pods & AI Network Arcs from Real Data ----------
    function rebuildCentreNodes(THREE) {
        if (!state.campusGroup || !state.centrePodsGroup || !state.networkGroup) return;

        // Clear old dynamic children
        while (state.centrePodsGroup.children.length > 0) {
            state.centrePodsGroup.remove(state.centrePodsGroup.children[0]);
        }
        while (state.networkGroup.children.length > 0) {
            state.networkGroup.remove(state.networkGroup.children[0]);
        }
        state.networkPulses = [];

        // Keep core building interactives only
        state.interactives = state.interactives.filter(function (item) {
            return !item.userData || !item.userData.isDynamicCentre;
        });

        var centres = Array.isArray(state.telemetry.centres) ? state.telemetry.centres : [];
        var hubOrigin = new THREE.Vector3(0, 4.95, 0);

        // Fixed architectural campus wing anchors (left biometric gate + right robotics wing)
        var wingAnchors = [
            { pos: new THREE.Vector3(-3.6, 2.25, 0.4), color: 0x22d3ee, speed: 0.42 },
            { pos: new THREE.Vector3(3.65, 2.15, -0.35), color: 0x3b82f6, speed: 0.38 },
            { pos: new THREE.Vector3(0, 1.35, 3.35), color: 0x10b981, speed: 0.46 }
        ];

        wingAnchors.forEach(function (anchor, idx) {
            addNetworkArc(THREE, hubOrigin, anchor.pos, anchor.color, anchor.speed, idx * 0.25);
        });

        // Dynamic pods for registered training centres (up to 6 visible orbit pods; real DB only)
        var maxPods = Math.min(6, centres.length);
        for (var i = 0; i < maxPods; i++) {
            var c = centres[i];
            var isActive = String(c.status || "Active").toLowerCase() === "active";
            var angle = (i / Math.max(1, maxPods)) * Math.PI * 1.45 - Math.PI * 0.72 + Math.PI * 0.15;
            var dist = 5.4;
            var px = Math.cos(angle) * dist;
            var pz = Math.sin(angle) * dist;

            var podGroup = new THREE.Group();
            podGroup.position.set(px, 0.3, pz);

            var podColor = isActive ? 0x10b981 : 0xf59e0b;

            var baseGeo = new THREE.CylinderGeometry(0.55, 0.65, 0.25, 6);
            var baseMat = new THREE.MeshStandardMaterial({
                color: 0x0f1f3d,
                metalness: 0.6,
                roughness: 0.35
            });
            var baseMesh = new THREE.Mesh(baseGeo, baseMat);
            baseMesh.position.y = 0.12;
            podGroup.add(baseMesh);

            var pillarGeo = new THREE.CylinderGeometry(0.32, 0.38, 0.95, 6);
            var pillarMat = new THREE.MeshStandardMaterial({
                color: 0x162b52,
                emissive: podColor,
                emissiveIntensity: 0.22,
                metalness: 0.45,
                roughness: 0.3
            });
            var pillarMesh = new THREE.Mesh(pillarGeo, pillarMat);
            pillarMesh.position.y = 0.72;
            pillarMesh.userData = {
                isDynamicCentre: true,
                title: c.name || ("Centre " + (c.id || "")),
                detail: (c.location || "Registered Location") + " · Status: " + (c.status || "Active")
            };
            podGroup.add(pillarMesh);
            state.interactives.push(pillarMesh);

            var beaconGeo = new THREE.OctahedronGeometry(0.22, 0);
            var beaconMat = new THREE.MeshBasicMaterial({ color: podColor });
            var beaconMesh = new THREE.Mesh(beaconGeo, beaconMat);
            beaconMesh.position.y = 1.48;
            podGroup.add(beaconMesh);

            state.centrePodsGroup.add(podGroup);

            addNetworkArc(
                THREE,
                hubOrigin,
                new THREE.Vector3(px, 1.75, pz),
                podColor,
                0.32 + (i % 3) * 0.06,
                i * 0.18
            );
        }
    }

    function addNetworkArc(THREE, startVec, endVec, colorHex, speed, offset) {
        var mid = new THREE.Vector3()
            .addVectors(startVec, endVec)
            .multiplyScalar(0.5);
        mid.y += 1.45;

        var curve = new THREE.QuadraticBezierCurve3(startVec, mid, endVec);
        var points = curve.getPoints(28);
        var geo = new THREE.BufferGeometry().setFromPoints(points);
        var mat = new THREE.LineBasicMaterial({
            color: colorHex,
            transparent: true,
            opacity: 0.48
        });
        var line = new THREE.Line(geo, mat);
        state.networkGroup.add(line);

        var pulseGeo = new THREE.SphereGeometry(0.085, 10, 10);
        var pulseMat = new THREE.MeshBasicMaterial({ color: 0xecfeff });
        var pulseMesh = new THREE.Mesh(pulseGeo, pulseMat);
        state.networkGroup.add(pulseMesh);

        state.networkPulses.push({
            curve: curve,
            mesh: pulseMesh,
            speed: speed,
            offset: offset || 0
        });
    }

    // ---------- Build Core 3D Training Centre Architecture ----------
    function buildThreeScene(container) {
        var THREE = window.THREE;
        state.container = container;
        container.innerHTML = "";

        var width = Math.max(300, container.clientWidth || 640);
        var height = Math.max(260, container.clientHeight || 340);

        var scene = new THREE.Scene();
        scene.fog = new THREE.FogExp2(0x050b18, 0.028);

        var camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 100);
        var renderer = new THREE.WebGLRenderer({
            antialias: true,
            alpha: true,
            powerPreference: "high-performance"
        });
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        renderer.setSize(width, height);
        renderer.outputEncoding = THREE.sRGBEncoding || renderer.outputEncoding;
        container.appendChild(renderer.domElement);

        // Lighting: Deep navy ambiance + crisp cyan/blue highlights
        var hemiLight = new THREE.HemisphereLight(0x7dd3fc, 0x071022, 0.85);
        scene.add(hemiLight);

        var keyLight = new THREE.DirectionalLight(0xe0f2fe, 1.35);
        keyLight.position.set(8, 14, 10);
        scene.add(keyLight);

        var rimLight = new THREE.PointLight(0x06b6d4, 2.2, 26);
        rimLight.position.set(-7, 6, -6);
        scene.add(rimLight);

        var accentLight = new THREE.PointLight(0x3b82f6, 1.6, 22);
        accentLight.position.set(6, 5, 7);
        scene.add(accentLight);

        // Subtle holographic grid floor
        var grid = new THREE.GridHelper(22, 28, 0x0891b2, 0x0f2544);
        grid.position.y = -0.35;
        grid.material.transparent = true;
        grid.material.opacity = 0.42;
        scene.add(grid);

        // Sweeping Ground Scan Ring
        var scanGeo = new THREE.RingGeometry(2.6, 2.72, 64);
        var scanMat = new THREE.MeshBasicMaterial({
            color: 0x22d3ee,
            side: THREE.DoubleSide,
            transparent: true,
            opacity: 0.35
        });
        var scanRing = new THREE.Mesh(scanGeo, scanMat);
        scanRing.rotation.x = -Math.PI / 2;
        scanRing.position.y = -0.31;
        scene.add(scanRing);
        state.scanRing = scanRing;

        // Floating Campus Master Group
        var campusGroup = new THREE.Group();
        scene.add(campusGroup);
        state.campusGroup = campusGroup;

        var interactives = [];

        // Campus Octagonal Plinth Base
        var plinthGeo = new THREE.CylinderGeometry(4.9, 5.25, 0.45, 8);
        var plinthMat = new THREE.MeshStandardMaterial({
            color: 0x0b1730,
            metalness: 0.65,
            roughness: 0.32
        });
        var plinth = new THREE.Mesh(plinthGeo, plinthMat);
        plinth.position.y = 0;
        campusGroup.add(plinth);

        // Glowing Rim Line around Plinth
        var rimGeo = new THREE.TorusGeometry(4.95, 0.04, 8, 64);
        var rimMat = new THREE.MeshBasicMaterial({ color: 0x22d3ee });
        var rimMesh = new THREE.Mesh(rimGeo, rimMat);
        rimMesh.rotation.x = Math.PI / 2;
        rimMesh.position.y = 0.23;
        campusGroup.add(rimMesh);

        // Shared architectural materials
        var darkWallMat = new THREE.MeshStandardMaterial({
            color: 0x10203d,
            metalness: 0.55,
            roughness: 0.36
        });
        var glassMat = new THREE.MeshStandardMaterial({
            color: 0x0284c7,
            emissive: 0x0891b2,
            emissiveIntensity: 0.38,
            metalness: 0.25,
            roughness: 0.14,
            transparent: true,
            opacity: 0.84
        });
        var trimCyanMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });

        // 1. Main Training Centre Building (Central 3-tier tower)
        var mainBodyGeo = new THREE.BoxGeometry(3.2, 3.2, 2.5);
        var mainBody = new THREE.Mesh(mainBodyGeo, darkWallMat);
        mainBody.position.set(0, 1.85, 0);
        mainBody.userData = {
            get title() { return "Central AI Training Hub"; },
            get detail() {
                return state.telemetry.totalStudents + " Enrolled · " +
                    state.telemetry.attendancePct + "% Attendance Today";
            }
        };
        campusGroup.add(mainBody);
        interactives.push(mainBody);

        // Luminous horizontal glass curtain bands on all 3 floors
        for (var f = 0; f < 3; f++) {
            var bandGeo = new THREE.BoxGeometry(3.28, 0.42, 2.58);
            var band = new THREE.Mesh(bandGeo, glassMat);
            band.position.set(0, 1.0 + f * 0.92, 0);
            campusGroup.add(band);
        }

        // Architectural front columns
        [-1.35, 1.35].forEach(function (xPos) {
            var colGeo = new THREE.BoxGeometry(0.18, 3.35, 2.66);
            var col = new THREE.Mesh(colGeo, darkWallMat);
            col.position.set(xPos, 1.9, 0);
            campusGroup.add(col);
        });

        // Roof deck & AI Monitoring Crown
        var roofGeo = new THREE.BoxGeometry(3.4, 0.24, 2.7);
        var roof = new THREE.Mesh(roofGeo, darkWallMat);
        roof.position.set(0, 3.55, 0);
        campusGroup.add(roof);

        var spireGeo = new THREE.CylinderGeometry(0.18, 0.35, 1.15, 8);
        var spire = new THREE.Mesh(spireGeo, glassMat);
        spire.position.set(0, 4.22, 0);
        campusGroup.add(spire);

        var coreGeo = new THREE.OctahedronGeometry(0.32, 0);
        var coreMat = new THREE.MeshBasicMaterial({ color: 0x22d3ee });
        var beaconCore = new THREE.Mesh(coreGeo, coreMat);
        beaconCore.position.set(0, 5.05, 0);
        beaconCore.userData = {
            get title() { return "AI Real-Time Core Engine"; },
            get detail() {
                return state.telemetry.faceReadyCount + " Face Profiles · " +
                    state.telemetry.complianceScore + "% Compliance";
            }
        };
        campusGroup.add(beaconCore);
        interactives.push(beaconCore);
        state.beaconCore = beaconCore;

        // Rotating Holographic Gimbal Rings around AI Beacon
        var ring1Geo = new THREE.TorusGeometry(0.75, 0.025, 8, 48);
        var ring1Mat = new THREE.MeshBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.78 });
        var ring1 = new THREE.Mesh(ring1Geo, ring1Mat);
        ring1.position.set(0, 5.05, 0);
        ring1.rotation.x = Math.PI / 2.6;
        campusGroup.add(ring1);

        var ring2Geo = new THREE.TorusGeometry(0.98, 0.02, 8, 48);
        var ring2Mat = new THREE.MeshBasicMaterial({ color: 0x60a5fa, transparent: true, opacity: 0.55 });
        var ring2 = new THREE.Mesh(ring2Geo, ring2Mat);
        ring2.position.set(0, 5.05, 0);
        ring2.rotation.y = Math.PI / 3;
        campusGroup.add(ring2);
        state.holoRings = [ring1, ring2];

        // 2. Left Wing: Biometric Terminal & Classrooms
        var leftWingGeo = new THREE.BoxGeometry(1.9, 1.9, 2.0);
        var leftWing = new THREE.Mesh(leftWingGeo, darkWallMat);
        leftWing.position.set(-3.15, 1.2, 0.2);
        leftWing.userData = {
            get title() { return "Biometric Verification Wing"; },
            get detail() {
                return state.telemetry.presentStudents + " Present · " +
                    state.telemetry.faceReadyCount + " Registered Faces";
            }
        };
        campusGroup.add(leftWing);
        interactives.push(leftWing);

        for (var lf = 0; lf < 2; lf++) {
            var lGlass = new THREE.Mesh(new THREE.BoxGeometry(1.96, 0.38, 2.06), glassMat);
            lGlass.position.set(-3.15, 0.85 + lf * 0.78, 0.2);
            campusGroup.add(lGlass);
        }

        // Skybridge connecting Left Wing -> Main Building
        var bridgeL = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.45, 0.9), glassMat);
        bridgeL.position.set(-1.95, 1.7, 0.1);
        campusGroup.add(bridgeL);

        // 3. Right Wing: Smart Labs & Infrastructure Block
        var rightWingGeo = new THREE.BoxGeometry(1.95, 2.05, 2.0);
        var rightWing = new THREE.Mesh(rightWingGeo, darkWallMat);
        rightWing.position.set(3.2, 1.28, -0.2);
        rightWing.userData = {
            get title() { return "Smart Lab & Compliance Wing"; },
            get detail() {
                return state.telemetry.activeCentres + "/" + state.telemetry.totalCentres +
                    " Active Centres · " + state.telemetry.complianceScore + "% Health";
            }
        };
        campusGroup.add(rightWing);
        interactives.push(rightWing);

        for (var rf = 0; rf < 2; rf++) {
            var rGlass = new THREE.Mesh(new THREE.BoxGeometry(2.01, 0.4, 2.06), glassMat);
            rGlass.position.set(3.2, 0.9 + rf * 0.82, -0.2);
            campusGroup.add(rGlass);
        }

        var bridgeR = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.45, 0.9), glassMat);
        bridgeR.position.set(1.98, 1.7, -0.1);
        campusGroup.add(bridgeR);

        // 4. Front Biometric Gate Arch
        var gatePlinth = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.16, 1.3), trimCyanMat);
        gatePlinth.position.set(0, 0.3, 2.45);
        campusGroup.add(gatePlinth);

        var gateArch = new THREE.Mesh(new THREE.TorusGeometry(0.65, 0.07, 8, 28, Math.PI), trimCyanMat);
        gateArch.position.set(0, 0.4, 2.95);
        campusGroup.add(gateArch);

        // Dynamic Groups for Centre Pods & Network Arcs
        var centrePodsGroup = new THREE.Group();
        var networkGroup = new THREE.Group();
        campusGroup.add(centrePodsGroup);
        campusGroup.add(networkGroup);

        // 5. Ambient 3D Floating Particle Cloud
        var pCount = 130;
        var pPositions = new Float32Array(pCount * 3);
        for (var p = 0; p < pCount; p++) {
            var r = 4.2 + Math.random() * 5.8;
            var th = Math.random() * Math.PI * 2;
            pPositions[p * 3] = Math.cos(th) * r;
            pPositions[p * 3 + 1] = 0.6 + Math.random() * 5.4;
            pPositions[p * 3 + 2] = Math.sin(th) * r;
        }
        var pGeo = new THREE.BufferGeometry();
        pGeo.setAttribute("position", new THREE.BufferAttribute(pPositions, 3));
        var pMat = new THREE.PointsMaterial({
            color: 0x38bdf8,
            size: 0.085,
            transparent: true,
            opacity: 0.62
        });
        var particles = new THREE.Points(pGeo, pMat);
        scene.add(particles);

        state.scene = scene;
        state.camera = camera;
        state.renderer = renderer;
        state.centrePodsGroup = centrePodsGroup;
        state.networkGroup = networkGroup;
        state.particles = particles;
        state.interactives = interactives;
        state.mode = "three";

        rebuildCentreNodes(THREE);
        bindThreeInteractions(container, renderer.domElement);
        startLoop();
    }

    function bindThreeInteractions(container, domEl) {
        var raycaster = new window.THREE.Raycaster();
        var pointer = new window.THREE.Vector2();

        function updateTooltip(clientX, clientY) {
            if (!state.tooltipEl || !state.camera || state.interactives.length === 0) return;
            var rect = domEl.getBoundingClientRect();
            pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
            pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
            state.pointerNdc = { x: pointer.x, y: pointer.y, active: true };

            raycaster.setFromCamera(pointer, state.camera);
            var hits = raycaster.intersectObjects(state.interactives, false);
            if (hits && hits.length > 0) {
                var hitObj = hits[0].object;
                var data = hitObj.userData || {};
                state.tooltipEl.innerHTML =
                    "<strong>" + escapeHtml(data.title || "Campus Node") + "</strong>" +
                    "<span>" + escapeHtml(data.detail || "Real-Time Monitoring Active") + "</span>";
                state.tooltipEl.style.left = Math.max(85, Math.min(rect.width - 85, clientX - rect.left)) + "px";
                state.tooltipEl.style.top = Math.max(60, clientY - rect.top) + "px";
                state.tooltipEl.hidden = false;
            } else {
                state.tooltipEl.hidden = true;
            }
        }

        domEl.addEventListener("pointerdown", function (e) {
            state.isDragging = true;
            state.dragStart = { x: e.clientX, y: e.clientY };
        });

        window.addEventListener("pointermove", function (e) {
            if (state.mode !== "three") return;
            if (state.isDragging) {
                var dx = e.clientX - state.dragStart.x;
                var dy = e.clientY - state.dragStart.y;
                state.dragStart = { x: e.clientX, y: e.clientY };
                state.targetSpherical.theta -= dx * 0.008;
                state.targetSpherical.phi = Math.max(0.35, Math.min(1.4, state.targetSpherical.phi - dy * 0.006));
                if (state.tooltipEl) state.tooltipEl.hidden = true;
            }
        });

        window.addEventListener("pointerup", function () {
            state.isDragging = false;
        });

        domEl.addEventListener("pointermove", function (e) {
            if (!state.isDragging) {
                updateTooltip(e.clientX, e.clientY);
            }
        });

        domEl.addEventListener("pointerleave", function () {
            state.pointerNdc.active = false;
            if (state.tooltipEl) state.tooltipEl.hidden = true;
        });

        domEl.addEventListener("wheel", function (e) {
            if (!e.ctrlKey && !e.shiftKey) return; // Hold Ctrl/Shift + wheel to zoom without hijacking page scroll
            e.preventDefault();
            state.targetSpherical.radius = Math.max(10.5, Math.min(22, state.targetSpherical.radius + e.deltaY * 0.01));
        }, { passive: false });

        if ("ResizeObserver" in window) {
            var ro = new ResizeObserver(function () {
                if (!state.renderer || !state.camera || !container) return;
                var w = Math.max(260, container.clientWidth);
                var h = Math.max(220, container.clientHeight);
                state.camera.aspect = w / h;
                state.camera.updateProjectionMatrix();
                state.renderer.setSize(w, h);
            });
            ro.observe(container);
            state.resizeObserver = ro;
        }
    }

    // ---------- Animated 2.5D Isometric SVG Fallback (No WebGL Needed) ----------
    function renderFallbackTwin(container) {
        state.mode = "fallback";
        var t = state.telemetry;
        container.innerHTML =
            '<div class="twin-fallback-wrap" role="img" aria-label="2.5D Holographic Smart Campus Visualization">' +
                '<svg class="twin-fallback-svg" viewBox="0 0 640 310" xmlns="http://www.w3.org/2000/svg">' +
                    '<defs>' +
                        '<linearGradient id="twinGradMain" x1="0" y1="0" x2="1" y2="1">' +
                            '<stop offset="0%" stop-color="#0284c7" stop-opacity="0.9"/>' +
                            '<stop offset="100%" stop-color="#1e3a8a" stop-opacity="0.95"/>' +
                        '</linearGradient>' +
                        '<linearGradient id="twinGradCyan" x1="0" y1="0" x2="0" y2="1">' +
                            '<stop offset="0%" stop-color="#22d3ee" stop-opacity="0.7"/>' +
                            '<stop offset="100%" stop-color="#0891b2" stop-opacity="0.2"/>' +
                        '</linearGradient>' +
                    '</defs>' +
                    '<ellipse cx="320" cy="222" rx="235" ry="58" fill="rgba(14,165,233,0.08)" stroke="#22d3ee" stroke-opacity="0.4" stroke-dasharray="6 5"/>' +
                    '<ellipse cx="320" cy="222" rx="165" ry="38" fill="rgba(15,23,42,0.75)" stroke="#38bdf8" stroke-width="1.4"/>' +
                    // Network connections
                    '<path class="twin-fallback-pulse" d="M320 62 Q 210 92 145 182" fill="none" stroke="#22d3ee" stroke-width="2" stroke-dasharray="6 4"/>' +
                    '<path class="twin-fallback-pulse" d="M320 62 Q 430 92 495 182" fill="none" stroke="#3b82f6" stroke-width="2" stroke-dasharray="6 4"/>' +
                    '<path class="twin-fallback-pulse" d="M320 62 L 320 245" fill="none" stroke="#10b981" stroke-width="2" stroke-dasharray="5 4"/>' +
                    // Left Wing
                    '<polygon points="105,155 170,128 235,155 170,182" fill="#0f294d" stroke="#38bdf8" stroke-width="1.2"/>' +
                    '<polygon points="105,155 170,182 170,224 105,196" fill="#0b1d3a" stroke="#22d3ee" stroke-opacity="0.5"/>' +
                    '<polygon points="170,182 235,155 235,196 170,224" fill="url(#twinGradMain)" stroke="#22d3ee" stroke-opacity="0.5"/>' +
                    // Right Wing
                    '<polygon points="405,155 470,128 535,155 470,182" fill="#0f294d" stroke="#38bdf8" stroke-width="1.2"/>' +
                    '<polygon points="405,155 470,182 470,224 405,196" fill="url(#twinGradMain)" stroke="#22d3ee" stroke-opacity="0.5"/>' +
                    '<polygon points="470,182 535,155 535,196 470,224" fill="#0b1d3a" stroke="#22d3ee" stroke-opacity="0.5"/>' +
                    // Main Center Tower
                    '<polygon points="245,98 320,68 395,98 320,128" fill="#172f59" stroke="#22d3ee" stroke-width="1.5"/>' +
                    '<polygon points="245,98 320,128 320,214 245,184" fill="#0c1b36" stroke="#22d3ee" stroke-width="1.3"/>' +
                    '<polygon points="320,128 395,98 395,184 320,214" fill="url(#twinGradMain)" stroke="#38bdf8" stroke-width="1.3"/>' +
                    // Holographic AI Core Crown
                    '<circle cx="320" cy="54" r="14" fill="url(#twinGradCyan)" stroke="#22d3ee" stroke-width="1.8"/>' +
                    '<circle cx="320" cy="54" r="5" fill="#ecfeff"/>' +
                    '<text x="320" y="282" fill="#cbd5e1" font-size="12" font-family="Inter,sans-serif" text-anchor="middle">' +
                        escapeHtml(t.activeCentres + "/" + t.totalCentres + " Centres · " + t.presentStudents + "/" + t.totalStudents + " Present (" + t.attendancePct + "%) · Holographic Mode") +
                    '</text>' +
                '</svg>' +
            '</div>';
    }

    function setupVisibilityObservers(viewportWrap) {
        document.addEventListener("visibilitychange", function () {
            state.isTabHidden = document.hidden;
            if (state.isTabHidden) stopLoop();
            else startLoop();
        });

        if ("IntersectionObserver" in window && viewportWrap) {
            state.visObserver = new IntersectionObserver(function (entries) {
                entries.forEach(function (entry) {
                    state.isOffscreen = !entry.isIntersecting;
                    if (state.isOffscreen) stopLoop();
                    else startLoop();
                });
            }, { threshold: 0.05 });
            state.visObserver.observe(viewportWrap);
        }
    }

    function init(options) {
        options = options || {};
        var container = typeof options.container === "string"
            ? document.getElementById(options.container)
            : (options.container || document.getElementById("campus3dCanvasHost"));
        var tooltipEl = typeof options.tooltip === "string"
            ? document.getElementById(options.tooltip)
            : (options.tooltip || document.getElementById("campus3dTooltip"));

        if (!container || state.initialized || state.initializing) return;
        state.initializing = true;
        state.container = container;
        state.tooltipEl = tooltipEl || null;
        if (options.telemetry) {
            updateData(options.telemetry);
        }

        var viewportWrap = container.closest(".twin-viewport-wrap") || container;

        function startRenderPipeline() {
            if (!hasWebGLSupport()) {
                renderFallbackTwin(container);
                state.initialized = true;
                state.initializing = false;
                return;
            }
            loadThreeScript()
                .then(function () {
                    if (!document.body.contains(container)) return;
                    buildThreeScene(container);
                    setupVisibilityObservers(viewportWrap);
                    state.initialized = true;
                    state.initializing = false;
                })
                .catch(function () {
                    renderFallbackTwin(container);
                    state.initialized = true;
                    state.initializing = false;
                });
        }

        // Lazy-load Three.js when 3D viewport comes within 120px of view
        if ("IntersectionObserver" in window) {
            var lazyBoot = new IntersectionObserver(function (entries) {
                entries.forEach(function (entry) {
                    if (entry.isIntersecting) {
                        lazyBoot.disconnect();
                        startRenderPipeline();
                    }
                });
            }, { rootMargin: "120px" });
            lazyBoot.observe(viewportWrap);
        } else {
            startRenderPipeline();
        }
    }

    function updateData(newTelemetry) {
        if (!newTelemetry || typeof newTelemetry !== "object") return;
        state.telemetry = {
            totalCentres: Number(newTelemetry.totalCentres) || 0,
            activeCentres: Number(newTelemetry.activeCentres) || 0,
            totalStudents: Number(newTelemetry.totalStudents) || 0,
            presentStudents: Number(newTelemetry.presentStudents) || 0,
            attendancePct: Number(newTelemetry.attendancePct) || 0,
            complianceScore: Number(newTelemetry.complianceScore) || 0,
            faceReadyCount: Number(newTelemetry.faceReadyCount) || 0,
            centres: Array.isArray(newTelemetry.centres) ? newTelemetry.centres : []
        };

        if (state.mode === "three" && window.THREE) {
            rebuildCentreNodes(window.THREE);
        } else if (state.mode === "fallback" && state.container) {
            renderFallbackTwin(state.container);
        }
    }

    function setPreset(name) {
        var preset = CAMERA_PRESETS[name] || CAMERA_PRESETS.overview;
        state.targetSpherical.theta = preset.theta;
        state.targetSpherical.phi = preset.phi;
        state.targetSpherical.radius = preset.radius;
    }

    function toggleAutoOrbit(forceVal) {
        state.autoOrbit = typeof forceVal === "boolean" ? forceVal : !state.autoOrbit;
        return state.autoOrbit;
    }

    function destroy() {
        stopLoop();
        if (state.resizeObserver) state.resizeObserver.disconnect();
        if (state.visObserver) state.visObserver.disconnect();
        if (state.scene) disposeGroup(state.scene);
        if (state.renderer) state.renderer.dispose();
        state.initialized = false;
        state.initializing = false;
        state.mode = "idle";
    }

    window.Campus3DTwin = {
        init: init,
        updateData: updateData,
        setPreset: setPreset,
        toggleAutoOrbit: toggleAutoOrbit,
        resetCamera: function () { setPreset("overview"); },
        destroy: destroy,
        getMode: function () { return state.mode; }
    };
})();
