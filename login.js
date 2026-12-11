// ==========================================================
// AI TRAINING CENTRE MONITOR - AUTHENTICATION CONTROLLER
// Zero demo bypasses, MongoDB + bcrypt + HttpOnly cookies
// ==========================================================

(function () {
    "use strict";

    var usernameInput = document.getElementById("username");
    var passwordInput = document.getElementById("password");
    var togglePassword = document.getElementById("togglePassword");
    var rememberCheckbox = document.getElementById("remember");
    var loginForm = document.getElementById("loginForm");
    var loginBtn = document.getElementById("loginBtn");
    var messageEl = document.getElementById("message");

    // Purge any stale legacy client auth storage immediately
    try {
        localStorage.removeItem("erpAuthToken");
        sessionStorage.removeItem("erpAuthToken");
        localStorage.removeItem("rememberAdmin");
        localStorage.removeItem("erpUserRole");
        localStorage.removeItem("erpUserName");
        sessionStorage.removeItem("adminLoggedIn");
        sessionStorage.removeItem("erpUserRole");
        sessionStorage.removeItem("erpUserName");
    } catch (e) {}

    function setMessage(el, text, type) {
        if (!el) return;
        el.textContent = text || "";
        if (type === "success") el.style.color = "#16a34a";
        else if (type === "info") el.style.color = "#2563eb";
        else if (type === "warning") el.style.color = "#b45309";
        else el.style.color = "#dc2626";
    }

    if (togglePassword && passwordInput) {
        togglePassword.addEventListener("click", function () {
            if (passwordInput.type === "password") {
                passwordInput.type = "text";
                this.classList.replace("fa-eye", "fa-eye-slash");
            } else {
                passwordInput.type = "password";
                this.classList.replace("fa-eye-slash", "fa-eye");
            }
        });
    }

    // Handle real login submission
    if (loginForm) {
        loginForm.addEventListener("submit", async function (e) {
            e.preventDefault();

            var identifier = usernameInput ? usernameInput.value.trim() : "";
            var passwordVal = passwordInput ? passwordInput.value : "";
            var rememberMe = Boolean(rememberCheckbox && rememberCheckbox.checked);

            if (!identifier || !passwordVal) {
                setMessage(messageEl, "Please enter both username/email and password.", "error");
                return;
            }

            if (loginBtn) {
                loginBtn.disabled = true;
                loginBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Signing In...';
            }
            setMessage(messageEl, "Verifying credentials...", "info");

            try {
                var res = await window.ERP.api.post("/auth/login", {
                    username: identifier,
                    password: passwordVal,
                    rememberMe: rememberMe
                });

                if (res && res.success && res.user) {
                    setMessage(messageEl, "Login verified (" + res.user.role + "). Redirecting...", "success");
                    if (typeof window.ERP.setVerifiedUser === "function") {
                        window.ERP.setVerifiedUser(res);
                    }
                    try {
                        localStorage.setItem("erpLastUsername", res.user.username || "");
                    } catch (err) {}

                    var targetRoute = res.redirectTo || "index.html";
                    window.location.replace(targetRoute);
                    return;
                }

                setMessage(messageEl, "Authentication failed. Please check your credentials.", "error");
            } catch (err) {
                var errMsg = (err && err.message) ? err.message : "Authentication failed.";
                if (errMsg.indexOf("Failed to fetch") !== -1) {
                    errMsg = "Unable to reach authentication server. Please verify the backend is running.";
                }
                setMessage(messageEl, errMsg, "error");
                if (passwordInput) passwordInput.value = "";
            } finally {
                if (loginBtn) {
                    loginBtn.disabled = false;
                    loginBtn.innerHTML = 'Login <i class="fa-solid fa-arrow-right"></i>';
                }
            }
        });
    }

    // ---------- 4-Step Email OTP Password Recovery Modal ----------
    var forgotLink = document.getElementById("forgotPassword");
    var forgotModal = document.getElementById("forgotPasswordModal");
    var closeForgotModal = document.getElementById("closeForgotModal");

    var stepPanes = {
        1: document.getElementById("otpStep1"),
        2: document.getElementById("otpStep2"),
        3: document.getElementById("otpStep3"),
        4: document.getElementById("otpStep4")
    };
    var stepNodes = document.querySelectorAll("#otpStepper .otp-step");

    var fpContactInput = document.getElementById("fpContact");
    var fpSendOtpForm = document.getElementById("fpSendOtpForm");
    var fpSendOtpBtn = document.getElementById("fpSendOtpBtn");
    var fpStep1Msg = document.getElementById("fpStep1Msg");

    var fpOtpSentNote = document.getElementById("fpOtpSentNote");
    var fpDemoOtpBanner = document.getElementById("fpDemoOtpBanner");
    var fpDemoOtpValue = document.getElementById("fpDemoOtpValue");
    var fpCopyOtpBtn = document.getElementById("fpCopyOtpBtn");
    var fpOtpCodeInput = document.getElementById("fpOtpCode");
    var fpVerifyOtpForm = document.getElementById("fpVerifyOtpForm");
    var fpVerifyOtpBtn = document.getElementById("fpVerifyOtpBtn");
    var fpResendOtpBtn = document.getElementById("fpResendOtpBtn");
    var fpChangeEmailBtn = document.getElementById("fpChangeEmailBtn");
    var fpStep2Msg = document.getElementById("fpStep2Msg");

    var fpResetPasswordForm = document.getElementById("fpResetPasswordForm");
    var rpNewPassword = document.getElementById("rpNewPassword");
    var rpConfirmPassword = document.getElementById("rpConfirmPassword");
    var toggleResetNewPassword = document.getElementById("toggleResetNewPassword");
    var toggleResetConfirmPassword = document.getElementById("toggleResetConfirmPassword");
    var fpResetBtn = document.getElementById("fpResetBtn");
    var fpStep3Msg = document.getElementById("fpStep3Msg");

    var fpBackToLoginBtn = document.getElementById("fpBackToLoginBtn");

    var recoveryContact = "";
    var verifiedResetSessionToken = "";
    var cooldownTimer = null;

    function bindPasswordToggle(toggleEl, inputEl) {
        if (!toggleEl || !inputEl) return;
        toggleEl.addEventListener("click", function () {
            if (inputEl.type === "password") {
                inputEl.type = "text";
                this.classList.replace("fa-eye", "fa-eye-slash");
            } else {
                inputEl.type = "password";
                this.classList.replace("fa-eye-slash", "fa-eye");
            }
        });
    }

    bindPasswordToggle(toggleResetNewPassword, rpNewPassword);
    bindPasswordToggle(toggleResetConfirmPassword, rpConfirmPassword);

    function clearCooldownTimer() {
        if (cooldownTimer) {
            clearInterval(cooldownTimer);
            cooldownTimer = null;
        }
    }

    function startResendCooldown(seconds) {
        clearCooldownTimer();
        if (!fpResendOtpBtn) return;
        var remaining = Math.max(0, Number(seconds || 30));

        function updateLabel() {
            if (remaining <= 0) {
                clearCooldownTimer();
                fpResendOtpBtn.disabled = false;
                fpResendOtpBtn.textContent = "Resend OTP";
            } else {
                fpResendOtpBtn.disabled = true;
                fpResendOtpBtn.textContent = "Resend OTP (" + remaining + "s)";
                remaining--;
            }
        }

        updateLabel();
        if (remaining > 0) {
            cooldownTimer = setInterval(updateLabel, 1000);
        }
    }

    function hideDemoOtpBanner() {
        if (fpDemoOtpBanner) fpDemoOtpBanner.hidden = true;
        if (fpDemoOtpValue) fpDemoOtpValue.textContent = "------";
    }

    function setRecoveryStep(stepNum) {
        for (var s = 1; s <= 4; s++) {
            if (stepPanes[s]) stepPanes[s].hidden = s !== stepNum;
        }
        for (var i = 0; i < stepNodes.length; i++) {
            var n = Number(stepNodes[i].getAttribute("data-step"));
            stepNodes[i].classList.toggle("active", n === stepNum);
            stepNodes[i].classList.toggle("done", n < stepNum);
        }
    }

    function resetRecoveryWizard() {
        clearCooldownTimer();
        recoveryContact = "";
        verifiedResetSessionToken = "";
        hideDemoOtpBanner();
        if (fpSendOtpForm) fpSendOtpForm.reset();
        if (fpVerifyOtpForm) fpVerifyOtpForm.reset();
        if (fpResetPasswordForm) fpResetPasswordForm.reset();
        if (rpNewPassword) rpNewPassword.type = "password";
        if (rpConfirmPassword) rpConfirmPassword.type = "password";
        setMessage(fpStep1Msg, "", "info");
        setMessage(fpStep2Msg, "", "info");
        setMessage(fpStep3Msg, "", "info");
        setRecoveryStep(1);
    }

    function maskContactForDisplay(val) {
        var str = String(val || "").trim();
        if (str.indexOf("@") !== -1) {
            var parts = str.split("@");
            if (parts.length !== 2) return str;
            var local = parts[0];
            if (local.length <= 2) return local[0] + "***@" + parts[1];
            return local.slice(0, 2) + "***" + local.slice(-1) + "@" + parts[1];
        }
        var digits = str.replace(/\D/g, "");
        if (digits.length >= 6) {
            return "*".repeat(digits.length - 4) + digits.slice(-4);
        }
        return str;
    }

    if (fpOtpCodeInput) {
        fpOtpCodeInput.addEventListener("input", function () {
            this.value = this.value.replace(/\D/g, "").slice(0, 6);
        });
    }

    if (fpCopyOtpBtn && fpOtpCodeInput && fpDemoOtpValue) {
        fpCopyOtpBtn.addEventListener("click", function () {
            var val = (fpDemoOtpValue.textContent || "").trim();
            if (/^\d{6}$/.test(val)) {
                fpOtpCodeInput.value = val;
                fpOtpCodeInput.focus();
            }
        });
    }

    if (forgotLink && forgotModal) {
        forgotLink.addEventListener("click", function (e) {
            e.preventDefault();
            resetRecoveryWizard();
            if (fpContactInput && usernameInput && usernameInput.value.indexOf("@") !== -1) {
                fpContactInput.value = usernameInput.value.trim();
            }
            forgotModal.hidden = false;
        });
    }

    if (closeForgotModal && forgotModal) {
        closeForgotModal.addEventListener("click", function () {
            forgotModal.hidden = true;
            resetRecoveryWizard();
        });
        forgotModal.addEventListener("click", function (e) {
            if (e.target === forgotModal) {
                forgotModal.hidden = true;
                resetRecoveryWizard();
            }
        });
    }

    async function requestOtpForContact(contact, targetMsgEl, triggerBtn) {
        if (triggerBtn) triggerBtn.disabled = true;
        setMessage(targetMsgEl, "Generating 6-digit verification code...", "info");

        try {
            verifiedResetSessionToken = "";
            var res = await window.ERP.api.post("/auth/forgot-password", { contact: contact });
            recoveryContact = contact;
            if (fpOtpSentNote) {
                var targetLabel = (res && res.maskedContact) || maskContactForDisplay(contact);
                fpOtpSentNote.textContent = "Enter the 6-digit OTP generated for " + targetLabel + " (expires in 5 minutes, max 5 attempts).";
            }

            if (res && res.demoMode === true && typeof res.demoOtp === "string" && /^\d{6}$/.test(res.demoOtp)) {
                if (fpDemoOtpValue) fpDemoOtpValue.textContent = res.demoOtp;
                if (fpDemoOtpBanner) fpDemoOtpBanner.hidden = false;
            } else {
                hideDemoOtpBanner();
            }

            setMessage(fpStep1Msg, "", "info");
            setMessage(fpStep2Msg, (res && res.message) || "Verification code sent successfully", "success");
            setRecoveryStep(2);
            if (fpOtpCodeInput) {
                fpOtpCodeInput.value = "";
                fpOtpCodeInput.focus();
            }
            startResendCooldown((res && res.cooldownSeconds) || 30);
        } catch (err) {
            setMessage(targetMsgEl, (err && err.message) || "Unable to send verification code.", "error");
            if (triggerBtn && targetMsgEl !== fpStep2Msg) {
                triggerBtn.disabled = false;
            }
        } finally {
            if (triggerBtn && targetMsgEl === fpStep1Msg) {
                triggerBtn.disabled = false;
            }
        }
    }

    if (fpSendOtpForm) {
        fpSendOtpForm.addEventListener("submit", async function (e) {
            e.preventDefault();
            var contactVal = fpContactInput ? fpContactInput.value.trim() : "";
            var isEmail = contactVal.indexOf("@") !== -1;
            var validEmail = isEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactVal.toLowerCase());
            var digits = contactVal.replace(/\D/g, "");
            var validMobile = !isEmail && digits.length >= 10 && digits.length <= 15;

            if (!validEmail && !validMobile) {
                setMessage(fpStep1Msg, "Please enter a valid registered email address or mobile number.", "error");
                return;
            }
            await requestOtpForContact(contactVal, fpStep1Msg, fpSendOtpBtn);
        });
    }

    if (fpResendOtpBtn) {
        fpResendOtpBtn.addEventListener("click", async function () {
            if (!recoveryContact || fpResendOtpBtn.disabled) return;
            await requestOtpForContact(recoveryContact, fpStep2Msg, fpResendOtpBtn);
        });
    }

    if (fpChangeEmailBtn) {
        fpChangeEmailBtn.addEventListener("click", function () {
            clearCooldownTimer();
            verifiedResetSessionToken = "";
            hideDemoOtpBanner();
            setMessage(fpStep2Msg, "", "info");
            setRecoveryStep(1);
            if (fpContactInput) fpContactInput.focus();
        });
    }

    if (fpVerifyOtpForm) {
        fpVerifyOtpForm.addEventListener("submit", async function (e) {
            e.preventDefault();
            var otpVal = fpOtpCodeInput ? fpOtpCodeInput.value.trim() : "";
            if (!/^\d{6}$/.test(otpVal)) {
                setMessage(fpStep2Msg, "Please enter a valid 6-digit verification code.", "error");
                return;
            }

            if (fpVerifyOtpBtn) fpVerifyOtpBtn.disabled = true;
            setMessage(fpStep2Msg, "Verifying OTP...", "info");

            try {
                var res = await window.ERP.api.post("/auth/verify-otp", {
                    contact: recoveryContact,
                    otp: otpVal
                });
                if (res && res.verified) {
                    verifiedResetSessionToken = res.resetSessionToken || "";
                    clearCooldownTimer();
                    hideDemoOtpBanner();
                    setMessage(fpStep2Msg, "", "info");
                    setMessage(fpStep3Msg, "", "info");
                    setRecoveryStep(3);
                    if (rpNewPassword) rpNewPassword.focus();
                } else {
                    setMessage(fpStep2Msg, "OTP verification failed. Please check the code.", "error");
                }
            } catch (err) {
                setMessage(fpStep2Msg, (err && err.message) || "Invalid or expired OTP.", "error");
                if (err && err.data && (err.data.code === "OTP_MAX_ATTEMPTS" || err.data.code === "OTP_EXPIRED")) {
                    clearCooldownTimer();
                    hideDemoOtpBanner();
                    if (fpResendOtpBtn) {
                        fpResendOtpBtn.disabled = false;
                        fpResendOtpBtn.textContent = "Resend OTP";
                    }
                }
            } finally {
                if (fpVerifyOtpBtn) fpVerifyOtpBtn.disabled = false;
            }
        });
    }

    if (fpResetPasswordForm) {
        fpResetPasswordForm.addEventListener("submit", async function (e) {
            e.preventDefault();
            var newPass = rpNewPassword ? rpNewPassword.value : "";
            var confirmPass = rpConfirmPassword ? rpConfirmPassword.value : "";

            if (newPass.length < 8 || !/[a-zA-Z]/.test(newPass) || !/[0-9]/.test(newPass)) {
                setMessage(fpStep3Msg, "Password must be at least 8 characters and include both letters and numbers.", "error");
                return;
            }
            if (newPass !== confirmPass) {
                setMessage(fpStep3Msg, "New password and confirmation do not match.", "error");
                return;
            }

            if (fpResetBtn) fpResetBtn.disabled = true;
            setMessage(fpStep3Msg, "Updating password in MongoDB...", "info");

            try {
                await window.ERP.api.request("/auth/reset-password", {
                    method: "POST",
                    headers: verifiedResetSessionToken ? { "X-Reset-Session": verifiedResetSessionToken } : {},
                    body: JSON.stringify({
                        newPassword: newPass,
                        confirmPassword: confirmPass,
                        resetSessionToken: verifiedResetSessionToken
                    })
                });
                verifiedResetSessionToken = "";
                fpResetPasswordForm.reset();
                hideDemoOtpBanner();
                setRecoveryStep(4);
            } catch (err) {
                setMessage(fpStep3Msg, (err && err.message) || "Unable to reset password. Verification may have expired.", "error");
            } finally {
                if (fpResetBtn) fpResetBtn.disabled = false;
            }
        });
    }

    if (fpBackToLoginBtn) {
        fpBackToLoginBtn.addEventListener("click", function () {
            var targetContact = recoveryContact;
            if (forgotModal) forgotModal.hidden = true;
            resetRecoveryWizard();
            if (usernameInput && targetContact && targetContact.indexOf("@") !== -1) {
                usernameInput.value = targetContact;
            }
            if (passwordInput) {
                passwordInput.value = "";
                passwordInput.focus();
            }
            setMessage(messageEl, "Password reset successful. Please sign in with your new password.", "success");
        });
    }

    // ---------- Conditional Initial Super Admin Bootstrap (zero users only) ----------
    var setupBanner = document.getElementById("initialSetupBanner");
    var setupModal = document.getElementById("initialSetupModal");
    var openSetupBtn = document.getElementById("openInitialSetupBtn");
    var closeSetupModal = document.getElementById("closeSetupModal");
    var setupForm = document.getElementById("initialSetupForm");
    var setupMsg = document.getElementById("setupMsg");

    if (openSetupBtn && setupModal) {
        openSetupBtn.addEventListener("click", function () {
            setupModal.hidden = false;
            setMessage(setupMsg, "", "info");
        });
    }
    if (closeSetupModal && setupModal) {
        closeSetupModal.addEventListener("click", function () {
            setupModal.hidden = true;
        });
    }
    if (setupForm) {
        setupForm.addEventListener("submit", async function (e) {
            e.preventDefault();
            var btn = document.getElementById("setupSubmitBtn");
            if (btn) btn.disabled = true;
            setMessage(setupMsg, "Creating Super Admin account...", "info");

            try {
                var res = await window.ERP.api.post("/auth/setup-admin", {
                    name: document.getElementById("setupName").value.trim(),
                    username: document.getElementById("setupUsername").value.trim(),
                    email: document.getElementById("setupEmail").value.trim(),
                    password: document.getElementById("setupPassword").value
                });
                setMessage(setupMsg, (res && res.message) || "Super Admin created.", "success");
                if (setupBanner) setupBanner.hidden = true;
                setTimeout(function () {
                    if (setupModal) setupModal.hidden = true;
                    setMessage(messageEl, "Super Admin created in MongoDB. Please sign in.", "success");
                }, 1000);
            } catch (err) {
                setMessage(setupMsg, err.message || "Failed to create Super Admin.", "error");
            } finally {
                if (btn) btn.disabled = false;
            }
        });
    }

    // ---------- Page Initialization ----------
    window.addEventListener("DOMContentLoaded", async function () {
        // Always start with clean empty login fields
        if (usernameInput) usernameInput.value = "";
        if (passwordInput) passwordInput.value = "";

        var params = new URLSearchParams(window.location.search || "");
        var reason = params.get("reason");
        if (reason === "expired") {
            setMessage(messageEl, "Your session has expired. Please log in again.", "warning");
        } else if (reason === "auth_required") {
            setMessage(messageEl, "Authentication required. Please log in to continue.", "warning");
        } else if (reason === "logged_out") {
            setMessage(messageEl, "You have been signed out securely.", "success");
        }

        if (!window.ERP || !window.ERP.api) return;

        try {
            var sessionRes = await window.ERP.api.get("/auth/session");
            if (sessionRes && sessionRes.authenticated && sessionRes.redirectTo) {
                window.location.replace(sessionRes.redirectTo);
                return;
            }
        } catch (err) {
            // Stay on login page when session probe fails
        }

        try {
            var setupRes = await window.ERP.api.get("/auth/setup-status");
            if (setupRes && setupRes.needsInitialSetup && setupBanner) {
                setupBanner.hidden = false;
            }
        } catch (err) {
            // Keep bootstrap hidden on error
        }
    });
})();
