/* ==========================================================
   AI TRAINING CENTRE MONITOR - 3D MOTION & AMBIENT ENGINE
   File: erp-3d-effects.js
   Provides:
   1. Lightweight GPU-friendly ambient particle network canvas
   2. Smooth pointer-driven 3D card tilt + specular sheen
   3. Real-data numeric KPI count-up / interpolation animations
   4. Scroll reveal observer with instant visible fallback
   ========================================================== */

(function () {
    "use strict";

    if (window.ERP3D) return;

    var prefersReducedMotion = false;
    try {
        prefersReducedMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    } catch (e) {}

    // ---------- 1. Ambient Particle Canvas ----------
    function initAmbientCanvas() {
        if (prefersReducedMotion) return;
        if (document.getElementById("erpAmbientCanvas")) return;
        if (!document.body) return;

        var canvas = document.createElement("canvas");
        canvas.id = "erpAmbientCanvas";
        canvas.setAttribute("aria-hidden", "true");
        canvas.style.position = "fixed";
        canvas.style.top = "0";
        canvas.style.left = "0";
        canvas.style.width = "100%";
        canvas.style.height = "100%";
        canvas.style.pointerEvents = "none";
        canvas.style.zIndex = "0";
        document.body.insertBefore(canvas, document.body.firstChild);

        var ctx = canvas.getContext("2d");
        if (!ctx) return;

        var particles = [];
        var width = 0;
        var height = 0;
        var rafId = null;
        var isPaused = false;

        function resize() {
            var dpr = Math.min(window.devicePixelRatio || 1, 1.5);
            width = window.innerWidth;
            height = window.innerHeight;
            canvas.width = Math.floor(width * dpr);
            canvas.height = Math.floor(height * dpr);
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

            var targetCount = width < 768 ? 16 : 32;
            if (particles.length !== targetCount) {
                particles = [];
                for (var i = 0; i < targetCount; i++) {
                    particles.push({
                        x: Math.random() * width,
                        y: Math.random() * height,
                        vx: (Math.random() - 0.5) * 0.28,
                        vy: (Math.random() - 0.5) * 0.24,
                        r: 1.1 + Math.random() * 1.4,
                        cyan: i % 3 !== 0
                    });
                }
            }
        }

        function tick() {
            if (isPaused || document.hidden) {
                rafId = null;
                return;
            }
            ctx.clearRect(0, 0, width, height);

            var isDark = document.body.classList.contains("dark-theme");
            var dotCyan = isDark ? "rgba(34, 211, 238, 0.55)" : "rgba(14, 165, 233, 0.35)";
            var dotBlue = isDark ? "rgba(59, 130, 246, 0.5)" : "rgba(37, 99, 235, 0.3)";

            for (var i = 0; i < particles.length; i++) {
                var p = particles[i];
                p.x += p.vx;
                p.y += p.vy;
                if (p.x < -10) p.x = width + 10;
                if (p.x > width + 10) p.x = -10;
                if (p.y < -10) p.y = height + 10;
                if (p.y > height + 10) p.y = -10;

                ctx.beginPath();
                ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
                ctx.fillStyle = p.cyan ? dotCyan : dotBlue;
                ctx.fill();

                for (var j = i + 1; j < particles.length; j++) {
                    var q = particles[j];
                    var dx = p.x - q.x;
                    var dy = p.y - q.y;
                    var distSq = dx * dx + dy * dy;
                    if (distSq < 19000) {
                        var alpha = (1 - distSq / 19000) * (isDark ? 0.14 : 0.08);
                        ctx.beginPath();
                        ctx.moveTo(p.x, p.y);
                        ctx.lineTo(q.x, q.y);
                        ctx.strokeStyle = "rgba(34, 211, 238, " + alpha.toFixed(3) + ")";
                        ctx.lineWidth = 0.7;
                        ctx.stroke();
                    }
                }
            }

            rafId = window.requestAnimationFrame(tick);
        }

        function start() {
            if (!rafId && !isPaused && !document.hidden) {
                rafId = window.requestAnimationFrame(tick);
            }
        }

        resize();
        start();

        var resizeTimer = null;
        window.addEventListener("resize", function () {
            clearTimeout(resizeTimer);
            resizeTimer = setTimeout(resize, 160);
        });

        document.addEventListener("visibilitychange", function () {
            if (document.hidden) {
                isPaused = true;
                if (rafId) {
                    window.cancelAnimationFrame(rafId);
                    rafId = null;
                }
            } else {
                isPaused = false;
                start();
            }
        });
    }

    // ---------- 2. Subtle 3D Pointer Card Tilt ----------
    function attachTilt(selector) {
        if (prefersReducedMotion) return;
        var hasFinePointer = true;
        try {
            hasFinePointer = window.matchMedia("(pointer: fine)").matches;
        } catch (e) {}
        if (!hasFinePointer) return;

        var nodes = document.querySelectorAll(selector || ".stat-card, .centre-card, .shortcut-card, .module-shortcut-card, .infra-card, .compliance-card");
        nodes.forEach(function (el) {
            if (el.dataset.tiltBound === "1") return;
            el.dataset.tiltBound = "1";
            el.classList.add("erp-3d-tilt");

            el.addEventListener("mousemove", function (e) {
                var rect = el.getBoundingClientRect();
                if (!rect.width || !rect.height) return;
                var px = (e.clientX - rect.left) / rect.width;
                var py = (e.clientY - rect.top) / rect.height;
                var rotX = (0.5 - py) * 4.5;
                var rotY = (px - 0.5) * 4.5;
                el.style.setProperty("--mx", (px * 100).toFixed(1) + "%");
                el.style.setProperty("--my", (py * 100).toFixed(1) + "%");
                el.style.transform = "perspective(760px) rotateX(" + rotX.toFixed(2) + "deg) rotateY(" + rotY.toFixed(2) + "deg) translateY(-3px)";
            });

            el.addEventListener("mouseleave", function () {
                el.style.transform = "";
            });
        });
    }

    // ---------- 3. Real-Data Value Animation (No Fake Counts) ----------
    var activeCounters = new WeakMap();

    function animateStatText(el, formattedTarget) {
        if (!el) return;
        var rawTargetStr = String(formattedTarget == null ? "" : formattedTarget);
        if (prefersReducedMotion) {
            el.textContent = rawTargetStr;
            return;
        }

        // Parse integer/currency/percent values cleanly while preserving prefixes/suffixes
        var match = rawTargetStr.match(/^([^\d\-]*)(-?[\d,]+(?:\.\d+)?)(.*)$/);
        if (!match) {
            el.textContent = rawTargetStr;
            return;
        }

        var prefix = match[1] || "";
        var numStr = match[2].replace(/,/g, "");
        var suffix = match[3] || "";
        var targetNum = parseFloat(numStr);
        if (!isFinite(targetNum)) {
            el.textContent = rawTargetStr;
            return;
        }

        var prevSaved = activeCounters.get(el);
        var startNum = (prevSaved && typeof prevSaved.value === "number") ? prevSaved.value : 0;
        if (prevSaved && prevSaved.targetStr === rawTargetStr) {
            el.textContent = rawTargetStr;
            return;
        }
        if (prevSaved && prevSaved.rafId) {
            window.cancelAnimationFrame(prevSaved.rafId);
        }

        if (startNum === targetNum) {
            el.textContent = rawTargetStr;
            activeCounters.set(el, { value: targetNum, targetStr: rawTargetStr, rafId: null });
            return;
        }

        var decimals = (numStr.indexOf(".") !== -1) ? (numStr.split(".")[1] || "").length : 0;
        var usesCommas = match[2].indexOf(",") !== -1;
        var duration = 620;
        var startTime = performance.now();

        function formatIntermediate(val) {
            var fixed = decimals > 0 ? val.toFixed(decimals) : String(Math.round(val));
            if (usesCommas) {
                var parts = fixed.split(".");
                parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ",");
                fixed = parts.join(".");
            }
            return prefix + fixed + suffix;
        }

        function step(now) {
            var elapsed = now - startTime;
            var t = Math.min(1, elapsed / duration);
            // Ease out cubic
            var eased = 1 - Math.pow(1 - t, 3);
            var currentVal = startNum + (targetNum - startNum) * eased;

            if (t >= 1) {
                el.textContent = rawTargetStr;
                activeCounters.set(el, { value: targetNum, targetStr: rawTargetStr, rafId: null });
            } else {
                el.textContent = formatIntermediate(currentVal);
                var nextId = window.requestAnimationFrame(step);
                activeCounters.set(el, { value: currentVal, targetStr: rawTargetStr, rafId: nextId });
            }
        }

        var rafId = window.requestAnimationFrame(step);
        activeCounters.set(el, { value: startNum, targetStr: rawTargetStr, rafId: rafId });
    }

    // ---------- 4. Scroll Reveal Observer ----------
    function initReveal() {
        var targets = document.querySelectorAll(".erp-reveal");
        if (!targets.length) return;

        if (prefersReducedMotion || !("IntersectionObserver" in window)) {
            targets.forEach(function (el) { el.classList.add("is-visible"); });
            return;
        }

        var observer = new IntersectionObserver(function (entries) {
            entries.forEach(function (entry) {
                if (entry.isIntersecting) {
                    entry.target.classList.add("is-visible");
                    observer.unobserve(entry.target);
                }
            });
        }, { threshold: 0.06, rootMargin: "0px 0px -20px 0px" });

        targets.forEach(function (el) {
            observer.observe(el);
        });
    }

    function boot() {
        initAmbientCanvas();
        attachTilt();
        initReveal();
    }

    window.ERP3D = {
        init: boot,
        attachTilt: attachTilt,
        animateStatText: animateStatText,
        initReveal: initReveal
    };

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", boot);
    } else {
        boot();
    }
})();
