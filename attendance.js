// ==========================================================
// SMART SCHOOL ERP - AI COLLEGE LAB FACE ATTENDANCE SYSTEM
// File: attendance.js
// High-speed, stabilized face recognition engine with singleton
// model caching, quality gating, multi-frame consensus,
// duplicate session prevention, and manual fallback support.
// ==========================================================

(function () {
    "use strict";

    // ---------- DOM Elements ----------
    const video = document.getElementById("video");
    const faceOverlay = document.getElementById("faceOverlay");
    const cameraBox = document.getElementById("cameraBox");
    const recognitionStateBadge = document.getElementById("recognitionStateBadge");
    const recognitionStateText = document.getElementById("recognitionStateText");
    const cameraMessage = document.getElementById("cameraMessage");

    const startCameraBtn = document.getElementById("startCamera");
    const stopCameraBtn = document.getElementById("stopCamera");
    const attendanceSessionSelect = document.getElementById("attendanceSession");
    const toggleManualFallbackBtn = document.getElementById("toggleManualFallbackBtn");

    // Manual Fallback elements
    const manualFallbackPanel = document.getElementById("manualFallbackPanel");
    const manualFallbackStudent = document.getElementById("manualFallbackStudent");
    const manualFallbackStatus = document.getElementById("manualFallbackStatus");
    const manualFallbackNotes = document.getElementById("manualFallbackNotes");
    const manualFallbackMsg = document.getElementById("manualFallbackMsg");
    const submitManualFallbackBtn = document.getElementById("submitManualFallbackBtn");

    // Real-Time recognized info elements
    const studentIdEl = document.getElementById("studentId");
    const studentNameEl = document.getElementById("studentName");
    const studentDeptEl = document.getElementById("studentDept");
    const studentSemEl = document.getElementById("studentSem");
    const studentCentreEl = document.getElementById("studentCentre");
    const statusEl = document.getElementById("status");

    const attendanceTable = document.getElementById("attendanceTable");
    const attendanceRecordCount = document.getElementById("attendanceRecordCount");

    // Registration inputs
    const registerStudentId = document.getElementById("registerStudentId");
    const registerStudentName = document.getElementById("registerStudentName");
    const registerStudentCourse = document.getElementById("registerStudentCourse");
    const registerStudentClass = document.getElementById("registerStudentClass");
    const registerStudentSection = document.getElementById("registerStudentSection");
    const registerStudentRollNo = document.getElementById("registerStudentRollNo");
    const registerCentreId = document.getElementById("registerCentreId");
    const enrolledStudentsList = document.getElementById("enrolledStudentsList");

    // Preview Card
    const studentVerifyCard = document.getElementById("studentVerifyCard");
    const verifyCardAvatar = document.getElementById("verifyCardAvatar");
    const verifyCardName = document.getElementById("verifyCardName");
    const verifyCardId = document.getElementById("verifyCardId");
    const verifyCardDept = document.getElementById("verifyCardDept");
    const verifyCardSem = document.getElementById("verifyCardSem");
    const verifyCardBadge = document.getElementById("verifyCardBadge");

    const verifyStudentBtn = document.getElementById("verifyStudentBtn");
    const registerFaceBtn = document.getElementById("registerFace");
    const recognitionMessage = document.getElementById("recognitionMessage");

    // ---------- Constants & Tuning Parameters ----------
    const MODEL_URL = "https://justadudewhohacks.github.io/face-api.js/models";
    const STUDENT_KEY = (window.ERP && window.ERP.KEYS && window.ERP.KEYS.STUDENTS) || "registeredFaces";
    const ATTENDANCE_KEY = (window.ERP && window.ERP.KEYS && window.ERP.KEYS.RECORDS) || "faceAttendanceRecords";

    const CONFIG = {
        DETECTOR_INPUT_SIZE: 320,
        TRACK_INPUT_SIZE: 224,
        DETECTOR_SCORE_THRESHOLD: 0.50,
        MIN_RECOGNITION_SCORE: 0.56,
        MIN_FACE_PIXELS: 68,
        MIN_BRIGHTNESS: 32,
        MAX_BRIGHTNESS: 246,
        FRAME_MIN_LUMA: 22,
        MATCH_HIGH_CONF_THRESHOLD: 0.39,
        MATCH_STRICT_THRESHOLD: 0.44,
        MATCH_SOFT_THRESHOLD: 0.47,
        MIN_DISCRIMINATION_MARGIN: 0.055,
        STRONG_MARGIN: 0.08,
        CONSENSUS_WINDOW_MS: 2400,
        UNKNOWN_FRAMES_REQUIRED: 3,
        MISS_HYSTERESIS_FRAMES: 4,
        RECOGNIZED_HOLD_MS: 3000,
        ACTIVE_LOOP_DELAY_MS: 140,
        COOLDOWN_LOOP_DELAY_MS: 180,
        IDLE_LOOP_DELAY_MS: 220
    };

    // ---------- Runtime State ----------
    let cameraStream = null;
    let modelsLoaded = false;
    let modelsLoadPromise = null;
    let modelsWarmedUp = false;
    let isStartingCamera = false;
    let recognitionTimeout = null;
    let activeLoopToken = 0;

    let cachedFaceDB = null;
    let faceCacheDirty = true;

    let holdUntil = 0;
    let heldStudent = null;
    let heldStatusText = "";
    let heldStatusColor = "#059669";
    let heldLastBox = null;
    let heldExitFrames = 0;

    const sessionMarkedLocks = new Set();
    const inFlightAttendanceSaves = new Set();

    // Reusable tiny offscreen canvas for <0.1ms brightness sampling
    let lumaCanvas = null;
    let lumaCtx = null;

    // Track last drawn overlay dimensions to avoid resetting canvas state unnecessarily
    let lastOverlayW = 0;
    let lastOverlayH = 0;

    // ==========================================================
    // PURE MATCHING, GEOMETRY, QUALITY & CONSENSUS ENGINE
    // (Exposed via window.FaceTerminalEngine for verification)
    // ==========================================================
    function euclideanDistance(a, b) {
        if (!a || !b || a.length !== b.length) return Infinity;
        let sum = 0;
        for (let i = 0; i < a.length; i++) {
            const diff = a[i] - b[i];
            sum += diff * diff;
        }
        return Math.sqrt(sum);
    }

    function distanceToConfidence(distance) {
        if (!isFinite(distance) || distance < 0) return 0;
        // Exact cosine similarity conversion for L2-normalized 128D embeddings
        const cosineSim = 1 - (distance * distance) / 2;
        return Math.max(0, Math.min(99, Math.round(cosineSim * 100)));
    }

    function isValidDescriptorArray(arr) {
        if (!arr || arr.length !== 128) return false;
        for (let i = 0; i < 128; i++) {
            if (typeof arr[i] !== "number" || !isFinite(arr[i])) return false;
        }
        return true;
    }

    function normalizeDescriptor(arr) {
        let normSq = 0;
        for (let i = 0; i < arr.length; i++) normSq += arr[i] * arr[i];
        const norm = Math.sqrt(normSq) || 1;
        const out = new Float32Array(arr.length);
        for (let i = 0; i < arr.length; i++) out[i] = arr[i] / norm;
        return out;
    }

    function buildDescriptorEntries(students) {
        const list = Array.isArray(students) ? students : [];
        const entries = [];
        const byId = new Map();

        for (let i = 0; i < list.length; i++) {
            const stu = list[i];
            if (!stu || !stu.id) continue;

            const templates = [];
            if (isValidDescriptorArray(stu.descriptor)) {
                templates.push(new Float32Array(stu.descriptor));
            }
            if (Array.isArray(stu.descriptors)) {
                for (let j = 0; j < stu.descriptors.length; j++) {
                    if (isValidDescriptorArray(stu.descriptors[j])) {
                        templates.push(new Float32Array(stu.descriptors[j]));
                    }
                }
            }

            if (templates.length > 0) {
                const sidKey = String(stu.id).trim().toLowerCase();
                byId.set(sidKey, stu);
                entries.push({
                    studentId: stu.id,
                    studentIdKey: sidKey,
                    student: stu,
                    descriptors: templates
                });
            }
        }

        return { entries, byId, builtAt: Date.now() };
    }

    function matchDescriptor(queryDescriptor, entries, opts) {
        const cfg = Object.assign({}, CONFIG, opts || {});
        if (!queryDescriptor || queryDescriptor.length !== 128) {
            return { matched: false, reason: "INVALID_QUERY", confidence: 0 };
        }
        if (!Array.isArray(entries) || entries.length === 0) {
            return { matched: false, reason: "NO_PROFILES", confidence: 0 };
        }

        let best = null;
        let secondBest = null;

        for (let i = 0; i < entries.length; i++) {
            const entry = entries[i];
            let minStudentDist = Infinity;

            for (let t = 0; t < entry.descriptors.length; t++) {
                const d = euclideanDistance(queryDescriptor, entry.descriptors[t]);
                if (d < minStudentDist) minStudentDist = d;
            }

            if (!best || minStudentDist < best.distance) {
                if (best && best.studentIdKey !== entry.studentIdKey) {
                    secondBest = best;
                }
                best = {
                    student: entry.student,
                    studentId: entry.studentId,
                    studentIdKey: entry.studentIdKey,
                    distance: minStudentDist
                };
            } else if (entry.studentIdKey !== best.studentIdKey && (!secondBest || minStudentDist < secondBest.distance)) {
                secondBest = {
                    student: entry.student,
                    studentId: entry.studentId,
                    studentIdKey: entry.studentIdKey,
                    distance: minStudentDist
                };
            }
        }

        if (!best) {
            return { matched: false, reason: "UNKNOWN", confidence: 0 };
        }

        const confidence = distanceToConfidence(best.distance);
        const margin = secondBest ? (secondBest.distance - best.distance) : 1.0;

        if (best.distance > cfg.MATCH_SOFT_THRESHOLD) {
            return {
                matched: false,
                reason: "UNKNOWN",
                distance: best.distance,
                margin,
                confidence
            };
        }

        // Prevent mistaking similar-looking students when separation margin is too small
        if (secondBest && best.distance > 0.35 && margin < cfg.MIN_DISCRIMINATION_MARGIN) {
            return {
                matched: false,
                uncertain: true,
                reason: "AMBIGUOUS",
                distance: best.distance,
                margin,
                confidence
            };
        }

        let requiredFrames = 3;
        if (best.distance <= cfg.MATCH_HIGH_CONF_THRESHOLD && (!secondBest || margin >= cfg.STRONG_MARGIN)) {
            requiredFrames = 2;
        } else if (best.distance <= cfg.MATCH_STRICT_THRESHOLD && (!secondBest || margin >= cfg.MIN_DISCRIMINATION_MARGIN)) {
            requiredFrames = 2;
        } else if (secondBest && margin < cfg.STRONG_MARGIN) {
            // Borderline distance with modest separation: deny uncertain match
            return {
                matched: false,
                uncertain: true,
                reason: "LOW_MARGIN",
                distance: best.distance,
                margin,
                confidence
            };
        }

        return {
            matched: true,
            student: best.student,
            studentId: best.studentId,
            distance: best.distance,
            margin,
            confidence,
            requiredFrames
        };
    }

    function computeCoverTransform(videoW, videoH, containerW, containerH) {
        if (!videoW || !videoH || !containerW || !containerH) {
            return { scale: 1, offsetX: 0, offsetY: 0 };
        }
        const scale = Math.max(containerW / videoW, containerH / videoH);
        const scaledW = videoW * scale;
        const scaledH = videoH * scale;
        return {
            scale,
            offsetX: (containerW - scaledW) / 2,
            offsetY: (containerH - scaledH) / 2
        };
    }

    function mapBoxToOverlay(box, videoW, videoH, containerW, containerH) {
        const tf = computeCoverTransform(videoW, videoH, containerW, containerH);
        return {
            x: box.x * tf.scale + tf.offsetX,
            y: box.y * tf.scale + tf.offsetY,
            width: box.width * tf.scale,
            height: box.height * tf.scale
        };
    }

    function evaluateQuality(params) {
        const box = params.box;
        const score = params.score;
        const videoW = params.videoW;
        const videoH = params.videoH;
        const luma = params.luma;
        const cfg = Object.assign({}, CONFIG, params.config || {});

        if (!box) {
            return { ok: false, code: "NO_FACE", message: "Looking for face..." };
        }
        if (box.width < cfg.MIN_FACE_PIXELS || box.height < cfg.MIN_FACE_PIXELS) {
            return { ok: false, code: "TOO_FAR", message: "Move closer to the camera" };
        }
        const marginAllowX = box.width * 0.18;
        const marginAllowY = box.height * 0.18;
        if (box.x < -marginAllowX || box.y < -marginAllowY ||
            (box.x + box.width) > (videoW + marginAllowX) ||
            (box.y + box.height) > (videoH + marginAllowY)) {
            return { ok: false, code: "CLIPPED", message: "Center your face inside the frame" };
        }
        if (typeof score === "number" && score < cfg.MIN_RECOGNITION_SCORE) {
            return { ok: false, code: "LOW_SCORE", message: "Face unclear — hold steady and look at camera" };
        }
        if (typeof luma === "number") {
            if (luma < cfg.MIN_BRIGHTNESS) {
                return { ok: false, code: "TOO_DARK", message: "Insufficient lighting — brighten face area" };
            }
            if (luma > cfg.MAX_BRIGHTNESS) {
                return { ok: false, code: "OVEREXPOSED", message: "Too much glare — adjust lighting" };
            }
        }
        return { ok: true, code: "OK", message: "Face quality good" };
    }

    function createConsensusTracker(opts) {
        const cfg = Object.assign({}, CONFIG, opts || {});
        let positiveWindow = [];
        let unknownStreak = 0;
        let missStreak = 0;

        return {
            recordMatch(studentId, distance, confidence, requiredFrames, nowMs) {
                const ts = nowMs || Date.now();
                missStreak = 0;
                unknownStreak = 0;

                const sidKey = String(studentId || "").trim().toLowerCase();
                positiveWindow = positiveWindow.filter(p => (ts - p.ts) <= cfg.CONSENSUS_WINDOW_MS);
                positiveWindow.push({ sidKey, studentId, distance, confidence, ts });

                const sameStudentSamples = positiveWindow.filter(p => p.sidKey === sidKey);
                const avgDist = sameStudentSamples.reduce((s, p) => s + p.distance, 0) / sameStudentSamples.length;
                const bestConf = Math.max.apply(null, sameStudentSamples.map(p => p.confidence));
                const needed = Math.max(2, requiredFrames || 2);

                // Must match required count AND average distance must remain within strict/soft tolerance
                const confirmed = sameStudentSamples.length >= needed && avgDist <= cfg.MATCH_SOFT_THRESHOLD;
                return {
                    confirmed,
                    count: sameStudentSamples.length,
                    needed,
                    avgDistance: avgDist,
                    confidence: bestConf
                };
            },
            recordUnknown() {
                missStreak = 0;
                unknownStreak += 1;
                // Only clear positive window after 2 consecutive misses/unknowns to prevent single-frame stutter
                if (unknownStreak >= 2) {
                    positiveWindow = [];
                }
                return {
                    unknownStreak,
                    confirmedUnknown: unknownStreak >= cfg.UNKNOWN_FRAMES_REQUIRED
                };
            },
            recordMiss() {
                missStreak += 1;
                if (missStreak >= 3) {
                    positiveWindow = [];
                    unknownStreak = 0;
                }
                return {
                    missStreak,
                    shouldResetDisplay: missStreak >= cfg.MISS_HYSTERESIS_FRAMES
                };
            },
            reset() {
                positiveWindow = [];
                unknownStreak = 0;
                missStreak = 0;
            }
        };
    }

    const consensus = createConsensusTracker();

    // Expose pure engine utilities cleanly for automated diagnostics/testing
    window.FaceTerminalEngine = {
        CONFIG,
        euclideanDistance,
        distanceToConfidence,
        isValidDescriptorArray,
        normalizeDescriptor,
        buildDescriptorEntries,
        matchDescriptor,
        computeCoverTransform,
        mapBoxToOverlay,
        evaluateQuality,
        createConsensusTracker
    };

    // ==========================================================
    // UI STATUS & OVERLAY HELPERS
    // ==========================================================
    function setTerminalState(stateKey, badgeLabel, detailText) {
        if (recognitionStateBadge && recognitionStateText) {
            recognitionStateBadge.className = "camera-state-badge state-" + stateKey;
            recognitionStateText.textContent = badgeLabel;
        }
        if (cameraMessage && detailText !== undefined) {
            cameraMessage.textContent = detailText;
        }
    }

    function ensureOverlayDimensions() {
        if (!faceOverlay || !cameraBox) return { w: 640, h: 480 };
        const w = cameraBox.clientWidth || video.clientWidth || 540;
        const h = cameraBox.clientHeight || video.clientHeight || 380;
        if (faceOverlay.width !== w || faceOverlay.height !== h || lastOverlayW !== w || lastOverlayH !== h) {
            faceOverlay.width = w;
            faceOverlay.height = h;
            lastOverlayW = w;
            lastOverlayH = h;
        }
        return { w, h };
    }

    function clearOverlay() {
        if (!faceOverlay) return;
        const ctx = faceOverlay.getContext("2d");
        if (ctx) ctx.clearRect(0, 0, faceOverlay.width, faceOverlay.height);
    }

    function drawOverlayBox(videoBox, label, tone) {
        if (!faceOverlay || !video || !videoBox) return;
        const dims = ensureOverlayDimensions();
        const ctx = faceOverlay.getContext("2d");
        if (!ctx) return;

        ctx.clearRect(0, 0, dims.w, dims.h);

        const vw = video.videoWidth || 640;
        const vh = video.videoHeight || 480;
        const mapped = mapBoxToOverlay(videoBox, vw, vh, dims.w, dims.h);

        const palette = {
            scanning: { stroke: "#3b82f6", bg: "rgba(37, 99, 235, 0.90)" },
            recognizing: { stroke: "#0ea5e9", bg: "rgba(2, 132, 199, 0.90)" },
            verified: { stroke: "#10b981", bg: "rgba(5, 150, 105, 0.92)" },
            warning: { stroke: "#f59e0b", bg: "rgba(217, 119, 6, 0.92)" },
            failed: { stroke: "#ef4444", bg: "rgba(220, 38, 38, 0.92)" }
        };
        const colors = palette[tone] || palette.scanning;

        const x = mapped.x;
        const y = mapped.y;
        const w = mapped.width;
        const h = mapped.height;

        ctx.save();
        ctx.strokeStyle = colors.stroke;
        ctx.lineWidth = 2.5;
        ctx.strokeRect(x, y, w, h);

        // Crisp corner brackets
        const cornerLen = Math.max(10, Math.min(20, Math.round(Math.min(w, h) * 0.2)));
        ctx.lineWidth = 4;
        ctx.beginPath();
        // Top-left
        ctx.moveTo(x, y + cornerLen); ctx.lineTo(x, y); ctx.lineTo(x + cornerLen, y);
        // Top-right
        ctx.moveTo(x + w - cornerLen, y); ctx.lineTo(x + w, y); ctx.lineTo(x + w, y + cornerLen);
        // Bottom-right
        ctx.moveTo(x + w, y + h - cornerLen); ctx.lineTo(x + w, y + h); ctx.lineTo(x + w - cornerLen, y + h);
        // Bottom-left
        ctx.moveTo(x + cornerLen, y + h); ctx.lineTo(x, y + h); ctx.lineTo(x, y + h - cornerLen);
        ctx.stroke();

        // Crisp label tag above (or inside top if near upper edge)
        if (label) {
            ctx.font = "600 12px Inter, system-ui, sans-serif";
            const textMetrics = ctx.measureText(label);
            const padX = 8;
            const boxH = 22;
            const boxW = Math.min(dims.w - 8, textMetrics.width + padX * 2);
            const labelX = Math.max(4, Math.min(dims.w - boxW - 4, x));
            const labelY = (y - boxH - 4 >= 4) ? (y - boxH - 4) : (y + 4);

            ctx.fillStyle = colors.bg;
            if (ctx.roundRect) {
                ctx.beginPath();
                ctx.roundRect(labelX, labelY, boxW, boxH, 6);
                ctx.fill();
            } else {
                ctx.fillRect(labelX, labelY, boxW, boxH);
            }

            ctx.fillStyle = "#ffffff";
            ctx.fillText(label, labelX + padX, labelY + 15);
        }
        ctx.restore();
    }

    function sampleLuma(sourceVideo, cropBox) {
        try {
            if (!sourceVideo || sourceVideo.readyState < 2 || !sourceVideo.videoWidth) return null;
            if (!lumaCanvas) {
                lumaCanvas = document.createElement("canvas");
                lumaCanvas.width = 24;
                lumaCanvas.height = 24;
                lumaCtx = lumaCanvas.getContext("2d", { willReadFrequently: true });
            }
            if (!lumaCtx) return null;

            const vw = sourceVideo.videoWidth;
            const vh = sourceVideo.videoHeight;

            if (cropBox) {
                const sx = Math.max(0, Math.floor(cropBox.x));
                const sy = Math.max(0, Math.floor(cropBox.y));
                const sw = Math.max(1, Math.min(vw - sx, Math.floor(cropBox.width)));
                const sh = Math.max(1, Math.min(vh - sy, Math.floor(cropBox.height)));
                lumaCtx.drawImage(sourceVideo, sx, sy, sw, sh, 0, 0, 24, 24);
            } else {
                // Center 60% ROI for whole-frame obstruction check
                const sx = Math.floor(vw * 0.2);
                const sy = Math.floor(vh * 0.2);
                const sw = Math.max(1, Math.floor(vw * 0.6));
                const sh = Math.max(1, Math.floor(vh * 0.6));
                lumaCtx.drawImage(sourceVideo, sx, sy, sw, sh, 0, 0, 24, 24);
            }

            const data = lumaCtx.getImageData(0, 0, 24, 24).data;
            let total = 0;
            const pxCount = data.length / 4;
            for (let i = 0; i < data.length; i += 4) {
                total += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
            }
            return total / pxCount;
        } catch (e) {
            return null;
        }
    }

    // ==========================================================
    // SINGLETON MODEL LOADER & WEBGPU/WEBGL WARMUP
    // ==========================================================
    async function warmupModels() {
        if (modelsWarmedUp || typeof faceapi === "undefined") return;
        modelsWarmedUp = true;
        try {
            const c = document.createElement("canvas");
            c.width = 150;
            c.height = 150;
            const ctx = c.getContext("2d");
            if (ctx) {
                ctx.fillStyle = "#808080";
                ctx.fillRect(0, 0, 150, 150);
            }
            // Compile TinyFaceDetector and ResNet34 Recognition kernels ahead of time
            await Promise.allSettled([
                faceapi.detectSingleFace(c, new faceapi.TinyFaceDetectorOptions({ inputSize: CONFIG.DETECTOR_INPUT_SIZE, scoreThreshold: 0.5 })),
                faceapi.computeFaceDescriptor(c)
            ]);
        } catch (e) {
            // Warm-up failure is non-fatal
        }
    }

    async function loadModels(showStatus) {
        if (modelsLoaded) return true;
        if (modelsLoadPromise) return modelsLoadPromise;

        if (typeof faceapi === "undefined") {
            setTerminalState("failed", "Engine Error", "Face recognition library failed to load. Check internet connection.");
            throw new Error("faceapi library is not loaded.");
        }

        modelsLoadPromise = (async function () {
            if (showStatus) {
                setTerminalState("loading", "Loading Models...", "Loading AI face recognition models (one-time load)...");
            }

            // Prefer WebGL backend for 10x+ faster inference when available
            try {
                if (faceapi.tf && typeof faceapi.tf.getBackend === "function" && faceapi.tf.getBackend() !== "webgl") {
                    await faceapi.tf.setBackend("webgl");
                    await faceapi.tf.ready();
                }
            } catch (backendErr) {
                // Keep default backend if WebGL is unavailable
            }

            // Parallel load of all 3 required models
            await Promise.all([
                faceapi.nets.tinyFaceDetector.loadFromUri(MODEL_URL),
                faceapi.nets.faceLandmark68Net.loadFromUri(MODEL_URL),
                faceapi.nets.faceRecognitionNet.loadFromUri(MODEL_URL)
            ]);

            modelsLoaded = true;
            await warmupModels();

            if (showStatus && !cameraStream) {
                setTerminalState("idle", "Models Ready", "AI models loaded & cached. Click 'Start Camera' to begin.");
            }
            return true;
        })().catch(function (err) {
            modelsLoadPromise = null;
            modelsLoaded = false;
            throw err;
        });

        return modelsLoadPromise;
    }

    function preloadModelsQuietly() {
        if (modelsLoaded || modelsLoadPromise || typeof faceapi === "undefined") return;
        loadModels(false).catch(function (err) {
            console.warn("[Face Terminal] Background model preload deferred:", err && err.message);
        });
    }

    // ==========================================================
    // ENROLLED STUDENT DATABASE & DESCRIPTOR CACHE
    // ==========================================================
    function getRegisteredFaces() {
        if (window.ERP && typeof window.ERP.getStudentsSafe === "function") {
            return window.ERP.getStudentsSafe();
        }
        try {
            const parsed = JSON.parse(localStorage.getItem(STUDENT_KEY) || "[]");
            return Array.isArray(parsed) ? parsed : [];
        } catch (e) {
            console.error("Error reading registered faces:", e);
            return [];
        }
    }

    function invalidateFaceCache() {
        faceCacheDirty = true;
        cachedFaceDB = null;
    }

    function getFaceDatabase() {
        if (!faceCacheDirty && cachedFaceDB) {
            return cachedFaceDB;
        }
        const students = getRegisteredFaces();
        cachedFaceDB = buildDescriptorEntries(students);
        cachedFaceDB.totalStudents = students.length;
        faceCacheDirty = false;
        return cachedFaceDB;
    }

    function getActiveSession() {
        return (attendanceSessionSelect && attendanceSessionSelect.value) ? attendanceSessionSelect.value.trim() : "Regular Session";
    }

    function getRecordSession(rec) {
        return (rec && rec.session && String(rec.session).trim()) ? String(rec.session).trim() : "Regular Session";
    }

    function getLockKey(studentId, canonicalDate, sessionName) {
        return String(canonicalDate || "") + "|" + String(sessionName || "Regular Session").toLowerCase() + "|" + String(studentId || "").trim().toLowerCase();
    }

    function isStudentMarkedInRecords(studentId, canonicalDate, sessionName) {
        const lockKey = getLockKey(studentId, canonicalDate, sessionName);
        if (sessionMarkedLocks.has(lockKey)) return true;

        let records = [];
        try {
            records = JSON.parse(localStorage.getItem(ATTENDANCE_KEY) || "[]");
        } catch (e) {
            records = [];
        }
        if (!Array.isArray(records)) return false;

        const targetSid = String(studentId || "").trim().toLowerCase();
        const targetSession = String(sessionName || "Regular Session").trim().toLowerCase();

        return records.some(function (record) {
            if (!record || typeof record !== "object") return false;
            const recSid = (window.ERP && window.ERP.getAttendanceRecordStudentId)
                ? window.ERP.getAttendanceRecordStudentId(record)
                : String(record.studentId || record.id || "").trim();
            if (recSid.toLowerCase() !== targetSid) return false;

            const recDate = (window.ERP && window.ERP.normalizeDate)
                ? window.ERP.normalizeDate(record.date || record.canonicalDate || record.time)
                : (record.date || record.canonicalDate);
            if (recDate !== canonicalDate) return false;

            const recSess = getRecordSession(record).toLowerCase();
            return recSess === targetSession;
        });
    }

    // ==========================================================
    // POPULATE DROPDOWNS & AUTO-FILL
    // ==========================================================
    function populateEnrolledStudentsDatalist() {
        const students = getRegisteredFaces();

        if (enrolledStudentsList) {
            enrolledStudentsList.innerHTML = "";
            students.forEach(student => {
                const opt = document.createElement("option");
                opt.value = student.name;
                const prog = student.course || student.programme || "";
                const dept = student.studentClass || student.department || "";
                const label = [dept, prog].filter(Boolean).join(" · ");
                opt.label = label || student.id;
                opt.setAttribute("data-id", student.id);
                enrolledStudentsList.appendChild(opt);
            });
        }

        if (manualFallbackStudent) {
            const prev = manualFallbackStudent.value;
            manualFallbackStudent.innerHTML = '<option value="">-- Select Registered Student --</option>';
            students.forEach(student => {
                const opt = document.createElement("option");
                opt.value = student.id;
                const dept = student.studentClass || student.department || "";
                opt.textContent = student.id + " - " + student.name + (dept ? " (" + dept + ")" : "");
                manualFallbackStudent.appendChild(opt);
            });
            if (prev) manualFallbackStudent.value = prev;
        }
    }

    function autoFillStudentDetails(enteredValue) {
        const clean = String(enteredValue || "").trim().toLowerCase();
        if (!clean) {
            if (studentVerifyCard) studentVerifyCard.style.display = "none";
            if (registerStudentId) delete registerStudentId.dataset.selectedId;
            return;
        }

        const students = getRegisteredFaces();
        const student = students.find(s =>
            String(s.name || "").toLowerCase() === clean ||
            String(s.id || "").toLowerCase() === clean ||
            String(s.rollNumber || "").toLowerCase() === clean
        ) || students.find(s =>
            s.name && s.name.toLowerCase().includes(clean)
        );

        if (student) {
            if (registerStudentId) registerStudentId.dataset.selectedId = student.id;
            if (registerStudentName) registerStudentName.value = student.name || "";
            if (registerStudentCourse) registerStudentCourse.value = student.course || student.programme || "";
            if (registerStudentClass) registerStudentClass.value = student.studentClass || student.department || "";
            if (registerStudentSection) registerStudentSection.value = student.section || student.semester || "";
            if (registerStudentRollNo) registerStudentRollNo.value = student.rollNumber || "";
            if (registerCentreId && student.centreId) registerCentreId.value = student.centreId;

            if (studentVerifyCard) {
                studentVerifyCard.style.display = "flex";
                if (verifyCardName) verifyCardName.innerText = student.name || "Student Name";
                if (verifyCardId) verifyCardId.innerText = student.id;
                if (verifyCardDept) {
                    const prog = student.course || student.programme || "";
                    const dept = student.studentClass || student.department || "";
                    verifyCardDept.innerText = (dept && prog) ? (dept + " · " + prog) : (dept || prog || "-");
                }
                if (verifyCardSem) {
                    const sem = student.section || student.semester || "";
                    const roll = student.rollNumber ? (" · Reg No: " + student.rollNumber) : "";
                    verifyCardSem.innerText = (sem + roll) || "-";
                }

                if (verifyCardAvatar) {
                    if (student.photo) {
                        verifyCardAvatar.innerHTML = '<img src="' + student.photo + '" alt="' + (student.name || "") + '">';
                    } else {
                        const initials = (student.name || "ST").split(" ").map(w => w[0]).slice(0, 2).join("").toUpperCase();
                        verifyCardAvatar.innerText = initials;
                    }
                }

                const hasFace = (window.ERP && ERP.hasRegisteredFace)
                    ? ERP.hasRegisteredFace(student)
                    : (student.faceRegistered === true || isValidDescriptorArray(student.descriptor));

                if (verifyCardBadge) {
                    if (hasFace) {
                        verifyCardBadge.className = "verify-status-badge registered";
                        verifyCardBadge.innerHTML = '<i class="fa-solid fa-circle-check"></i> Face Enrolled';
                        setVerificationFeedback("Face Already Enrolled for " + student.name + ".", "warning");
                    } else {
                        verifyCardBadge.className = "verify-status-badge";
                        verifyCardBadge.innerHTML = '<i class="fa-solid fa-wand-magic-sparkles"></i> Ready to Capture Face';
                        setVerificationFeedback("Student verified: " + student.name + ". Start camera & click 'Capture & Register Face'.", "success");
                    }
                }
            }
        } else {
            if (studentVerifyCard) studentVerifyCard.style.display = "none";
            if (registerStudentId) delete registerStudentId.dataset.selectedId;
        }
    }

    if (registerStudentId) {
        registerStudentId.addEventListener("input", function () {
            autoFillStudentDetails(registerStudentId.value);
        });
        registerStudentId.addEventListener("change", function () {
            autoFillStudentDetails(registerStudentId.value);
        });
    }

    // ==========================================================
    // CAMERA INITIALIZATION, RECOVERY & SHUTDOWN
    // ==========================================================
    async function acquireMediaStream() {
        if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== "function") {
            throw new Error("UNSUPPORTED_MEDIA");
        }
        try {
            return await navigator.mediaDevices.getUserMedia({
                video: {
                    facingMode: "user",
                    width: { ideal: 640 },
                    height: { ideal: 480 },
                    frameRate: { ideal: 30, max: 30 }
                },
                audio: false
            });
        } catch (err) {
            if (err && (err.name === "OverconstrainedError" || err.name === "ConstraintNotSatisfiedError")) {
                return await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
            }
            throw err;
        }
    }

    function teardownCamera(statusMsg, badgeStateKey, badgeText) {
        activeLoopToken += 1;
        if (recognitionTimeout) {
            clearTimeout(recognitionTimeout);
            recognitionTimeout = null;
        }

        if (cameraStream) {
            cameraStream.getTracks().forEach(track => {
                try { track.stop(); } catch (e) {}
            });
            cameraStream = null;
        }

        if (video) video.srcObject = null;
        if (faceOverlay) {
            clearOverlay();
            faceOverlay.style.display = "none";
        }
        lastOverlayW = 0;
        lastOverlayH = 0;
        holdUntil = 0;
        heldStudent = null;
        consensus.reset();

        if (startCameraBtn) startCameraBtn.disabled = false;
        if (stopCameraBtn) stopCameraBtn.disabled = true;

        setTerminalState(
            badgeStateKey || "idle",
            badgeText || "Camera Off",
            statusMsg || "Camera stopped. Click 'Start Camera' to resume."
        );
    }

    if (startCameraBtn) {
        startCameraBtn.addEventListener("click", async function () {
            if (isStartingCamera || cameraStream) return;
            isStartingCamera = true;
            startCameraBtn.disabled = true;

            try {
                setTerminalState("loading", "Initializing...", "Starting camera and preparing face models...");

                // Start models & camera stream concurrently for fastest startup
                const [, stream] = await Promise.all([
                    loadModels(true),
                    acquireMediaStream()
                ]);

                cameraStream = stream;

                // Graceful disconnect recovery listener
                const videoTracks = cameraStream.getVideoTracks();
                if (videoTracks.length > 0) {
                    videoTracks[0].addEventListener("ended", function () {
                        teardownCamera(
                            "Camera disconnected unexpectedly. Click 'Start Camera' to reconnect.",
                            "warning",
                            "Camera Disconnected"
                        );
                    });
                }

                video.srcObject = cameraStream;
                await new Promise(function (resolve) {
                    if (video.readyState >= 1 && video.videoWidth > 0) {
                        resolve();
                    } else {
                        const onMeta = function () {
                            video.removeEventListener("loadedmetadata", onMeta);
                            resolve();
                        };
                        video.addEventListener("loadedmetadata", onMeta);
                        setTimeout(resolve, 1500);
                    }
                });

                await video.play();

                if (faceOverlay) {
                    faceOverlay.style.display = "block";
                    ensureOverlayDimensions();
                }

                if (stopCameraBtn) stopCameraBtn.disabled = false;

                setTerminalState("ready", "Camera Ready", "Camera Ready — Position your face inside the frame.");
                startRecognitionLoop();

            } catch (error) {
                console.error("[Camera Init Error]", error);
                let userMsg = "Unable to initialize camera or AI models.";
                if (error && error.message === "UNSUPPORTED_MEDIA") {
                    userMsg = "Camera access requires a modern browser over HTTPS or localhost.";
                } else if (error && error.name === "NotAllowedError") {
                    userMsg = "Camera permission denied. Allow webcam access in browser settings or use Manual Fallback.";
                } else if (error && error.name === "NotFoundError") {
                    userMsg = "No camera device found. Connect a webcam or use Manual Fallback.";
                } else if (error && error.name === "NotReadableError") {
                    userMsg = "Camera is in use by another application. Close other apps or use Manual Fallback.";
                } else if (error && /faceapi|load|fetch|network/i.test(String(error.message))) {
                    userMsg = "Failed to load face recognition models. Check network connection and retry.";
                }
                teardownCamera(userMsg, "failed", "Camera Error");
                if (manualFallbackPanel && manualFallbackPanel.style.display === "none") {
                    manualFallbackPanel.style.display = "block";
                }
            } finally {
                isStartingCamera = false;
                if (!cameraStream && startCameraBtn) startCameraBtn.disabled = false;
            }
        });
    }

    if (stopCameraBtn) {
        stopCameraBtn.addEventListener("click", function () {
            teardownCamera("Camera Stopped. Click 'Start Camera' to resume.", "idle", "Camera Off");
        });
    }

    window.addEventListener("resize", function () {
        if (cameraStream) ensureOverlayDimensions();
    });

    // ==========================================================
    // STUDENT VERIFICATION & MULTI-FRAME FACE REGISTRATION
    // ==========================================================
    function getEnteredRegistrationDetails() {
        const rawVal = registerStudentId ? registerStudentId.value.trim() : "";
        let selId = (registerStudentId && registerStudentId.dataset.selectedId) ? registerStudentId.dataset.selectedId : "";
        if (!selId && rawVal) {
            const students = getRegisteredFaces();
            const matched = students.find(s =>
                String(s.name || "").toLowerCase() === rawVal.toLowerCase() ||
                String(s.id || "").toLowerCase() === rawVal.toLowerCase()
            );
            if (matched) selId = matched.id;
        }
        return {
            id: selId || rawVal,
            name: registerStudentName ? registerStudentName.value.trim() : "",
            course: registerStudentCourse ? registerStudentCourse.value.trim() : "",
            programme: registerStudentCourse ? registerStudentCourse.value.trim() : "",
            studentClass: registerStudentClass ? registerStudentClass.value.trim() : "",
            department: registerStudentClass ? registerStudentClass.value.trim() : "",
            section: registerStudentSection ? registerStudentSection.value.trim() : "",
            semester: registerStudentSection ? registerStudentSection.value.trim() : "",
            rollNumber: registerStudentRollNo ? registerStudentRollNo.value.trim() : "",
            centreId: registerCentreId ? registerCentreId.value : "C001"
        };
    }

    function setVerificationFeedback(message, statusType) {
        if (!recognitionMessage) return;
        recognitionMessage.innerText = message;
        recognitionMessage.className = "verify-status-box";
        if (statusType === "success") recognitionMessage.classList.add("verify-success");
        else if (statusType === "error") recognitionMessage.classList.add("verify-error");
        else if (statusType === "warning") recognitionMessage.classList.add("verify-warning");
    }

    function verifyEnteredStudent() {
        const details = getEnteredRegistrationDetails();
        if (!window.ERP || typeof window.ERP.verifyStudentForFaceRegistration !== "function") {
            setVerificationFeedback("ERP verification module unavailable.", "error");
            return { valid: false, code: "ERROR", message: "ERP verification module unavailable." };
        }

        const result = window.ERP.verifyStudentForFaceRegistration(details);
        if (result.valid) setVerificationFeedback(result.message, "success");
        else if (result.code === "ALREADY_REGISTERED") setVerificationFeedback(result.message, "warning");
        else setVerificationFeedback(result.message, "error");
        return result;
    }

    if (verifyStudentBtn) {
        verifyStudentBtn.addEventListener("click", function () {
            const result = verifyEnteredStudent();
            if (window.ERP && window.ERP.showToast) {
                window.ERP.showToast(result.message, result.valid ? "success" : (result.code === "ALREADY_REGISTERED" ? "warning" : "danger"));
            }
        });
    }

    if (registerFaceBtn) {
        registerFaceBtn.addEventListener("click", async function () {
            const verification = verifyEnteredStudent();
            if (!verification.valid) {
                if (window.ERP && window.ERP.showToast) {
                    window.ERP.showToast(verification.message, verification.code === "ALREADY_REGISTERED" ? "warning" : "danger");
                }
                return;
            }

            const consentCheckbox = document.getElementById("faceConsentCheckbox");
            if (consentCheckbox && !consentCheckbox.checked) {
                setVerificationFeedback("Please confirm biometric consent before capturing face registration.", "warning");
                if (window.ERP && window.ERP.showToast) {
                    window.ERP.showToast("Biometric consent confirmation is required.", "warning");
                }
                return;
            }

            if (!cameraStream || !video || video.readyState < 2) {
                setVerificationFeedback("Student verified. Please click 'Start Camera' first to capture face.", "warning");
                return;
            }

            const origBtnHtml = registerFaceBtn.innerHTML;
            registerFaceBtn.disabled = true;
            registerFaceBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Capturing Face...';

            try {
                await loadModels(false);
                setVerificationFeedback("Capturing clear biometric samples... Look directly at camera.", "warning");

                const opts = new faceapi.TinyFaceDetectorOptions({
                    inputSize: CONFIG.DETECTOR_INPUT_SIZE,
                    scoreThreshold: CONFIG.DETECTOR_SCORE_THRESHOLD
                });

                const det1 = await faceapi.detectSingleFace(video, opts).withFaceLandmarks().withFaceDescriptor();
                if (!det1) {
                    setVerificationFeedback("No face detected. Face the camera clearly with good lighting and retry.", "warning");
                    return;
                }

                const q1 = evaluateQuality({
                    box: det1.detection.box,
                    score: det1.detection.score,
                    videoW: video.videoWidth || 640,
                    videoH: video.videoHeight || 480,
                    luma: sampleLuma(video, det1.detection.box)
                });
                if (!q1.ok) {
                    setVerificationFeedback("Capture rejected: " + q1.message + ".", "warning");
                    return;
                }

                // Capture a second frame ~120ms later and average if steady for higher recognition stability
                let finalDescriptor = det1.descriptor;
                await new Promise(r => setTimeout(r, 120));
                if (cameraStream && video.readyState >= 2) {
                    const det2 = await faceapi.detectSingleFace(video, opts).withFaceLandmarks().withFaceDescriptor();
                    if (det2 && det2.detection.score >= CONFIG.MIN_RECOGNITION_SCORE) {
                        const interFrameDist = euclideanDistance(det1.descriptor, det2.descriptor);
                        if (interFrameDist <= 0.32) {
                            const summed = new Float32Array(128);
                            for (let k = 0; k < 128; k++) {
                                summed[k] = det1.descriptor[k] + det2.descriptor[k];
                            }
                            finalDescriptor = normalizeDescriptor(summed);
                        } else if (det2.detection.score > det1.detection.score) {
                            finalDescriptor = det2.descriptor;
                        }
                    }
                }

                const details = getEnteredRegistrationDetails();
                const consentGiven = consentCheckbox ? consentCheckbox.checked : true;
                const saveResult = window.ERP.saveFaceDescriptorForStudent(details, Array.from(finalDescriptor), consentGiven);

                if (!saveResult.success) {
                    setVerificationFeedback(saveResult.message, "error");
                    if (window.ERP && window.ERP.showToast) {
                        window.ERP.showToast(saveResult.message, "danger");
                    }
                    return;
                }

                if (saveResult.syncPromise) {
                    await saveResult.syncPromise.catch(function (err) {
                        console.warn("[Face Register] MongoDB sync warning:", err && err.message);
                    });
                }

                invalidateFaceCache();
                const matchedStudent = saveResult.student;
                const centreName = matchedStudent.centreName || (registerCentreId && registerCentreId.selectedIndex >= 0
                    ? registerCentreId.options[registerCentreId.selectedIndex].text
                    : "Centre 01 – Downtown AI Tech Lab");

                if (window.ERP && window.ERP.addNotification) {
                    window.ERP.addNotification({
                        title: "Student Face ID Registered",
                        message: matchedStudent.name + " (" + matchedStudent.id + ") biometric face registered for " + (matchedStudent.course || matchedStudent.studentClass || "") + " at " + centreName + ".",
                        category: "attendance",
                        severity: "success"
                    });
                    window.ERP.showToast("Face ID saved for " + matchedStudent.name + " (" + matchedStudent.id + ")!", "success");
                }

                setVerificationFeedback("Face registered & saved to MongoDB for " + matchedStudent.name + " (" + matchedStudent.id + ")!", "success");
                autoFillStudentDetails(matchedStudent.id);
                populateEnrolledStudentsDatalist();
            } catch (error) {
                console.error("[Face Register Error]", error);
                setVerificationFeedback("Face registration failed: " + (error && error.message ? error.message : "Unknown error"), "error");
            } finally {
                registerFaceBtn.disabled = false;
                registerFaceBtn.innerHTML = origBtnHtml;
            }
        });
    }

    // ==========================================================
    // ADAPTIVE NON-OVERLAPPING FACE RECOGNITION LOOP
    // ==========================================================
    function startRecognitionLoop() {
        const myToken = ++activeLoopToken;
        if (recognitionTimeout) {
            clearTimeout(recognitionTimeout);
            recognitionTimeout = null;
        }

        const recognitionOptions = new faceapi.TinyFaceDetectorOptions({
            inputSize: CONFIG.DETECTOR_INPUT_SIZE,
            scoreThreshold: CONFIG.DETECTOR_SCORE_THRESHOLD
        });

        const trackOptions = new faceapi.TinyFaceDetectorOptions({
            inputSize: CONFIG.TRACK_INPUT_SIZE,
            scoreThreshold: CONFIG.DETECTOR_SCORE_THRESHOLD
        });

        async function step() {
            if (myToken !== activeLoopToken || !cameraStream || !video) return;

            let nextDelay = CONFIG.ACTIVE_LOOP_DELAY_MS;
            const now = Date.now();

            try {
                if (video.readyState < 2 || !video.videoWidth) {
                    nextDelay = 120;
                    return;
                }

                const faceDB = getFaceDatabase();

                if (faceDB.totalStudents === 0) {
                    clearOverlay();
                    setTerminalState("warning", "No Students", "No enrolled students found. Add students in Student Management first.");
                    nextDelay = CONFIG.IDLE_LOOP_DELAY_MS;
                    return;
                }

                if (faceDB.entries.length === 0) {
                    clearOverlay();
                    setTerminalState("warning", "No Face IDs", "No registered face descriptors found. Register a student face below.");
                    nextDelay = CONFIG.IDLE_LOOP_DELAY_MS;
                    return;
                }

                // Fast whole-frame darkness/obstruction check before heavy neural net call
                const centerLuma = sampleLuma(video, null);
                if (typeof centerLuma === "number" && centerLuma < CONFIG.FRAME_MIN_LUMA) {
                    clearOverlay();
                    setTerminalState("warning", "Low Light", "Camera frame too dark or obstructed — please improve lighting.");
                    nextDelay = CONFIG.IDLE_LOOP_DELAY_MS;
                    return;
                }

                // During cooldown lock after recognition, run lightweight box tracking only (saves ~85% compute)
                if (now < holdUntil && heldStudent) {
                    const trackDet = await faceapi.detectSingleFace(video, trackOptions);
                    if (myToken !== activeLoopToken || !cameraStream) return;

                    if (trackDet) {
                        heldExitFrames = 0;
                        // If a new person entered at a notably different spot/size, unlock cooldown early
                        let shifted = false;
                        if (heldLastBox) {
                            const prevCx = heldLastBox.x + heldLastBox.width / 2;
                            const prevCy = heldLastBox.y + heldLastBox.height / 2;
                            const currCx = trackDet.box.x + trackDet.box.width / 2;
                            const currCy = trackDet.box.y + trackDet.box.height / 2;
                            const distMoved = Math.hypot(currCx - prevCx, currCy - prevCy);
                            const maxStep = Math.max(heldLastBox.width, heldLastBox.height) * 1.15;
                            if (distMoved > maxStep) shifted = true;
                        }
                        if (shifted) {
                            heldStudent = null;
                            heldLastBox = null;
                            holdUntil = 0;
                            consensus.reset();
                        } else {
                            heldLastBox = trackDet.box;
                            drawOverlayBox(trackDet.box, "✓ " + heldStudent.name, "verified");
                            nextDelay = CONFIG.COOLDOWN_LOOP_DELAY_MS;
                            return;
                        }
                    } else {
                        heldExitFrames += 1;
                        clearOverlay();
                        if (heldExitFrames >= 2) {
                            // Recognized person left frame; immediately prepare for next student
                            heldStudent = null;
                            heldLastBox = null;
                            holdUntil = 0;
                            consensus.reset();
                            setTerminalState("ready", "Camera Ready", "Camera Ready — Looking for next student...");
                        } else {
                            nextDelay = CONFIG.COOLDOWN_LOOP_DELAY_MS;
                            return;
                        }
                    }
                } else if (heldStudent && now >= holdUntil) {
                    heldStudent = null;
                    heldLastBox = null;
                    heldExitFrames = 0;
                    consensus.reset();
                }

                // Active recognition detection
                const detection = await faceapi
                    .detectSingleFace(video, recognitionOptions)
                    .withFaceLandmarks()
                    .withFaceDescriptor();

                if (myToken !== activeLoopToken || !cameraStream) return;

                if (!detection) {
                    const missState = consensus.recordMiss();
                    nextDelay = CONFIG.IDLE_LOOP_DELAY_MS;
                    if (missState.shouldResetDisplay) {
                        clearOverlay();
                        setTerminalState("ready", "Camera Ready", "Camera Ready — Looking for face...");
                    }
                    return;
                }

                const box = detection.detection.box;
                const detScore = detection.detection.score;
                const faceLuma = sampleLuma(video, box);
                const quality = evaluateQuality({
                    box,
                    score: detScore,
                    videoW: video.videoWidth,
                    videoH: video.videoHeight,
                    luma: faceLuma
                });

                if (!quality.ok) {
                    drawOverlayBox(box, quality.message, "warning");
                    setTerminalState("detecting", "Detecting Face", quality.message);
                    nextDelay = CONFIG.ACTIVE_LOOP_DELAY_MS;
                    return;
                }

                // Run calibrated Euclidean matcher + separation margin check
                const match = matchDescriptor(detection.descriptor, faceDB.entries);

                if (match.matched) {
                    const streak = consensus.recordMatch(
                        match.student.id,
                        match.distance,
                        match.confidence,
                        match.requiredFrames,
                        now
                    );

                    if (!streak.confirmed) {
                        drawOverlayBox(
                            box,
                            "Recognizing " + match.student.name + " (" + streak.count + "/" + streak.needed + ")",
                            "recognizing"
                        );
                        setTerminalState(
                            "recognizing",
                            "Recognizing (" + streak.count + "/" + streak.needed + ")",
                            "Verifying identity for " + match.student.name + "..."
                        );
                        nextDelay = CONFIG.ACTIVE_LOOP_DELAY_MS;
                        return;
                    }

                    // Confirmed reliable match!
                    heldLastBox = box;
                    heldExitFrames = 0;
                    drawOverlayBox(
                        box,
                        "✓ " + match.student.name + " (" + streak.confidence + "%)",
                        "verified"
                    );
                    await handleVerifiedRecognition(match.student, streak.confidence, streak.avgDistance);
                    nextDelay = CONFIG.COOLDOWN_LOOP_DELAY_MS;
                } else {
                    const unk = consensus.recordUnknown();
                    if (match.uncertain) {
                        drawOverlayBox(box, "Uncertain Match — Hold Steady", "warning");
                        setTerminalState("warning", "Uncertain Match", "Recognition uncertain — look straight at the camera.");
                    } else if (unk.confirmedUnknown) {
                        drawOverlayBox(box, "Unknown Face (Not Registered)", "failed");
                        setTerminalState("failed", "Recognition Failed", "Recognition Failed — Face does not match any registered student.");
                        if (statusEl && !heldStudent) {
                            statusEl.innerText = "Unverified";
                            statusEl.style.color = "#dc2626";
                        }
                    } else {
                        drawOverlayBox(box, "Detecting Face...", "scanning");
                        setTerminalState("detecting", "Detecting Face", "Detecting Face — Hold steady...");
                    }
                    nextDelay = CONFIG.ACTIVE_LOOP_DELAY_MS;
                }
            } catch (error) {
                console.error("[Face Recognition Step Error]", error);
                setTerminalState("warning", "Retrying...", "Temporary detection hiccup — recovering automatically...");
                nextDelay = CONFIG.IDLE_LOOP_DELAY_MS;
            } finally {
                if (myToken === activeLoopToken && cameraStream) {
                    recognitionTimeout = setTimeout(step, nextDelay);
                }
            }
        }

        step();
    }

    // ==========================================================
    // ATTENDANCE PERSISTENCE & DISPLAY UPDATE
    // ==========================================================
    function updateLiveStudentCard(fullStudent, statusText, statusColor) {
        if (studentIdEl) studentIdEl.innerText = fullStudent.id || "---";
        if (studentNameEl) studentNameEl.innerText = fullStudent.name || "---";
        if (studentDeptEl) {
            const dept = fullStudent.studentClass || fullStudent.department || "";
            const prog = fullStudent.course || fullStudent.programme || "";
            if (dept && prog) studentDeptEl.innerText = dept + " · " + prog;
            else studentDeptEl.innerText = dept || prog || "-";
        }
        if (studentSemEl) {
            const sem = fullStudent.section || fullStudent.semester || "";
            const roll = fullStudent.rollNumber ? (" · Reg: " + fullStudent.rollNumber) : "";
            studentSemEl.innerText = (sem + roll) || "-";
        }
        if (studentCentreEl) {
            studentCentreEl.innerText = fullStudent.centreName || "Centre 01 – Downtown AI Tech Lab";
        }
        if (statusEl && statusText) {
            statusEl.innerText = statusText;
            statusEl.style.color = statusColor || "#059669";
        }
    }

    async function handleVerifiedRecognition(studentMeta, confidencePct, avgDistance) {
        const allStudents = getRegisteredFaces();
        const candidateId = String((studentMeta && (studentMeta.id || studentMeta.studentId)) || "").trim();
        const fullStudent = allStudents.find(s => String(s.id).toLowerCase() === candidateId.toLowerCase());

        if (!fullStudent) {
            setTerminalState("failed", "Recognition Failed", "Access Denied: Student is not registered in Student Management.");
            if (statusEl) {
                statusEl.innerText = "Unregistered";
                statusEl.style.color = "#dc2626";
            }
            return;
        }

        // Strict active eligibility verification
        if (window.ERP && typeof window.ERP.isStudentEligibleForAttendance === "function") {
            const elig = window.ERP.isStudentEligibleForAttendance(fullStudent.id);
            if (!elig.eligible) {
                updateLiveStudentCard(fullStudent, "Ineligible (" + (fullStudent.status || "Inactive") + ")", "#dc2626");
                setTerminalState("failed", "Ineligible", elig.reason);
                heldStudent = fullStudent;
                holdUntil = Date.now() + 2500;
                return;
            }
        }

        const activeSession = getActiveSession();
        const todayStr = (window.ERP && window.ERP.todayKey) ? window.ERP.todayKey() : new Date().toISOString().split("T")[0];
        const canonicalToday = (window.ERP && window.ERP.normalizeDate) ? window.ERP.normalizeDate(todayStr) : todayStr;
        const lockKey = getLockKey(fullStudent.id, canonicalToday, activeSession);

        // Engage visual hold immediately so the next loop doesn't duplicate work
        heldStudent = fullStudent;
        holdUntil = Date.now() + CONFIG.RECOGNIZED_HOLD_MS;

        // Check duplicate in local session locks or stored records
        if (isStudentMarkedInRecords(fullStudent.id, canonicalToday, activeSession) || inFlightAttendanceSaves.has(lockKey)) {
            heldStatusText = "Already Present";
            heldStatusColor = "#d97706";
            updateLiveStudentCard(fullStudent, heldStatusText, heldStatusColor);
            setTerminalState(
                "recognized",
                "Student Recognized",
                "Student Recognized: " + fullStudent.name + " (" + fullStudent.id + ") — Already marked for " + activeSession
            );
            return;
        }

        inFlightAttendanceSaves.add(lockKey);

        try {
            const now = new Date();
            const centreName = fullStudent.centreName || "Centre 01 – Downtown AI Tech Lab";
            const centreId = fullStudent.centreId || "C001";
            const timeFormatted = now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
            const sessionSlug = activeSession.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
            const recId = activeSession === "Regular Session"
                ? ("ATT-" + canonicalToday + "-" + fullStudent.id)
                : ("ATT-" + canonicalToday + "-" + fullStudent.id + "-" + sessionSlug);

            const confidenceDecimal = Number(((confidencePct || 95) / 100).toFixed(2));
            const newRecord = {
                id: recId,
                studentId: fullStudent.id,
                name: fullStudent.name,
                department: fullStudent.studentClass || fullStudent.department || "",
                course: fullStudent.course || fullStudent.programme || "",
                section: fullStudent.section || fullStudent.semester || "",
                rollNumber: fullStudent.rollNumber || "",
                centreId: centreId,
                centreName: centreName,
                date: canonicalToday,
                canonicalDate: canonicalToday,
                time: timeFormatted,
                status: "Present",
                source: "AI Face Recognition",
                session: activeSession,
                confidence: confidenceDecimal,
                notes: avgDistance !== undefined ? ("Match dist " + avgDistance.toFixed(3)) : ""
            };

            let serverRes = null;
            if (window.ERP && window.ERP.api) {
                serverRes = await window.ERP.api.post("/attendance", newRecord);
            }

            const alreadyMarkedOnServer = Boolean(serverRes && (serverRes.duplicate || serverRes.alreadyMarked));
            const savedData = (serverRes && serverRes.data) ? Object.assign({}, newRecord, serverRes.data) : newRecord;

            // Update local cache cleanly WITHOUT calling ERP.writeStorage (avoids redundant /attendance/bulk dump!)
            let records = [];
            try {
                records = JSON.parse(localStorage.getItem(ATTENDANCE_KEY) || "[]");
                if (!Array.isArray(records)) records = [];
            } catch (e) {
                records = [];
            }

            const existsLocally = isStudentMarkedInRecords(fullStudent.id, canonicalToday, activeSession);
            if (!existsLocally) {
                records.push(savedData);
                localStorage.setItem(ATTENDANCE_KEY, JSON.stringify(records));
            }
            sessionMarkedLocks.add(lockKey);

            if (alreadyMarkedOnServer) {
                heldStatusText = "Already Present";
                heldStatusColor = "#d97706";
                updateLiveStudentCard(fullStudent, heldStatusText, heldStatusColor);
                setTerminalState(
                    "recognized",
                    "Student Recognized",
                    "Student Recognized: " + fullStudent.name + " (" + fullStudent.id + ") — Already recorded in MongoDB"
                );
            } else {
                heldStatusText = "Present";
                heldStatusColor = "#059669";
                updateLiveStudentCard(fullStudent, heldStatusText, heldStatusColor);
                setTerminalState(
                    "recognized",
                    "Student Recognized (" + (confidencePct || 95) + "%)",
                    "Student Recognized: " + fullStudent.name + " (" + fullStudent.id + ") — Attendance Saved!"
                );

                if (window.ERP && window.ERP.addNotification) {
                    window.ERP.addNotification({
                        title: "Student Marked Present",
                        message: fullStudent.name + " (" + fullStudent.id + ") verified via Face ID (" + (confidencePct || 95) + "%) for " + activeSession + " at " + centreName + ".",
                        category: "attendance",
                        severity: "success"
                    });
                    if (window.ERP.showToast) {
                        window.ERP.showToast("Attendance marked for " + fullStudent.name + " (" + (confidencePct || 95) + "% match)", "success");
                    }
                }
            }

            displayAttendance();
            window.dispatchEvent(new Event("erp_data_updated"));
        } catch (err) {
            console.error("[Attendance Save Error]", err);
            heldStudent = null;
            holdUntil = 0;
            setTerminalState("failed", "Save Error", "Recognized " + fullStudent.name + ", but failed to save to database: " + (err && err.message));
            if (window.ERP && window.ERP.showToast) {
                window.ERP.showToast("Database save failed. Retry or use Manual Fallback.", "danger");
            }
        } finally {
            inFlightAttendanceSaves.delete(lockKey);
        }
    }

    // Backward-compatible global alias if external triggers invoke it
    window.markAttendance = handleVerifiedRecognition;

    // ==========================================================
    // MANUAL ATTENDANCE FALLBACK (WHEN RECOGNITION FAILS)
    // ==========================================================
    function showManualMsg(text, isErr) {
        if (!manualFallbackMsg) return;
        manualFallbackMsg.textContent = text;
        manualFallbackMsg.style.color = isErr ? "#dc2626" : "#059669";
    }

    if (attendanceSessionSelect) {
        attendanceSessionSelect.addEventListener("change", function () {
            heldStudent = null;
            heldLastBox = null;
            holdUntil = 0;
            consensus.reset();
        });
    }

    if (toggleManualFallbackBtn && manualFallbackPanel) {
        toggleManualFallbackBtn.addEventListener("click", function () {
            const isHidden = manualFallbackPanel.style.display === "none";
            manualFallbackPanel.style.display = isHidden ? "block" : "none";
            if (isHidden) populateEnrolledStudentsDatalist();
        });
    }

    if (submitManualFallbackBtn) {
        submitManualFallbackBtn.addEventListener("click", async function () {
            const selectedId = manualFallbackStudent ? manualFallbackStudent.value.trim() : "";
            const chosenStatus = manualFallbackStatus ? manualFallbackStatus.value : "Present";
            const notesVal = manualFallbackNotes ? manualFallbackNotes.value.trim() : "";

            if (!selectedId) {
                showManualMsg("Please choose an enrolled student first.", true);
                return;
            }

            const allStudents = getRegisteredFaces();
            const fullStudent = allStudents.find(s => String(s.id).toLowerCase() === selectedId.toLowerCase());
            if (!fullStudent) {
                showManualMsg("Selected student not found in database.", true);
                return;
            }

            const activeSession = getActiveSession();
            const todayStr = (window.ERP && window.ERP.todayKey) ? window.ERP.todayKey() : new Date().toISOString().split("T")[0];
            const canonicalToday = (window.ERP && window.ERP.normalizeDate) ? window.ERP.normalizeDate(todayStr) : todayStr;
            const lockKey = getLockKey(fullStudent.id, canonicalToday, activeSession);

            if (isStudentMarkedInRecords(fullStudent.id, canonicalToday, activeSession)) {
                showManualMsg(fullStudent.name + " is already marked for " + activeSession + " today.", true);
                return;
            }

            const origHtml = submitManualFallbackBtn.innerHTML;
            submitManualFallbackBtn.disabled = true;
            submitManualFallbackBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Saving...';

            try {
                const now = new Date();
                const centreName = fullStudent.centreName || "Centre 01 – Downtown AI Tech Lab";
                const centreId = fullStudent.centreId || "C001";
                const timeFormatted = now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
                const sessionSlug = activeSession.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
                const recId = activeSession === "Regular Session"
                    ? ("ATT-" + canonicalToday + "-" + fullStudent.id)
                    : ("ATT-" + canonicalToday + "-" + fullStudent.id + "-" + sessionSlug);

                const recordPayload = {
                    id: recId,
                    studentId: fullStudent.id,
                    name: fullStudent.name,
                    department: fullStudent.studentClass || fullStudent.department || "",
                    course: fullStudent.course || fullStudent.programme || "",
                    section: fullStudent.section || fullStudent.semester || "",
                    rollNumber: fullStudent.rollNumber || "",
                    centreId: centreId,
                    centreName: centreName,
                    date: canonicalToday,
                    canonicalDate: canonicalToday,
                    time: timeFormatted,
                    status: chosenStatus,
                    source: "Manual Fallback",
                    session: activeSession,
                    confidence: 1.0,
                    notes: notesVal || "Manual fallback attendance"
                };

                let res = null;
                if (window.ERP && window.ERP.api) {
                    res = await window.ERP.api.post("/attendance", recordPayload);
                }

                const savedRec = (res && res.data) ? Object.assign({}, recordPayload, res.data) : recordPayload;

                let records = [];
                try {
                    records = JSON.parse(localStorage.getItem(ATTENDANCE_KEY) || "[]");
                    if (!Array.isArray(records)) records = [];
                } catch (e) {
                    records = [];
                }

                if (!isStudentMarkedInRecords(fullStudent.id, canonicalToday, activeSession)) {
                    records.push(savedRec);
                    localStorage.setItem(ATTENDANCE_KEY, JSON.stringify(records));
                }
                sessionMarkedLocks.add(lockKey);

                updateLiveStudentCard(fullStudent, chosenStatus + " (Manual)", "#059669");
                showManualMsg("Marked " + fullStudent.name + " (" + fullStudent.id + ") as " + chosenStatus + " for " + activeSession + ".", false);
                if (manualFallbackNotes) manualFallbackNotes.value = "";
                if (window.ERP && window.ERP.showToast) {
                    window.ERP.showToast("Manual attendance recorded for " + fullStudent.name, "success");
                }
                displayAttendance();
                window.dispatchEvent(new Event("erp_data_updated"));
            } catch (err) {
                console.error("[Manual Fallback Save Error]", err);
                showManualMsg("Failed to save manual attendance: " + (err && err.message), true);
            } finally {
                submitManualFallbackBtn.disabled = false;
                submitManualFallbackBtn.innerHTML = origHtml;
            }
        });
    }

    // ==========================================================
    // DISPLAY ATTENDANCE RECORDS
    // ==========================================================
    function displayAttendance() {
        if (!attendanceTable) return;
        attendanceTable.innerHTML = "";

        const todayStr = (window.ERP && window.ERP.todayKey) ? window.ERP.todayKey() : new Date().toISOString().split("T")[0];
        const canonicalToday = (window.ERP && window.ERP.normalizeDate) ? window.ERP.normalizeDate(todayStr) : todayStr;

        const allStudents = getRegisteredFaces();
        const studentMap = new Map();
        allStudents.forEach(stu => {
            if (stu && stu.id) {
                studentMap.set(String(stu.id).trim().toLowerCase(), stu);
            }
        });

        let rawRecords = [];
        try {
            rawRecords = JSON.parse(localStorage.getItem(ATTENDANCE_KEY) || "[]");
            if (!Array.isArray(rawRecords)) rawRecords = [];
        } catch (e) {
            rawRecords = [];
        }

        const verifiedRecords = [];
        rawRecords.forEach(rec => {
            if (!rec || typeof rec !== "object") return;

            let resolvedStudent = null;
            if (window.ERP && typeof window.ERP.getAttendanceRecordStudentId === "function") {
                const sid = window.ERP.getAttendanceRecordStudentId(rec);
                if (sid && studentMap.has(sid.toLowerCase())) resolvedStudent = studentMap.get(sid.toLowerCase());
            }
            if (!resolvedStudent && rec.studentId && studentMap.has(String(rec.studentId).trim().toLowerCase())) {
                resolvedStudent = studentMap.get(String(rec.studentId).trim().toLowerCase());
            }
            if (!resolvedStudent && rec.id) {
                const cleanId = String(rec.id).trim().toLowerCase();
                if (studentMap.has(cleanId)) {
                    resolvedStudent = studentMap.get(cleanId);
                } else if (cleanId.startsWith("att-")) {
                    const withoutDate = cleanId.replace(/^att-\d{4}-\d{2}-\d{2}-/, "");
                    const stripped = withoutDate.replace(/-(regular|morning|afternoon|lab)-session$/, "");
                    if (studentMap.has(withoutDate)) resolvedStudent = studentMap.get(withoutDate);
                    else if (studentMap.has(stripped)) resolvedStudent = studentMap.get(stripped);
                }
            }

            if (!resolvedStudent) return;

            const statusStr = String(rec.status || "Present").trim();
            const normStatus = statusStr.toLowerCase();
            if (normStatus === "unknown" || normStatus === "unregistered") return;

            const recCanonical = (window.ERP && window.ERP.normalizeDate)
                ? window.ERP.normalizeDate(rec.date || rec.canonicalDate || rec.time)
                : (rec.date || rec.canonicalDate || canonicalToday);

            const recSession = getRecordSession(rec);
            if (recCanonical === canonicalToday) {
                sessionMarkedLocks.add(getLockKey(resolvedStudent.id, canonicalToday, recSession));
            }

            verifiedRecords.push({
                id: rec.id || ("ATT-" + recCanonical + "-" + resolvedStudent.id),
                studentId: resolvedStudent.id,
                name: resolvedStudent.name,
                department: resolvedStudent.studentClass || resolvedStudent.department || "",
                course: resolvedStudent.course || resolvedStudent.programme || "",
                section: resolvedStudent.section || resolvedStudent.semester || "",
                rollNumber: resolvedStudent.rollNumber || "",
                centreName: resolvedStudent.centreName || rec.centreName || "Centre 01 – Downtown AI Tech Lab",
                date: rec.date || recCanonical,
                canonicalDate: recCanonical,
                time: rec.time || "09:00 AM",
                status: statusStr,
                source: rec.source || "AI Face Recognition",
                session: recSession,
                student: resolvedStudent
            });
        });

        const todayCount = verifiedRecords.filter(item => item.canonicalDate === canonicalToday).length;
        if (attendanceRecordCount) {
            attendanceRecordCount.innerText = todayCount + " verified today";
        }

        if (verifiedRecords.length === 0) {
            const row = attendanceTable.insertRow();
            const cell = row.insertCell();
            cell.colSpan = 7;
            cell.style.textAlign = "center";
            cell.style.color = "#94a3b8";
            cell.style.padding = "24px";
            cell.innerText = "No verified attendance records recorded yet.";
            return;
        }

        const reversed = verifiedRecords.slice().reverse();
        reversed.forEach(item => {
            const row = attendanceTable.insertRow();
            const stu = item.student;

            const idCell = row.insertCell();
            idCell.innerHTML = "<strong>" + escapeHTML(stu.id) + "</strong>";

            const nameCell = row.insertCell();
            nameCell.innerText = stu.name;

            const deptCell = row.insertCell();
            const dept = String(stu.studentClass || stu.department || "").trim();
            const prog = String(stu.course || stu.programme || "").trim();
            if (dept && prog) {
                deptCell.innerHTML = "<strong>" + escapeHTML(dept) + "</strong><br><small style=\"color:#64748b;\">" + escapeHTML(prog) + "</small>";
            } else {
                deptCell.innerHTML = (dept || prog) ? ("<strong>" + escapeHTML(dept || prog) + "</strong>") : "-";
            }

            const semCell = row.insertCell();
            const sem = String(stu.section || stu.semester || "").trim();
            const roll = String(stu.rollNumber || "").trim();
            if (sem && roll) {
                semCell.innerHTML = escapeHTML(sem) + "<br><small style=\"color:#64748b;\">Roll: " + escapeHTML(roll) + "</small>";
            } else if (sem) {
                semCell.innerText = sem;
            } else if (roll) {
                semCell.innerHTML = "<small style=\"color:#64748b;\">Roll: " + escapeHTML(roll) + "</small>";
            } else {
                semCell.innerText = "-";
            }

            const centreCell = row.insertCell();
            centreCell.innerText = stu.centreName || item.centreName || "Centre 01 – Downtown AI Tech Lab";

            const dateTimeCell = row.insertCell();
            const timePart = (item.time && item.time !== "-") ? (" " + item.time) : "";
            dateTimeCell.innerHTML = escapeHTML((item.date || item.canonicalDate) + timePart) +
                (item.session && item.session !== "Regular Session" ? '<br><small style="color:#64748b;">' + escapeHTML(item.session) + "</small>" : "");

            const statusCell = row.insertCell();
            statusCell.innerHTML = '<span class="badge-present"><i class="fa-solid fa-circle-check"></i> ' + escapeHTML(item.status || "Present") + "</span>" +
                '<br><small style="color:#64748b;">' + escapeHTML(item.source || "AI Face Recognition") + "</small>";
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

    // ==========================================================
    // INITIALIZE & LIFECYCLE EVENTS
    // ==========================================================
    function populateAttendanceCentres() {
        if (!registerCentreId) return;
        const centres = (window.ERP && ERP.readStorage) ? ERP.readStorage("erpCentres", []) : [];
        if (centres.length > 0) {
            registerCentreId.innerHTML = "";
            centres.forEach(function (c) {
                const opt = document.createElement("option");
                opt.value = c.id;
                opt.textContent = c.name;
                registerCentreId.appendChild(opt);
            });
            registerCentreId.value = centres[0].id;
        }
    }

    async function syncFreshDataFromMongo() {
        if (!window.ERP || !window.ERP.api) return;
        try {
            const [stuRes, attRes] = await Promise.allSettled([
                window.ERP.api.get("/students"),
                window.ERP.api.get("/attendance")
            ]);
            let changed = false;
            if (stuRes.status === "fulfilled" && stuRes.value && Array.isArray(stuRes.value.data)) {
                localStorage.setItem(STUDENT_KEY, JSON.stringify(stuRes.value.data));
                invalidateFaceCache();
                changed = true;
            }
            if (attRes.status === "fulfilled" && attRes.value && Array.isArray(attRes.value.data)) {
                localStorage.setItem(ATTENDANCE_KEY, JSON.stringify(attRes.value.data));
                sessionMarkedLocks.clear();
                changed = true;
            }
            if (changed) {
                populateEnrolledStudentsDatalist();
                displayAttendance();
            }
        } catch (err) {
            console.warn("[Attendance Init Sync] Error:", err && err.message);
        }
    }

    function init() {
        if (window.ERP && typeof window.ERP.initShell === "function") {
            window.ERP.initShell();
        }
        populateAttendanceCentres();
        populateEnrolledStudentsDatalist();
        displayAttendance();
        setTerminalState("idle", "Camera Off", "Camera is not started. Click 'Start Camera' below.");

        // Check URL query parameters for ?id= (e.g. attendance.html?id=STU101)
        const params = new URLSearchParams(window.location.search);
        const qId = (params.get("id") || "").trim();
        if (qId && registerStudentId) {
            registerStudentId.value = qId;
            autoFillStudentDetails(qId);
        }

        // Sync fresh students & attendance directly from MongoDB
        syncFreshDataFromMongo();

        // Preload AI models quietly in background so Start Camera launches instantly
        setTimeout(preloadModelsQuietly, 250);
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", init);
    } else {
        init();
    }

    window.addEventListener("erp_data_updated", function () {
        invalidateFaceCache();
        populateAttendanceCentres();
        populateEnrolledStudentsDatalist();
        displayAttendance();
    });

    window.addEventListener("storage", function (e) {
        if (!e || e.key === STUDENT_KEY || e.key === ATTENDANCE_KEY || e.key === null) {
            invalidateFaceCache();
            if (e && e.key === ATTENDANCE_KEY) sessionMarkedLocks.clear();
            populateEnrolledStudentsDatalist();
            displayAttendance();
        }
    });

    // Cleanly release webcam on page unload
    window.addEventListener("beforeunload", function () {
        if (cameraStream) {
            cameraStream.getTracks().forEach(track => {
                try { track.stop(); } catch (e) {}
            });
            cameraStream = null;
        }
    });
})();
