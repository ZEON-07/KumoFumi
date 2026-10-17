import { API_BASE } from "./api.js";

/**
 * Authentication Controller (Public Signup, Username/Email Sign In, Session Invalidation)
 * Handles sliding overlay transitions, responsive layout, client-side validation,
 * password visibility, terms modal, and API communication.
 */
document.addEventListener("DOMContentLoaded", () => {
  // Elements
  const authContainer = document.getElementById("authCard");
  const signInForm = document.getElementById("signInForm");
  const signUpForm = document.getElementById("signUpForm");

  // Overlay Buttons
  const toSignUpBtn = document.getElementById("toSignUpBtn");
  const toSignInBtn = document.getElementById("toSignInBtn");

  // Mobile Switch
  const mobileSwitchBtn = document.getElementById("mobileSwitchBtn");
  const mobileSwitchText = document.getElementById("mobileSwitchText");

  // Sign In Inputs
  const signInUsernameInput = document.getElementById("signInUsername");
  const signInPasswordInput = document.getElementById("signInPassword");
  const signInPasswordToggle = document.getElementById("signInPasswordToggle");
  const signInSubmitBtn = document.getElementById("signInBtn");
  const signInAlert = document.getElementById("signInAlert");
  const forgotPasswordLink = document.getElementById("forgotPasswordLink");

  // Sign Up Inputs
  const signUpNameInput = document.getElementById("signUpName");
  const signUpUsernameInput = document.getElementById("signUpUsername");
  const signUpEmailInput = document.getElementById("signUpEmail");
  const signUpPasswordInput = document.getElementById("signUpPassword");
  const signUpPasswordToggle = document.getElementById("signUpPasswordToggle");
  const signUpConfirmPasswordInput = document.getElementById("signUpConfirmPassword");
  const signUpConfirmPasswordToggle = document.getElementById("signUpConfirmPasswordToggle");
  const signUpTermsCheckbox = document.getElementById("signUpTerms");
  const signUpSubmitBtn = document.getElementById("signUpBtn");
  const signUpAlert = document.getElementById("signUpAlert");
  const termsLink = document.getElementById("termsLink");
  const privacyLink = document.getElementById("privacyLink");

  // Forgot Password Elements
  const forgotPasswordModal = document.getElementById("forgotPasswordModal");
  const forgotPasswordForm = document.getElementById("forgotPasswordForm");
  const forgotPasswordIdentifier = document.getElementById("forgotPasswordIdentifier");
  const forgotPasswordError = document.getElementById("forgotPasswordError");
  const forgotPasswordSubmitBtn = document.getElementById("forgotPasswordSubmitBtn");
  const forgotPasswordAlert = document.getElementById("forgotPasswordAlert");
  const closeForgotPasswordBtn = document.getElementById("closeForgotPasswordBtn");
  const cancelForgotPasswordBtn = document.getElementById("cancelForgotPasswordBtn");

  // Reset Password Elements
  const resetPasswordModal = document.getElementById("resetPasswordModal");
  const resetPasswordForm = document.getElementById("resetPasswordForm");
  const resetPasswordToken = document.getElementById("resetPasswordToken");
  const newResetPassword = document.getElementById("newResetPassword");
  const newResetPasswordToggle = document.getElementById("newResetPasswordToggle");
  const newResetPasswordError = document.getElementById("newResetPasswordError");
  const confirmResetPassword = document.getElementById("confirmResetPassword");
  const confirmResetPasswordToggle = document.getElementById("confirmResetPasswordToggle");
  const confirmResetPasswordError = document.getElementById("confirmResetPasswordError");
  const resetPasswordSubmitBtn = document.getElementById("resetPasswordSubmitBtn");
  const resetPasswordAlert = document.getElementById("resetPasswordAlert");
  const closeResetPasswordBtn = document.getElementById("closeResetPasswordBtn");

  // State
  let isSignUp = false;

  // Check URL parameters (e.g. ?expired=true or ?mode=signup)
  const urlParams = new URLSearchParams(window.location.search);
  if (urlParams.get("expired") === "true") {
    const sessionAlert = document.getElementById("sessionAlert");
    if (sessionAlert) {
      sessionAlert.style.display = "flex";
    }
  }

  if (urlParams.get("mode") === "signup") {
    setAuthMode(true, false);
  } else {
    setAuthMode(false, false);
  }

  // Detect Password Reset Token link (?mode=reset-password&token=...)
  if (urlParams.get("mode") === "reset-password" && urlParams.get("token")) {
    if (resetPasswordModal && resetPasswordToken) {
      resetPasswordToken.value = urlParams.get("token");
      resetPasswordModal.classList.add("show");
      setTimeout(() => {
        if (newResetPassword) newResetPassword.focus();
      }, 200);
    }
  }

  /* =========================================
     ANIMATION & STATE MANAGEMENT
     ========================================= */

  function setAuthMode(toSignUpMode, animate = true) {
    isSignUp = Boolean(toSignUpMode);

    if (!authContainer) return;

    if (!animate) {
      authContainer.classList.add("no-transition");
    }

    if (isSignUp) {
      authContainer.classList.add("sign-up-active");
      updateAccessibilityState(true);
      if (mobileSwitchText) {
        mobileSwitchText.textContent = "Already have an account?";
      }
      if (mobileSwitchBtn) {
        mobileSwitchBtn.textContent = "Sign In";
      }
    } else {
      authContainer.classList.remove("sign-up-active");
      updateAccessibilityState(false);
      if (mobileSwitchText) {
        mobileSwitchText.textContent = "Don't have an account?";
      }
      if (mobileSwitchBtn) {
        mobileSwitchBtn.textContent = "Sign Up";
      }
    }

    if (!animate) {
      void authContainer.offsetWidth;
      authContainer.classList.remove("no-transition");
    }

    clearAllErrors();
  }

  function updateAccessibilityState(inSignUpMode) {
    const signInPanel = document.querySelector(".sign-in-panel");
    const signUpPanel = document.querySelector(".sign-up-panel");
    const overlayLeft = document.querySelector(".overlay-left");
    const overlayRight = document.querySelector(".overlay-right");

    if (inSignUpMode) {
      if (signInPanel) {
        signInPanel.setAttribute("aria-hidden", "true");
        setFormElementsTabindex(signInPanel, -1);
      }
      if (signUpPanel) {
        signUpPanel.setAttribute("aria-hidden", "false");
        setFormElementsTabindex(signUpPanel, 0);
      }
      if (overlayLeft) overlayLeft.setAttribute("aria-hidden", "false");
      if (overlayRight) overlayRight.setAttribute("aria-hidden", "true");
    } else {
      if (signInPanel) {
        signInPanel.setAttribute("aria-hidden", "false");
        setFormElementsTabindex(signInPanel, 0);
      }
      if (signUpPanel) {
        signUpPanel.setAttribute("aria-hidden", "true");
        setFormElementsTabindex(signUpPanel, -1);
      }
      if (overlayLeft) overlayLeft.setAttribute("aria-hidden", "true");
      if (overlayRight) overlayRight.setAttribute("aria-hidden", "false");
    }
  }

  function setFormElementsTabindex(container, tabindex) {
    if (!container) return;
    const focusable = container.querySelectorAll("input, button, a");
    focusable.forEach((el) => {
      el.tabIndex = tabindex;
    });
  }

  if (toSignUpBtn) {
    toSignUpBtn.addEventListener("click", () => setAuthMode(true, true));
  }

  if (toSignInBtn) {
    toSignInBtn.addEventListener("click", () => setAuthMode(false, true));
  }

  if (mobileSwitchBtn) {
    mobileSwitchBtn.addEventListener("click", () => {
      setAuthMode(!isSignUp, true);
    });
  }

  /* =========================================
     PASSWORD VISIBILITY CONTROLS
     ========================================= */

  function setupPasswordToggle(inputEl, toggleBtn) {
    if (!inputEl || !toggleBtn) return;

    toggleBtn.addEventListener("click", (e) => {
      e.preventDefault();
      const isPassword = inputEl.type === "password";
      inputEl.type = isPassword ? "text" : "password";

      const icon = toggleBtn.querySelector("i");
      if (icon) {
        if (isPassword) {
          icon.classList.remove("fa-eye");
          icon.classList.add("fa-eye-slash");
          toggleBtn.setAttribute("aria-label", "Hide password");
        } else {
          icon.classList.remove("fa-eye-slash");
          icon.classList.add("fa-eye");
          toggleBtn.setAttribute("aria-label", "Show password");
        }
      }
    });
  }

  setupPasswordToggle(signInPasswordInput, signInPasswordToggle);
  setupPasswordToggle(signUpPasswordInput, signUpPasswordToggle);
  setupPasswordToggle(signUpConfirmPasswordInput, signUpConfirmPasswordToggle);
  setupPasswordToggle(newResetPassword, newResetPasswordToggle);
  setupPasswordToggle(confirmResetPassword, confirmResetPasswordToggle);

  /* =========================================
     CLIENT-SIDE VALIDATION
     ========================================= */

  function setFieldError(inputId, errorMsgId, message) {
    const input = document.getElementById(inputId);
    const errorMsg = document.getElementById(errorMsgId);

    if (input) input.classList.add("input-error");
    if (errorMsg) {
      errorMsg.textContent = message;
      errorMsg.classList.add("visible");
    }
  }

  function clearFieldError(inputId, errorMsgId) {
    const input = document.getElementById(inputId);
    const errorMsg = document.getElementById(errorMsgId);

    if (input) input.classList.remove("input-error");
    if (errorMsg) {
      errorMsg.textContent = "";
      errorMsg.classList.remove("visible");
    }
  }

  function clearAllErrors() {
    document.querySelectorAll(".input-field").forEach((inp) => inp.classList.remove("input-error"));
    document.querySelectorAll(".field-error-msg").forEach((msg) => {
      msg.textContent = "";
      msg.classList.remove("visible");
    });
    if (signInAlert) {
      signInAlert.className = "form-alert-box";
      signInAlert.style.display = "none";
      signInAlert.textContent = "";
    }
    if (signUpAlert) {
      signUpAlert.className = "form-alert-box";
      signUpAlert.style.display = "none";
      signUpAlert.textContent = "";
    }
  }

  [
    { id: "signInUsername", err: "signInUsernameError" },
    { id: "signInPassword", err: "signInPasswordError" },
    { id: "signUpName", err: "signUpNameError" },
    { id: "signUpUsername", err: "signUpUsernameError" },
    { id: "signUpEmail", err: "signUpEmailError" },
    { id: "signUpPassword", err: "signUpPasswordError" },
    { id: "signUpConfirmPassword", err: "signUpConfirmPasswordError" },
    { id: "signUpTerms", err: "signUpTermsError" },
  ].forEach(({ id, err }) => {
    const el = document.getElementById(id);
    if (el) {
      el.addEventListener("input", () => clearFieldError(id, err));
      if (el.type === "checkbox") {
        el.addEventListener("change", () => clearFieldError(id, err));
      }
    }
  });

  /* =========================================
     SIGN IN SUBMISSION (API INTEGRATION)
     ========================================= */

  if (signInForm) {
    signInForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      clearAllErrors();

      const identifier = signInUsernameInput ? signInUsernameInput.value.trim() : "";
      const password = signInPasswordInput ? signInPasswordInput.value : "";

      if (!password) {
        setFieldError("signInPassword", "signInPasswordError", "Please enter your password.");
        return;
      }

      const payload = identifier ? { identifier, password } : { password };

      if (signInSubmitBtn) {
        signInSubmitBtn.disabled = true;
        signInSubmitBtn.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin"></i> Signing In...';
      }

      try {
        const response = await fetch(`${API_BASE}/api/login`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          credentials: "include",
          body: JSON.stringify(payload),
        });

        const data = await response.json().catch(() => ({}));

        if (!response.ok) {
          let errorMsg = data.error || data.message;
          if (!errorMsg) {
            if (response.status === 400) {
              errorMsg = "Invalid request data. Please enter your password.";
            } else if (response.status === 401) {
              errorMsg = identifier
                ? "Incorrect username/email or password. Please verify your credentials."
                : "Incorrect administrator password. Please try again.";
            } else if (response.status === 403) {
              if (data.code === "ACCOUNT_BANNED") {
                errorMsg = `Your account has been banned. Reason: ${data.ban_reason || "Contact administrator."}`;
              } else if (data.code === "ACCOUNT_DELETED") {
                errorMsg = "This account has been deleted.";
              } else {
                errorMsg = "Your account does not have permission to access the portal.";
              }
            } else if (response.status === 429) {
              errorMsg = "Too many login attempts. Please wait 60 seconds and try again.";
            } else if (response.status === 500) {
              errorMsg = "Server encountered an error. Please try again later.";
            } else {
              errorMsg = "Sign in failed. Please check your credentials.";
            }
          }
          showFormAlert(signInAlert, errorMsg, "error");
          return;
        }

        if (!data.token) {
          throw new Error("No authentication token returned by server.");
        }

        localStorage.setItem("adminToken", data.token);

        try {
          const payloadB64 = data.token.split(".")[1];
          const decoded = JSON.parse(atob(payloadB64.replace(/-/g, "+").replace(/_/g, "/")));
          localStorage.setItem("adminRole", decoded.role || (data.user?.role || "user"));
          localStorage.setItem("adminPlan", decoded.plan || (data.user?.plan || "free"));
          localStorage.setItem("adminUsername", decoded.username || (data.user?.username || (decoded.role === "superadmin" ? "Super Admin" : "User")));
        } catch (_) {
          localStorage.setItem("adminRole", data.user?.role || (identifier ? "user" : "superadmin"));
          localStorage.setItem("adminPlan", data.user?.plan || "free");
          localStorage.setItem("adminUsername", data.user?.username || (identifier || "Super Admin"));
        }

        showFormAlert(signInAlert, "Login successful! Redirecting...", "success");

        let redirectUrl = sessionStorage.getItem("redirectAfterLogin") || "builder.html";
        sessionStorage.removeItem("redirectAfterLogin");
        if (!redirectUrl || redirectUrl.includes("index.html") || redirectUrl.includes("login.html") || redirectUrl.includes("admin.html")) {
          redirectUrl = "builder.html";
        }

        setTimeout(() => {
          window.location.href = redirectUrl;
        }, 400);

      } catch (err) {
        console.error("Sign in error:", err);
        showFormAlert(signInAlert, "Network error. Please check your connection to the server.", "error");
      } finally {
        if (signInSubmitBtn) {
          signInSubmitBtn.disabled = false;
          signInSubmitBtn.innerHTML = "Sign In";
        }
      }
    });
  }

  /* =========================================
     PUBLIC SIGN UP SUBMISSION
     ========================================= */

  if (signUpForm) {
    signUpForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      clearAllErrors();

      const name = signUpNameInput ? signUpNameInput.value.trim() : "";
      const username = signUpUsernameInput ? signUpUsernameInput.value.trim() : "";
      const email = signUpEmailInput ? signUpEmailInput.value.trim() : "";
      const password = signUpPasswordInput ? signUpPasswordInput.value : "";
      const confirmPassword = signUpConfirmPasswordInput ? signUpConfirmPasswordInput.value : "";
      const termsAgreed = signUpTermsCheckbox ? signUpTermsCheckbox.checked : false;

      let isValid = true;

      if (!name || name.length < 2) {
        setFieldError("signUpName", "signUpNameError", "Please enter your full name (at least 2 characters).");
        isValid = false;
      }

      if (!username || username.length < 3) {
        setFieldError("signUpUsername", "signUpUsernameError", "Username must be at least 3 characters.");
        isValid = false;
      } else if (username.length > 32) {
        setFieldError("signUpUsername", "signUpUsernameError", "Username must be 32 characters or fewer.");
        isValid = false;
      } else if (!/^[a-zA-Z0-9_]+$/.test(username)) {
        setFieldError("signUpUsername", "signUpUsernameError", "Username can only contain letters, numbers, and underscores.");
        isValid = false;
      }

      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!email || !emailRegex.test(email)) {
        setFieldError("signUpEmail", "signUpEmailError", "Please enter a valid email address.");
        isValid = false;
      }

      if (!password || password.length < 8) {
        setFieldError("signUpPassword", "signUpPasswordError", "Password must be at least 8 characters.");
        isValid = false;
      } else if (!/[a-zA-Z]/.test(password) || !/[0-9!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?]/.test(password)) {
        setFieldError("signUpPassword", "signUpPasswordError", "Password must contain letters and at least one number or symbol.");
        isValid = false;
      }

      if (password !== confirmPassword) {
        setFieldError("signUpConfirmPassword", "signUpConfirmPasswordError", "Passwords do not match.");
        isValid = false;
      }

      if (!termsAgreed) {
        setFieldError("signUpTerms", "signUpTermsError", "You must agree to the Terms of Service and Privacy Policy.");
        isValid = false;
      }

      if (!isValid) return;

      if (signUpSubmitBtn) {
        signUpSubmitBtn.disabled = true;
        signUpSubmitBtn.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin"></i> Creating Account...';
      }

      try {
        const res = await fetch(`${API_BASE}/api/auth/signup`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          credentials: "include",
          body: JSON.stringify({
            name,
            username,
            email,
            password,
            confirmPassword,
            terms: true,
          }),
        });

        const data = await res.json().catch(() => ({}));

        if (!res.ok) {
          let errorMsg = data.message || data.error;
          if (!errorMsg) {
            if (res.status === 409) {
              errorMsg = "An account with this username or email already exists or is reserved.";
            } else if (res.status === 429) {
              errorMsg = "Too many signup attempts. Please wait 60 seconds and try again.";
            } else {
              errorMsg = "Could not complete signup. Please verify your information.";
            }
          }
          showFormAlert(signUpAlert, errorMsg, "error");
          return;
        }

        showFormAlert(signUpAlert, `Account created for "${data.user?.username || username}"! Switching to Sign In...`, "success");

        // Clear signup fields
        if (signUpPasswordInput) signUpPasswordInput.value = "";
        if (signUpConfirmPasswordInput) signUpConfirmPasswordInput.value = "";

        setTimeout(() => {
          if (signInUsernameInput) signInUsernameInput.value = username;
          if (signInPasswordInput) signInPasswordInput.focus();
          setAuthMode(false, true);
        }, 1200);

      } catch (err) {
        console.error("Sign up error:", err);
        showFormAlert(signUpAlert, "Network error. Please check your connection and try again.", "error");
      } finally {
        if (signUpSubmitBtn) {
          signUpSubmitBtn.disabled = false;
          signUpSubmitBtn.innerHTML = "Create Free Account";
        }
      }
    });
  }

  function showFormAlert(alertElement, message, type = "error") {
    if (!alertElement) return;
    alertElement.textContent = message;
    alertElement.className = `form-alert-box ${type}`;
    alertElement.style.display = "flex";
  }

  /* =========================================
     TERMS & PRIVACY POLICY MODALS
     ========================================= */

  if (termsLink) {
    termsLink.addEventListener("click", async (e) => {
      e.preventDefault();
      if (window.CustomDialog) {
        await CustomDialog.alert(
          "Zeon Forms Terms of Service:\n\n1. You are responsible for any forms created and data collected.\n2. Do not collect sensitive financial credentials or engage in phishing.\n3. Quota limits apply based on your subscription tier.\n4. Accounts in violation of security rules may be banned.",
          "Terms of Service"
        );
      } else {
        alert("Zeon Forms Terms of Service: Do not engage in phishing or illegal content. Quota limits apply based on your subscription tier.");
      }
    });
  }

  if (privacyLink) {
    privacyLink.addEventListener("click", async (e) => {
      e.preventDefault();
      if (window.CustomDialog) {
        await CustomDialog.alert(
          "Zeon Forms Privacy Policy:\n\n1. Passwords are securely hashed with PBKDF2.\n2. Form responses and files belong to the form creator.\n3. We never sell or share user account data.\n4. Account and form data can be managed and deleted from your dashboard.",
          "Privacy Policy"
        );
      } else {
        alert("Zeon Forms Privacy Policy: Passwords are encrypted. We do not sell your personal data.");
      }
    });
  }

  /* =========================================
     FORGOT PASSWORD & RESET PASSWORD MODALS
     ========================================= */

  function closeForgotModal() {
    if (forgotPasswordModal) {
      forgotPasswordModal.classList.remove("show");
    }
    if (forgotPasswordIdentifier) {
      forgotPasswordIdentifier.value = "";
      forgotPasswordIdentifier.classList.remove("input-error");
    }
    if (forgotPasswordError) {
      forgotPasswordError.textContent = "";
      forgotPasswordError.classList.remove("visible");
    }
    if (forgotPasswordAlert) {
      forgotPasswordAlert.style.display = "none";
      forgotPasswordAlert.textContent = "";
    }
  }

  if (forgotPasswordLink && forgotPasswordModal) {
    forgotPasswordLink.addEventListener("click", (e) => {
      e.preventDefault();
      forgotPasswordModal.classList.add("show");
      if (forgotPasswordIdentifier) {
        if (signInUsernameInput && signInUsernameInput.value.trim()) {
          forgotPasswordIdentifier.value = signInUsernameInput.value.trim();
        }
        setTimeout(() => forgotPasswordIdentifier.focus(), 150);
      }
    });
  }

  if (closeForgotPasswordBtn) {
    closeForgotPasswordBtn.addEventListener("click", closeForgotModal);
  }
  if (cancelForgotPasswordBtn) {
    cancelForgotPasswordBtn.addEventListener("click", closeForgotModal);
  }
  if (forgotPasswordModal) {
    forgotPasswordModal.addEventListener("click", (e) => {
      if (e.target === forgotPasswordModal) closeForgotModal();
    });
  }

  if (forgotPasswordIdentifier) {
    forgotPasswordIdentifier.addEventListener("input", () => {
      forgotPasswordIdentifier.classList.remove("input-error");
      if (forgotPasswordError) {
        forgotPasswordError.textContent = "";
        forgotPasswordError.classList.remove("visible");
      }
    });
  }

  if (forgotPasswordForm) {
    forgotPasswordForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const identifier = forgotPasswordIdentifier ? forgotPasswordIdentifier.value.trim() : "";

      if (!identifier) {
        if (forgotPasswordIdentifier) forgotPasswordIdentifier.classList.add("input-error");
        if (forgotPasswordError) {
          forgotPasswordError.textContent = "Please enter your username or email address.";
          forgotPasswordError.classList.add("visible");
        }
        return;
      }

      if (forgotPasswordSubmitBtn) {
        forgotPasswordSubmitBtn.disabled = true;
        forgotPasswordSubmitBtn.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin"></i> Sending Link...';
      }

      try {
        const res = await fetch(`${API_BASE}/api/auth/forgot-password`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ identifier }),
        });

        const data = await res.json().catch(() => ({}));

        if (!res.ok) {
          const errorMsg = data.error || data.message || "Failed to send reset link. Please try again.";
          showFormAlert(forgotPasswordAlert, errorMsg, "error");
          return;
        }

        showFormAlert(
          forgotPasswordAlert,
          data.message || "If an account exists with that username or email, a reset link has been sent.",
          "success"
        );

        if (forgotPasswordSubmitBtn) {
          forgotPasswordSubmitBtn.style.display = "none";
        }

        // In dev mode with simulated email, also log or notify
        if (data.devResetUrl) {
          console.log("[DEV] Password reset URL:", data.devResetUrl);
        }

        setTimeout(() => {
          closeForgotModal();
          if (forgotPasswordSubmitBtn) forgotPasswordSubmitBtn.style.display = "";
        }, 4000);

      } catch (err) {
        console.error("Forgot password error:", err);
        showFormAlert(forgotPasswordAlert, "Network error. Please check your connection and try again.", "error");
      } finally {
        if (forgotPasswordSubmitBtn) {
          forgotPasswordSubmitBtn.disabled = false;
          forgotPasswordSubmitBtn.innerHTML = "Send Reset Link";
        }
      }
    });
  }

  /* =========================================
     RESET PASSWORD SUBMISSION
     ========================================= */

  function closeResetModal() {
    if (resetPasswordModal) resetPasswordModal.classList.remove("show");
    if (newResetPassword) newResetPassword.value = "";
    if (confirmResetPassword) confirmResetPassword.value = "";
    if (newResetPasswordError) newResetPasswordError.textContent = "";
    if (confirmResetPasswordError) confirmResetPasswordError.textContent = "";
    if (resetPasswordAlert) resetPasswordAlert.style.display = "none";
    // Clean up URL query parameters
    try {
      const cleanUrl = window.location.origin + window.location.pathname;
      window.history.replaceState({}, document.title, cleanUrl);
    } catch (_) {}
  }

  if (closeResetPasswordBtn) {
    closeResetPasswordBtn.addEventListener("click", closeResetModal);
  }
  if (resetPasswordModal) {
    resetPasswordModal.addEventListener("click", (e) => {
      if (e.target === resetPasswordModal) closeResetModal();
    });
  }

  if (newResetPassword) {
    newResetPassword.addEventListener("input", () => {
      newResetPassword.classList.remove("input-error");
      if (newResetPasswordError) {
        newResetPasswordError.textContent = "";
        newResetPasswordError.classList.remove("visible");
      }
    });
  }

  if (confirmResetPassword) {
    confirmResetPassword.addEventListener("input", () => {
      confirmResetPassword.classList.remove("input-error");
      if (confirmResetPasswordError) {
        confirmResetPasswordError.textContent = "";
        confirmResetPasswordError.classList.remove("visible");
      }
    });
  }

  if (resetPasswordForm) {
    resetPasswordForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const token = resetPasswordToken ? resetPasswordToken.value.trim() : "";
      const password = newResetPassword ? newResetPassword.value : "";
      const confirmPassword = confirmResetPassword ? confirmResetPassword.value : "";

      let valid = true;

      if (!password || password.length < 8) {
        if (newResetPassword) newResetPassword.classList.add("input-error");
        if (newResetPasswordError) {
          newResetPasswordError.textContent = "Password must be at least 8 characters.";
          newResetPasswordError.classList.add("visible");
        }
        valid = false;
      } else if (!/[a-zA-Z]/.test(password) || !/[0-9!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?]/.test(password)) {
        if (newResetPassword) newResetPassword.classList.add("input-error");
        if (newResetPasswordError) {
          newResetPasswordError.textContent = "Password must contain letters and at least one number or symbol.";
          newResetPasswordError.classList.add("visible");
        }
        valid = false;
      }

      if (password !== confirmPassword) {
        if (confirmResetPassword) confirmResetPassword.classList.add("input-error");
        if (confirmResetPasswordError) {
          confirmResetPasswordError.textContent = "Passwords do not match.";
          confirmResetPasswordError.classList.add("visible");
        }
        valid = false;
      }

      if (!token) {
        showFormAlert(resetPasswordAlert, "Missing reset token. Please request a new link.", "error");
        valid = false;
      }

      if (!valid) return;

      if (resetPasswordSubmitBtn) {
        resetPasswordSubmitBtn.disabled = true;
        resetPasswordSubmitBtn.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin"></i> Updating Password...';
      }

      try {
        const res = await fetch(`${API_BASE}/api/auth/reset-password`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token, password, confirmPassword }),
        });

        const data = await res.json().catch(() => ({}));

        if (!res.ok) {
          const errorMsg = data.error || data.message || "Could not reset password. Please request a new link.";
          showFormAlert(resetPasswordAlert, errorMsg, "error");
          return;
        }

        showFormAlert(resetPasswordAlert, "Password updated successfully! Switching to Sign In...", "success");

        setTimeout(() => {
          closeResetModal();
          if (data.username && signInUsernameInput) {
            signInUsernameInput.value = data.username;
          }
          if (signInPasswordInput) {
            signInPasswordInput.value = "";
            signInPasswordInput.focus();
          }
          setAuthMode(false, true);
          showFormAlert(signInAlert, "Password reset successful! Please sign in with your new password.", "success");
        }, 1500);

      } catch (err) {
        console.error("Reset password error:", err);
        showFormAlert(resetPasswordAlert, "Network error. Please check your connection and try again.", "error");
      } finally {
        if (resetPasswordSubmitBtn) {
          resetPasswordSubmitBtn.disabled = false;
          resetPasswordSubmitBtn.innerHTML = "Update Password";
        }
      }
    });
  }
});
