import { API_BASE } from "./api.js";

// --- Rich Text Formatting Parser ---
export function parseFormattedText(text) {
  if (!text) return "";
  if (typeof text !== "string") return String(text);

  let clean = text
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, "")
    .replace(/on\w+\s*=\s*(['"]).*?\1/gi, "")
    .replace(/javascript:/gi, "");

  clean = clean.replace(/\*\*(.*?)\*\*/g, "<b>$1</b>");
  clean = clean.replace(/(^|[^*])\*([^*]+)\*(?!\*)/g, "$1<i>$2</i>");
  clean = clean.replace(/__(.*?)__/g, "<u>$1</u>");
  clean = clean.replace(/\n/g, "<br>");

  return clean;
}

// --- Browser Identifier for Multiple Response Protection ---
export function getOrCreateBrowserIdentifier() {
  const STORAGE_KEY = "zeon_form_browser_id";
  const COOKIE_NAME = "cf_forms_bid";

  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored && stored.length >= 16) {
      return stored;
    }
  } catch (e) {}

  try {
    const match = document.cookie.match(
      new RegExp("(^|;\\s*)" + COOKIE_NAME + "=([^;]+)"),
    );
    if (match && match[2] && match[2].length >= 16) {
      const val = decodeURIComponent(match[2]);
      try {
        localStorage.setItem(STORAGE_KEY, val);
      } catch (e) {}
      return val;
    }
  } catch (e) {}

  let newId = "";
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    newId = crypto.randomUUID();
  } else {
    newId = "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(
      /[xy]/g,
      function (c) {
        const r = (Math.random() * 16) | 0;
        const v = c === "x" ? r : (r & 0x3) | 0x8;
        return v.toString(16);
      },
    );
  }

  try {
    localStorage.setItem(STORAGE_KEY, newId);
  } catch (e) {}

  try {
    document.cookie = `${COOKIE_NAME}=${encodeURIComponent(newId)}; path=/; max-age=31536000; SameSite=Lax`;
  } catch (e) {}

  return newId;
}

document.addEventListener("DOMContentLoaded", () => {
    const form = document.getElementById("registrationForm");
    const container = document.getElementById("formFieldsContainer");
    const submitBtn = document.getElementById("submitBtn");
    const successMessage = document.getElementById("successMessage");
    const registerAnotherBtn = document.getElementById("registerAnother");
    const formClosedMessage = document.getElementById("formClosedMessage");

    const urlParams = new URLSearchParams(window.location.search);
    const formSlug = urlParams.get('form') || urlParams.get('id');

    // --- 3-Minute Idle Timeout (Privacy Security for Shared Devices) ---
    let userIdleTimer;
    const USER_IDLE_TIMEOUT_MS = 3 * 60 * 1000; // 3 minutes

    function resetUserIdleTimer() {
        clearTimeout(userIdleTimer);
        userIdleTimer = setTimeout(() => {
            // Do not reset if the form is already successfully submitted or closed
            if (form.style.display !== "none") {
                alert("Your session has timed out due to inactivity. The form has been reset for your privacy.");
                window.location.reload();
            }
        }, USER_IDLE_TIMEOUT_MS);
    }

    // Set initial timer
    resetUserIdleTimer();

    // Reset timer on any user activity
    const activityEvents = ['mousemove', 'keydown', 'mousedown', 'touchstart', 'scroll'];
    activityEvents.forEach(evt => {
        document.addEventListener(evt, resetUserIdleTimer, true);
    });

    // Regional
    const countryData = [
        { name: "Afghanistan", code: "AF", dial: "+93", flag: "🇦🇫", len: [9] },
        { name: "Albania", code: "AL", dial: "+355", flag: "🇦🇱", len: [9] },
        { name: "Algeria", code: "DZ", dial: "+213", flag: "🇩🇿", len: [9] },
        { name: "Andorra", code: "AD", dial: "+376", flag: "🇦🇩", len: [6] },
        { name: "Angola", code: "AO", dial: "+244", flag: "🇦🇴", len: [9] },
        { name: "Argentina", code: "AR", dial: "+54", flag: "🇦🇷", len: [10] },
        { name: "Armenia", code: "AM", dial: "+374", flag: "🇦🇲", len: [8] },
        { name: "Australia", code: "AU", dial: "+61", flag: "🇦🇺", len: [9] },
        { name: "Austria", code: "AT", dial: "+43", flag: "🇦🇹", len: [10, 11] },
        { name: "Azerbaijan", code: "AZ", dial: "+994", flag: "🇦🇿", len: [9] },
        { name: "Bahrain", code: "BH", dial: "+973", flag: "🇧🇭", len: [8] },
        { name: "Bangladesh", code: "BD", dial: "+880", flag: "🇧🇩", len: [10] },
        { name: "Belarus", code: "BY", dial: "+375", flag: "🇧🇾", len: [9] },
        { name: "Belgium", code: "BE", dial: "+32", flag: "🇧🇪", len: [9] },
        { name: "Bhutan", code: "BT", dial: "+975", flag: "🇧🇹", len: [8] },
        { name: "Bolivia", code: "BO", dial: "+591", flag: "🇧🇴", len: [8] },
        { name: "Bosnia and Herzegovina", code: "BA", dial: "+387", flag: "🇧🇦", len: [8] },
        { name: "Botswana", code: "BW", dial: "+267", flag: "🇧🇼", len: [8] },
        { name: "Brazil", code: "BR", dial: "+55", flag: "🇧🇷", len: [10, 11] },
        { name: "Bulgaria", code: "BG", dial: "+359", flag: "🇧🇬", len: [8, 9] },
        { name: "Cambodia", code: "KH", dial: "+855", flag: "🇰🇭", len: [8, 9] },
        { name: "Cameroon", code: "CM", dial: "+237", flag: "🇨🇲", len: [9] },
        { name: "Canada", code: "CA", dial: "+1", flag: "🇨🇦", len: [10] },
        { name: "Chile", code: "CL", dial: "+56", flag: "🇨🇱", len: [9] },
        { name: "China", code: "CN", dial: "+86", flag: "🇨🇳", len: [11] },
        { name: "Colombia", code: "CO", dial: "+57", flag: "🇨🇴", len: [10] },
        { name: "Costa Rica", code: "CR", dial: "+506", flag: "🇨🇷", len: [8] },
        { name: "Croatia", code: "HR", dial: "+385", flag: "🇭🇷", len: [8, 9] },
        { name: "Cuba", code: "CU", dial: "+53", flag: "🇨🇺", len: [8] },
        { name: "Cyprus", code: "CY", dial: "+357", flag: "🇨🇾", len: [8] },
        { name: "Czech Republic", code: "CZ", dial: "+420", flag: "🇨🇿", len: [9] },
        { name: "Denmark", code: "DK", dial: "+45", flag: "🇩🇰", len: [8] },
        { name: "Dominican Republic", code: "DO", dial: "+1", flag: "🇩🇴", len: [10] },
        { name: "Ecuador", code: "EC", dial: "+593", flag: "🇪🇨", len: [9] },
        { name: "Egypt", code: "EG", dial: "+20", flag: "🇪🇬", len: [10] },
        { name: "El Salvador", code: "SV", dial: "+503", flag: "🇸🇻", len: [8] },
        { name: "Estonia", code: "EE", dial: "+372", flag: "🇪🇪", len: [7, 8] },
        { name: "Ethiopia", code: "ET", dial: "+251", flag: "🇪🇹", len: [9] },
        { name: "Fiji", code: "FJ", dial: "+679", flag: "🇫🇯", len: [7] },
        { name: "Finland", code: "FI", dial: "+358", flag: "🇫🇮", len: [5, 12] },
        { name: "France", code: "FR", dial: "+33", flag: "🇫🇷", len: [9] },
        { name: "Georgia", code: "GE", dial: "+995", flag: "🇬🇪", len: [9] },
        { name: "Germany", code: "DE", dial: "+49", flag: "🇩🇪", len: [11] },
        { name: "Ghana", code: "GH", dial: "+233", flag: "🇬🇭", len: [9] },
        { name: "Greece", code: "GR", dial: "+30", flag: "🇬🇷", len: [10] },
        { name: "Guatemala", code: "GT", dial: "+502", flag: "🇬🇹", len: [8] },
        { name: "Honduras", code: "HN", dial: "+504", flag: "🇭🇳", len: [8] },
        { name: "Hong Kong", code: "HK", dial: "+852", flag: "🇭🇰", len: [8] },
        { name: "Hungary", code: "HU", dial: "+36", flag: "🇭🇺", len: [9] },
        { name: "Iceland", code: "IS", dial: "+354", flag: "🇮🇸", len: [7] },
        { name: "India", code: "IN", dial: "+91", flag: "🇮🇳", len: [10] },
        { name: "Indonesia", code: "ID", dial: "+62", flag: "🇮🇩", len: [9, 12] },
        { name: "Iran", code: "IR", dial: "+98", flag: "🇮🇷", len: [10] },
        { name: "Iraq", code: "IQ", dial: "+964", flag: "🇮🇶", len: [10] },
        { name: "Ireland", code: "IE", dial: "+353", flag: "🇮🇪", len: [9] },
        { name: "Israel", code: "IL", dial: "+972", flag: "🇮🇱", len: [9] },
        { name: "Italy", code: "IT", dial: "+39", flag: "🇮🇹", len: [10] },
        { name: "Jamaica", code: "JM", dial: "+1", flag: "🇯🇲", len: [10] },
        { name: "Japan", code: "JP", dial: "+81", flag: "🇯🇵", len: [10] },
        { name: "Jordan", code: "JO", dial: "+962", flag: "🇯🇴", len: [9] },
        { name: "Kazakhstan", code: "KZ", dial: "+7", flag: "🇰🇿", len: [10] },
        { name: "Kenya", code: "KE", dial: "+254", flag: "🇰🇪", len: [9] },
        { name: "Kuwait", code: "KW", dial: "+965", flag: "🇰🇼", len: [8] },
        { name: "Kyrgyzstan", code: "KG", dial: "+996", flag: "🇰🇬", len: [9] },
        { name: "Laos", code: "LA", dial: "+856", flag: "🇱🇦", len: [10] },
        { name: "Latvia", code: "LV", dial: "+371", flag: "🇱🇻", len: [8] },
        { name: "Lebanon", code: "LB", dial: "+961", flag: "🇱🇧", len: [7, 8] },
        { name: "Libya", code: "LY", dial: "+218", flag: "🇱🇾", len: [9] },
        { name: "Lithuania", code: "LT", dial: "+370", flag: "🇱🇹", len: [8] },
        { name: "Luxembourg", code: "LU", dial: "+352", flag: "🇱🇺", len: [9] },
        { name: "Macau", code: "MO", dial: "+853", flag: "🇲🇴", len: [8] },
        { name: "Macedonia", code: "MK", dial: "+389", flag: "🇲🇰", len: [8] },
        { name: "Madagascar", code: "MG", dial: "+261", flag: "🇲🇬", len: [9] },
        { name: "Malaysia", code: "MY", dial: "+60", flag: "🇲🇾", len: [9, 10] },
        { name: "Maldives", code: "MV", dial: "+960", flag: "🇲🇻", len: [7] },
        { name: "Malta", code: "MT", dial: "+356", flag: "🇲🇹", len: [8] },
        { name: "Mexico", code: "MX", dial: "+52", flag: "🇲🇽", len: [10] },
        { name: "Moldova", code: "MD", dial: "+373", flag: "🇲🇩", len: [8] },
        { name: "Monaco", code: "MC", dial: "+377", flag: "🇲🇨", len: [8, 9] },
        { name: "Mongolia", code: "MN", dial: "+976", flag: "🇲🇳", len: [8] },
        { name: "Montenegro", code: "ME", dial: "+382", flag: "🇲🇪", len: [8] },
        { name: "Morocco", code: "MA", dial: "+212", flag: "🇲🇦", len: [9] },
        { name: "Myanmar", code: "MM", dial: "+95", flag: "🇲🇲", len: [8, 9] },
        { name: "Namibia", code: "NA", dial: "+264", flag: "🇳🇦", len: [8, 9] },
        { name: "Nepal", code: "NP", dial: "+977", flag: "🇳🇵", len: [10] },
        { name: "Netherlands", code: "NL", dial: "+31", flag: "🇳🇱", len: [9] },
        { name: "New Zealand", code: "NZ", dial: "+64", flag: "🇳🇿", len: [8, 10] },
        { name: "Nicaragua", code: "NI", dial: "+505", flag: "🇳🇮", len: [8] },
        { name: "Nigeria", code: "NG", dial: "+234", flag: "🇳🇬", len: [10] },
        { name: "Norway", code: "NO", dial: "+47", flag: "🇳🇴", len: [8] },
        { name: "Oman", code: "OM", dial: "+968", flag: "🇴🇲", len: [8] },
        { name: "Pakistan", code: "PK", dial: "+92", flag: "🇵🇰", len: [10] },
        { name: "Palestine", code: "PS", dial: "+970", flag: "🇵🇸", len: [9] },
        { name: "Panama", code: "PA", dial: "+507", flag: "🇵🇦", len: [7, 8] },
        { name: "Paraguay", code: "PY", dial: "+595", flag: "🇵🇾", len: [9] },
        { name: "Peru", code: "PE", dial: "+51", flag: "🇵🇪", len: [9] },
        { name: "Philippines", code: "PH", dial: "+63", flag: "🇵🇭", len: [10] },
        { name: "Poland", code: "PL", dial: "+48", flag: "🇵🇱", len: [9] },
        { name: "Portugal", code: "PT", dial: "+351", flag: "🇵🇹", len: [9] },
        { name: "Puerto Rico", code: "PR", dial: "+1", flag: "🇵🇷", len: [10] },
        { name: "Qatar", code: "QA", dial: "+974", flag: "🇶🇦", len: [8] },
        { name: "Romania", code: "RO", dial: "+40", flag: "🇷🇴", len: [9] },
        { name: "Russia", code: "RU", dial: "+7", flag: "🇷🇺", len: [10] },
        { name: "Saudi Arabia", code: "SA", dial: "+966", flag: "🇸🇦", len: [9] },
        { name: "Senegal", code: "SN", dial: "+221", flag: "🇸🇳", len: [9] },
        { name: "Serbia", code: "RS", dial: "+381", flag: "🇷🇸", len: [8, 9] },
        { name: "Singapore", code: "SG", dial: "+65", flag: "🇸🇬", len: [8] },
        { name: "Slovakia", code: "SK", dial: "+421", flag: "🇸🇰", len: [9] },
        { name: "Slovenia", code: "SI", dial: "+386", flag: "🇸🇮", len: [8] },
        { name: "South Africa", code: "ZA", dial: "+27", flag: "🇿🇦", len: [9] },
        { name: "South Korea", code: "KR", dial: "+82", flag: "🇰🇷", len: [9, 10] },
        { name: "Spain", code: "ES", dial: "+34", flag: "🇪🇸", len: [9] },
        { name: "Sri Lanka", code: "LK", dial: "+94", flag: "🇱🇰", len: [9] },
        { name: "Sweden", code: "SE", dial: "+46", flag: "🇸🇪", len: [7, 9] },
        { name: "Switzerland", code: "CH", dial: "+41", flag: "🇨🇭", len: [9] },
        { name: "Taiwan", code: "TW", dial: "+886", flag: "🇹🇼", len: [9] },
        { name: "Tajikistan", code: "TJ", dial: "+992", flag: "🇹🇯", len: [9] },
        { name: "Tanzania", code: "TZ", dial: "+255", flag: "🇹🇿", len: [9] },
        { name: "Thailand", code: "TH", dial: "+66", flag: "🇹🇭", len: [9] },
        { name: "Tunisia", code: "TN", dial: "+216", flag: "🇹🇳", len: [8] },
        { name: "Turkey", code: "TR", dial: "+90", flag: "🇹🇷", len: [10] },
        { name: "Turkmenistan", code: "TM", dial: "+993", flag: "🇹🇲", len: [8] },
        { name: "Uganda", code: "UG", dial: "+256", flag: "🇺🇬", len: [9] },
        { name: "Ukraine", code: "UA", dial: "+380", flag: "🇺🇦", len: [9] },
        { name: "United Arab Emirates", code: "AE", dial: "+971", flag: "🇦🇪", len: [9] },
        { name: "United Kingdom", code: "GB", dial: "+44", flag: "🇬🇧", len: [10] },
        { name: "United States", code: "US", dial: "+1", flag: "🇺🇸", len: [10] },
        { name: "Uruguay", code: "UY", dial: "+598", flag: "🇺🇾", len: [8] },
        { name: "Uzbekistan", code: "UZ", dial: "+998", flag: "🇺🇿", len: [9] },
        { name: "Vatican City", code: "VA", dial: "+39", flag: "🇻🇦", len: [10] },
        { name: "Venezuela", code: "VE", dial: "+58", flag: "🇻🇪", len: [10] },
        { name: "Vietnam", code: "VN", dial: "+84", flag: "🇻🇳", len: [9] },
        { name: "Yemen", code: "YE", dial: "+967", flag: "🇾🇪", len: [9] },
        { name: "Zambia", code: "ZM", dial: "+260", flag: "🇿🇲", len: [9] },
        { name: "Zimbabwe", code: "ZW", dial: "+263", flag: "🇿🇼", len: [9] }
    ];

    if (!form || !container) return;

    // Initialization
    async function init() {
        if (!window.formContext) {
            // Wait for form-loader.js if it's still fetching
            setTimeout(init, 100);
            return;
        }

        // Generate device fingerprint in background
        window.deviceFingerprint = await generateDeviceFingerprint();

        // Status check
        if (window.formContext.status === "closed") {
            enforceClosedUI("Form is Closed", "This form is no longer accepting responses.");
            return;
        }

        // Limits check
        await checkLimitsLocally();

        // Render
        window.renderForm();
    }

    async function checkLimitsLocally() {
        // Date Limit Check
        const closingDate = window.formContext?.design?.closingDate;
        if (closingDate) {
            const closingTime = new Date(closingDate).getTime();
            if (Date.now() > closingTime) {
                enforceClosedUI("Form Closed", "This form is no longer accepting responses.");
                return; // Stop further limit checks if closed by date
            }
        }

        const limit = parseInt(window.formContext?.design?.responseLimit);
        if (!limit || limit <= 0) return;

        try {
            const slug = formSlug;
            const res = await axios.get(API_BASE + `/api/form-stats?id=${slug}`, {
                validateStatus: () => true
            });
            if (res.status >= 200 && res.status < 300) {
                const { count } = res.data;
                if (count >= limit) {
                    enforceClosedUI("Form Limit Reached", "Thank you for your interest. This form is full.");
                }
            }
        } catch (e) { console.warn("Limit pre-check failed:", e); }
    }

    function enforceClosedUI(title, message) {
        form.style.display = "none";
        if (formClosedMessage) {
            formClosedMessage.classList.add("show");
            const h2 = formClosedMessage.querySelector('h2');
            const p = formClosedMessage.querySelector('p');
            if (h2) h2.textContent = title;
            if (p) p.textContent = message;
        }
        const closeBtn = document.getElementById("closeFormBtn");
        if (closeBtn) closeBtn.style.display = "none";
    }

    async function generateDeviceFingerprint() {
        try {
            const canvas = document.createElement('canvas');
            const ctx = canvas.getContext('2d');
            ctx.textBaseline = "top";
            ctx.font = "14px 'Arial'";
            ctx.textBaseline = "alphabetic";
            ctx.fillStyle = "#f60";
            ctx.fillRect(125,1,62,20);
            ctx.fillStyle = "#069";
            ctx.fillText("KumoFumi,123", 2, 15);
            ctx.fillStyle = "rgba(102, 204, 0, 0.7)";
            ctx.fillText("KumoFumi,123", 4, 17);
            
            const dataStr = canvas.toDataURL() + navigator.userAgent + screen.colorDepth + screen.width + screen.height + new Date().getTimezoneOffset();
            
            // Basic hash
            let hash = 0;
            for (let i = 0; i < dataStr.length; i++) {
                const char = dataStr.charCodeAt(i);
                hash = ((hash << 5) - hash) + char;
                hash = hash & hash;
            }
            return Math.abs(hash).toString(16);
        } catch(e) {
            return "unknown-device-" + Math.random().toString(36).substring(7);
        }
    }

    // Rendering
    window.renderForm = function renderForm() {
        if (formSlug) {
            const hasResponded = localStorage.getItem(`form_submitted_${formSlug}`);
            if (hasResponded && window.formContext?.design?.allowMultipleResponses === false) {
                enforceClosedUI("Already Submitted", "You have already submitted this form.");
                return;
            }
        }

        container.innerHTML = "";
        const config = window.formContext?.config || [];

        if (config.length === 0) {
            container.innerHTML = '<p style="text-align:center; padding:20px; color:var(--theme-text-secondary);">This form has no fields.</p>';
            return;
        }

        let currentSectionDiv = document.createElement("div");
        currentSectionDiv.className = "form-section-page";
        container.appendChild(currentSectionDiv);

        let sectionIndex = 1;
        let questionNumber = 0;

        config.forEach(field => {
            if (field.type === 'success_link') return;

            if (field.type === 'section_break') {
                sectionIndex++;
                currentSectionDiv = document.createElement("div");
                currentSectionDiv.className = "form-section-page";
                currentSectionDiv.style.display = "none";
                
                const header = document.createElement("div");
                header.className = "section-header-card";
                let headerHtml = `<div class="section-indicator"><i class="fa-solid fa-layer-group"></i> Section ${sectionIndex}</div>`;
                if (field.label) {
                    headerHtml += `<h2 class="section-title">${field.label}</h2>`;
                }
                if (field.description) {
                    headerHtml += `<div class="section-description">${parseFormattedText(field.description)}</div>`;
                }
                header.innerHTML = headerHtml;
                currentSectionDiv.appendChild(header);

                container.appendChild(currentSectionDiv);
                return;
            }

            const isQuestion = !['image', 'description', 'success_link'].includes(field.type);
            if (isQuestion) questionNumber++;

            const wrapper = document.createElement("div");
            wrapper.className = isQuestion ? "form-group question-card" : "form-group";
            wrapper.id = `q_card_${field.id}`;
            const isReq = field.required ? ' <span class="required-asterisk">*</span>' : "";

            if (field.type === 'image') {
                const img = document.createElement("img");
                img.src = field.mediaUrl || "";
                img.alt = field.label;
                img.className = "display-image-field";
                img.style.maxWidth = "100%";
                img.style.borderRadius = "8px";
                img.style.marginBottom = "15px";
                img.style.display = "block";
                wrapper.appendChild(img);
                currentSectionDiv.appendChild(wrapper);
                return;
            }

            let html = "";
            // Render question header with indexed badge
            if (field.type !== 'description' && field.type !== 'success_link' && field.type !== 'image') {
                html += `
                <div class="question-header">
                    <span class="question-badge">${questionNumber}</span>
                    <div class="question-title-wrap">
                        <label class="form-label" for="${field.id}">${field.label}${isReq}</label>
                        ${field.description ? `<div class="field-description">${parseFormattedText(field.description)}</div>` : ''}
                    </div>
                </div>`;
            }

            switch (field.type) {
                case "email":
                    html += `<input type="email" id="${field.id}" name="${field.id}" class="form-input" placeholder="${field.placeholder || ''}" ${field.required ? 'required' : ''} pattern="[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\\.[a-zA-Z]{2,}$" title="Please enter a valid email address (e.g., user@example.com)">`;
                    break;
                case "text":
                    html += `<input type="text" id="${field.id}" name="${field.id}" class="form-input" placeholder="${field.placeholder || ''}" ${field.required ? 'required' : ''}>`;
                    break;
                case "tel":
                    html += `
                        <div class="phone-input-wrapper">
                            <div class="country-picker-container" id="${field.id}_picker">
                                <button type="button" class="country-picker-btn" id="${field.id}_picker_btn">
                                    <span class="current-flag">🇮🇳</span>
                                    <span class="current-code">+91</span>
                                </button>
                                <div class="country-picker-dropdown" id="${field.id}_picker_dropdown">
                                    <div class="country-search-wrapper">
                                        <input type="text" class="country-search-input" placeholder="Search country..." id="${field.id}_search">
                                    </div>
                                    <div class="country-list" id="${field.id}_country_list">
                                        <!-- Countries populated by JS -->
                                    </div>
                                </div>
                                <input type="hidden" id="${field.id}_prefix" value="+91">
                            </div>
                            <input type="tel" id="${field.id}" name="${field.id}" class="form-input" 
                                placeholder="${field.placeholder || '1234567890'}" 
                                ${field.required ? 'required' : ''} 
                                inputmode="numeric"
                                title="Please enter a valid phone number for the selected country">
                        </div>`;
                    break;
                case "textarea":
                    html += `<textarea id="${field.id}" name="${field.id}" class="form-input" rows="3" placeholder="${field.placeholder || ''}" ${field.required ? 'required' : ''}></textarea>`;
                    break;
                case "radio":
                    html += `<div class="choice-group radio-group">
                        ${(field.options || []).map(opt => {
                        const label = typeof opt === 'object' ? (opt.label || '') : opt;
                        const value = typeof opt === 'object' ? (opt.value || label) : opt;
                        const goto = typeof opt === 'object' ? (opt.goto || 'continue') : 'continue';
                        return `
                                <label class="choice-card radio-card">
                                    <input type="radio" name="${field.id}" value="${value}" data-goto="${goto}" ${field.required ? 'required' : ''}>
                                    <span class="choice-custom-control radio-control"><span class="radio-dot"></span></span>
                                    <span class="choice-label">${parseFormattedText(label)}</span>
                                </label>
                            `;
                    }).join('')}
                    </div>`;
                    break;
                case "select":
                    html += `<div class="select-wrapper">
                        <select id="${field.id}" name="${field.id}" class="form-input form-select" ${field.required ? 'required' : ''}>
                            <option value="" data-goto="continue">Select an option...</option>
                            ${(field.options || []).map(opt => {
                            const label = typeof opt === 'object' ? (opt.label || '') : opt;
                            const value = typeof opt === 'object' ? (opt.value || label) : opt;
                            const goto = typeof opt === 'object' ? (opt.goto || 'continue') : 'continue';
                            const cleanLabel = typeof label === 'string' ? label.replace(/<[^>]*>/g, '') : label;
                            return `<option value="${value}" data-goto="${goto}">${cleanLabel}</option>`;
                        }).join('')}
                        </select>
                    </div>`;
                    break;
                case "date":
                    html += `<input type="date" id="${field.id}" name="${field.id}" class="form-input" ${field.required ? 'required' : ''}>`;
                    break;
                case "checkbox_group":
                    html += `<div class="choice-group checkbox-group">
                        ${(field.options || []).map(opt => {
                        const label = typeof opt === 'object' ? opt.label : opt;
                        const value = typeof opt === 'object' ? opt.value : opt;
                        const goto = typeof opt === 'object' ? (opt.goto || 'continue') : 'continue';
                        return `
                                <label class="choice-card checkbox-card">
                                    <input type="checkbox" name="${field.id}" value="${value}" data-goto="${goto}">
                                    <span class="choice-custom-control checkbox-control"><i class="fa-solid fa-check"></i></span>
                                    <span class="choice-label">${parseFormattedText(label)}</span>
                                </label>
                            `;
                    }).join('')}
                    </div>`;
                    break;
                case "checkbox":
                    html += `<div class="choice-group checkbox-group">
                        <label class="choice-card checkbox-card">
                            <input type="checkbox" id="${field.id}" name="${field.id}" ${field.required ? 'required' : ''}>
                            <span class="choice-custom-control checkbox-control"><i class="fa-solid fa-check"></i></span>
                            <span class="choice-label">${field.placeholder ? parseFormattedText(field.placeholder) : (parseFormattedText(field.label) || "Confirm / I agree")}</span>
                        </label>
                    </div>`;
                    break;
                case "description":
                    const descContent = field.description || field.label || "";
                    if (field.label && field.description && field.label !== field.description) {
                        html += `<div class="form-note-block">
                            <div class="form-note-title" style="font-weight:600; font-size:1.05rem; margin-bottom:4px; color:var(--theme-text-main);">${parseFormattedText(field.label)}</div>
                            <div class="form-note-desc" style="font-size:0.92rem; color:var(--theme-text-secondary); line-height:1.5;">${parseFormattedText(field.description)}</div>
                        </div>`;
                    } else {
                        html += `<div class="form-note-block" style="font-size:0.95rem; color:var(--theme-text-secondary); line-height:1.5;">${parseFormattedText(descContent)}</div>`;
                    }
                    break;
                case "file":
                    html += `<div class="file-input-card">
                                <input type="file" id="${field.id}" name="${field.id}" class="form-input file-input" ${field.required ? 'required' : ''}>
                                <p class="hint" style="font-size: 0.8rem; color: var(--theme-text-secondary); margin-top: 6px;"><i class="fa-solid fa-circle-info"></i> Max size 10MB. Images, PDF, Docs supported.</p>
                             </div>`;
                    break;
                case "scale":
                    const min = field.scaleMin !== undefined ? Number(field.scaleMin) : 0;
                    const max = field.scaleLimit !== undefined ? Number(field.scaleLimit) : 10;
                    const scaleBranchingStr = field.scaleBranching ? JSON.stringify(field.scaleBranching).replace(/'/g, "&#39;") : "{}";
                    const count = Math.max(1, max - min + 1);
                    const pills = Array.from({length: count}, (_, i) => min + i);
                    html += `
                    <div class="scale-widget" id="scale_wrap_${field.id}">
                        <input type="hidden" id="${field.id}" name="${field.id}" value="${min}" data-scale-branching='${scaleBranchingStr}'>
                        <div class="scale-pills-row">
                            ${pills.map(num => `
                                <button type="button" class="scale-pill ${num === min ? 'active' : ''}" data-val="${num}">${num}</button>
                            `).join('')}
                        </div>
                        <div class="scale-labels">
                            <span>${min} (Lowest)</span>
                            <span>${max} (Highest)</span>
                        </div>
                    </div>`;
                    break;
            }

            html += `<span class="error-message" id="${field.id}Error" style="display:none; color: var(--theme-error); font-size: 0.85rem; margin-top: 6px;"><i class="fa-solid fa-circle-exclamation"></i> This field is required</span>`;
            wrapper.innerHTML = html;
            currentSectionDiv.appendChild(wrapper);

            // Setup scale pill interaction
            if (field.type === 'scale') {
                const wrap = document.getElementById(`scale_wrap_${field.id}`);
                if (wrap) {
                    const input = wrap.querySelector('input');
                    const pills = wrap.querySelectorAll('.scale-pill');
                    pills.forEach(pill => {
                        pill.addEventListener('click', (e) => {
                            e.preventDefault();
                            pills.forEach(p => p.classList.remove('active'));
                            pill.classList.add('active');
                            if (input) {
                                input.value = pill.getAttribute('data-val');
                                input.dispatchEvent(new Event('input', { bubbles: true }));
                                input.dispatchEvent(new Event('change', { bubbles: true }));
                            }
                        });
                    });
                }
            }

            // Setup dynamic phone validation & searchable picker
            if (field.type === 'tel') {
                const pickerBtn = document.getElementById(`${field.id}_picker_btn`);
                const dropdown = document.getElementById(`${field.id}_picker_dropdown`);
                const searchInput = document.getElementById(`${field.id}_search`);
                const countryList = document.getElementById(`${field.id}_country_list`);
                const prefixInput = document.getElementById(`${field.id}_prefix`);
                const phoneInput = document.getElementById(field.id);

                if (pickerBtn && dropdown && countryList && prefixInput && phoneInput) {
                    // Populate list
                    const renderList = (filter = "") => {
                        const filtered = countryData.filter(c =>
                            c.name.toLowerCase().includes(filter.toLowerCase()) ||
                            c.dial.includes(filter)
                        );

                        countryList.innerHTML = filtered.map(c => `
                            <div class="country-item" data-dial="${c.dial}" data-flag="${c.flag}" data-min="${Math.min(...c.len)}" data-max="${Math.max(...c.len)}">
                                <span class="flag">${c.flag}</span>
                                <span class="name">${c.name}</span>
                                <span class="dial-code">${c.dial}</span>
                            </div>
                        `).join('');

                        // Click handlers for items
                        countryList.querySelectorAll('.country-item').forEach(item => {
                            item.onclick = () => {
                                const dial = item.dataset.dial;
                                const flag = item.dataset.flag;
                                const min = item.dataset.min;
                                const max = item.dataset.max;

                                prefixInput.value = dial;
                                pickerBtn.querySelector('.current-flag').textContent = flag;
                                pickerBtn.querySelector('.current-code').textContent = dial;

                                phoneInput.minLength = min;
                                phoneInput.maxLength = max;
                                phoneInput.pattern = `\\d{${min === max ? min : min + ',' + max}}`;

                                dropdown.classList.remove('show');
                            };
                        });
                    };

                    // Initial render
                    renderList();

                    // Toggle dropdown
                    pickerBtn.onclick = (e) => {
                        e.stopPropagation();
                        // Close other open pickers first
                        document.querySelectorAll('.country-picker-dropdown').forEach(d => {
                            if (d !== dropdown) d.classList.remove('show');
                        });
                        dropdown.classList.toggle('show');
                        if (dropdown.classList.contains('show')) searchInput.focus();
                    };

                    // Search logic
                    searchInput.oninput = (e) => renderList(e.target.value);
                    searchInput.onclick = (e) => e.stopPropagation();

                    // Close on click outside
                    document.addEventListener('click', (e) => {
                        if (!dropdown.contains(e.target) && e.target !== pickerBtn) {
                            dropdown.classList.remove('show');
                        }
                    });

                    // Set default attributes for India
                    phoneInput.minLength = 10;
                    phoneInput.maxLength = 10;
                    phoneInput.pattern = "\\d{10}";
                }
            }
        });

        // Initialize section navigation
        initSectionNavigation();
    };

    window.currentSectionIndex = 0;
    window.sectionHistory = [];

    function initSectionNavigation() {
        const sections = document.querySelectorAll('.form-section-page');
        const backBtn = document.getElementById('backBtn');
        const nextBtn = document.getElementById('nextBtn');
        const submitBtn = document.getElementById('submitBtn');
        const progressContainer = document.getElementById('formProgressContainer');
        const currentPageIndicator = document.getElementById('currentPageIndicator');
        const totalPagesIndicator = document.getElementById('totalPagesIndicator');

        const config = window.formContext?.config || [];
        const design = window.formContext?.design || {};
        
        // Build map of sections: index => { defaultGoto: "...", id: "..." }
        const sectionMeta = [];
        sectionMeta.push({ id: 'section1', defaultGoto: design.section1Goto || 'continue' });
        
        config.forEach(f => {
            if (f.type === 'section_break') {
                sectionMeta.push({ id: f.id, defaultGoto: f.goto || 'continue' });
            }
        });

        if (sections.length > 1) {
            progressContainer.style.display = 'block';
            totalPagesIndicator.textContent = sections.length;
        } else {
            progressContainer.style.display = 'none';
        }
        
        function navigateTo(targetGoto) {
            window.navigateToSection = navigateTo; // Expose for submit interceptor
            
            if (targetGoto === 'submit') {
                // hide all sections, show submit btn, hide next btn
                sections.forEach(sec => sec.style.display = 'none');
                if (nextBtn) nextBtn.style.display = 'none';
                if (submitBtn) submitBtn.style.display = 'block';
                if (progressContainer) progressContainer.style.display = 'none';
                if (backBtn) backBtn.style.display = 'block'; // allow going back from submit screen
                window.sectionHistory.push(window.currentSectionIndex);
                window.currentSectionIndex = -1; // -1 means submit screen
                window.scrollTo(0, 0);
                return;
            }
            
            // Handle exit with custom message
            if (targetGoto === 'exit' || targetGoto.startsWith('exit:')) {
                const exitMessage = targetGoto.startsWith('exit:') ? targetGoto.substring(5) : '';
                const displayMessage = exitMessage || 'You do not meet the criteria for this form.';
                sections.forEach(sec => sec.style.display = 'none');
                if (nextBtn) nextBtn.style.display = 'none';
                if (submitBtn) submitBtn.style.display = 'none';
                if (progressContainer) progressContainer.style.display = 'none';
                
                // Show exit message in a dedicated container
                let exitContainer = document.getElementById('formExitMessage');
                if (!exitContainer) {
                    exitContainer = document.createElement('div');
                    exitContainer.id = 'formExitMessage';
                    exitContainer.className = 'form-exit-message';
                    form.parentNode.insertBefore(exitContainer, form.nextSibling);
                }
                exitContainer.innerHTML = `
                    <div class="exit-icon-wrapper">
                        <i class="fa-solid fa-circle-xmark"></i>
                    </div>
                    <h2 class="exit-title">${displayMessage}</h2>
                `;
                exitContainer.style.display = 'block';
                
                // Hide the form and header
                form.style.display = 'none';
                const headerCard = document.getElementById("formHeaderCard");
                if (headerCard) headerCard.style.display = "none";
                
                window.scrollTo(0, 0);
                return;
            }
            
            let nextIndex = window.currentSectionIndex + 1;
            if (targetGoto !== 'continue') {
                const foundIndex = sectionMeta.findIndex(m => m.id === targetGoto);
                if (foundIndex !== -1) {
                    nextIndex = foundIndex;
                }
            }
            
            if (nextIndex < sections.length) {
                window.sectionHistory.push(window.currentSectionIndex);
                window.currentSectionIndex = nextIndex;
                showSection(window.currentSectionIndex);
                window.scrollTo(0, 0);
            } else {
                // If it goes past the end, just go to submit
                navigateTo('submit');
            }
        }

        function showSection(index) {
            if (index === -1) return; // handled by navigateTo submit
            
            sections.forEach((sec, i) => {
                sec.style.display = (i === index) ? 'block' : 'none';
            });
            
            if (progressContainer) progressContainer.style.display = sections.length > 1 ? 'block' : 'none';
            if (currentPageIndicator) currentPageIndicator.textContent = index + 1;

            // Animate progress fill bar
            const progressFill = document.getElementById('progressFill');
            if (progressFill && sections.length > 1) {
                const pct = ((index + 1) / sections.length) * 100;
                progressFill.style.width = pct + '%';
            }

            if (window.sectionHistory.length === 0) {
                if (backBtn) backBtn.style.display = 'none';
            } else {
                if (backBtn) backBtn.style.display = 'block';
            }

            const isLast = (index === sections.length - 1);
            const defaultGoto = sectionMeta[index]?.defaultGoto || 'continue';
            const defaultIsSubmit = defaultGoto === 'submit';
            const defaultIsExit = defaultGoto === 'exit' || defaultGoto.startsWith('exit:');
            
            if (defaultIsExit) {
                // Exit sections always show Next (clicking Next triggers the exit screen)
                if (nextBtn) nextBtn.style.display = 'block';
                if (submitBtn) submitBtn.style.display = 'none';
            } else if (isLast || defaultIsSubmit) {
                if (nextBtn) nextBtn.style.display = 'none';
                if (submitBtn) submitBtn.style.display = 'block';
            } else {
                if (nextBtn) nextBtn.style.display = 'block';
                if (submitBtn) submitBtn.style.display = 'none';
            }
        }

        if (nextBtn) {
            nextBtn.onclick = () => {
                const currentSection = sections[window.currentSectionIndex];
                const inputs = currentSection.querySelectorAll('input, select, textarea');
                let isValid = true;
                
                // Trigger HTML5 validation for fields in current section
                for (let input of inputs) {
                    if (!input.checkValidity()) {
                        input.reportValidity();
                        isValid = false;
                        break; // Stop at first error
                    }
                }

                if (isValid) {
                    let targetGoto = null;
                    
                    const branchingInputs = currentSection.querySelectorAll('input[type="radio"]:checked, select, input[type="checkbox"]:checked, input[type="range"]');
                    for (const input of branchingInputs) {
                        let gotoVal = null;
                        if (input.tagName === 'SELECT') {
                            const selectedOpt = input.options[input.selectedIndex];
                            if (selectedOpt && selectedOpt.value) {
                                gotoVal = selectedOpt.getAttribute('data-goto');
                            }
                        } else if (input.type === 'radio' || input.type === 'checkbox') {
                            gotoVal = input.getAttribute('data-goto');
                        } else if (input.type === 'range') {
                            const branchingStr = input.getAttribute('data-scale-branching');
                            if (branchingStr) {
                                try {
                                    const branchingObj = JSON.parse(branchingStr);
                                    gotoVal = branchingObj[input.value];
                                } catch(e) {}
                            }
                        }
                        
                        if (gotoVal && gotoVal.trim() !== '') {
                            targetGoto = gotoVal;
                            break; 
                        }
                    }

                    if (!targetGoto) {
                        targetGoto = sectionMeta[window.currentSectionIndex]?.defaultGoto || 'continue';
                    }
                    
                    navigateTo(targetGoto);
                }
            };
        }

        if (backBtn) {
            backBtn.onclick = () => {
                if (window.sectionHistory.length > 0) {
                    window.currentSectionIndex = window.sectionHistory.pop();
                    showSection(window.currentSectionIndex);
                    window.scrollTo(0, 0);
                }
            };
        }

        showSection(window.currentSectionIndex);
    }

    // Trigger initial render if context exists

    // Submission
    form.addEventListener("submit", async (e) => {
        e.preventDefault();

        // 0. Intercept if branching overrides the submit action (e.g. Exit Form)
        const sectionsList = document.querySelectorAll('.form-section-page');
        const currSec = sectionsList[window.currentSectionIndex];
        if (currSec) {
            let interceptGoto = null;
            const branchingInputs = currSec.querySelectorAll('input[type="radio"]:checked, select, input[type="checkbox"]:checked, input[type="range"]');
            for (const input of branchingInputs) {
                let gotoVal = null;
                if (input.tagName === 'SELECT') {
                    const selectedOpt = input.options[input.selectedIndex];
                    if (selectedOpt && selectedOpt.value) gotoVal = selectedOpt.getAttribute('data-goto');
                } else if (input.type === 'radio' || input.type === 'checkbox') {
                    gotoVal = input.getAttribute('data-goto');
                } else if (input.type === 'range') {
                    const branchingStr = input.getAttribute('data-scale-branching');
                    if (branchingStr) {
                        try {
                            const branchingObj = JSON.parse(branchingStr);
                            gotoVal = branchingObj[input.value];
                        } catch(err) {}
                    }
                }
                
                if (gotoVal && gotoVal !== 'continue' && gotoVal !== 'submit') {
                    interceptGoto = gotoVal;
                    break;
                }
            }

            if (interceptGoto && window.navigateToSection) {
                let isValidSection = true;
                const secInputs = currSec.querySelectorAll('input, select, textarea');
                for (let input of secInputs) {
                    if (!input.checkValidity()) {
                        input.reportValidity();
                        isValidSection = false;
                        break;
                    }
                }
                if (!isValidSection) return;
                window.navigateToSection(interceptGoto);
                return; // Stop form submission
            }
        }

        // 1. Identify which sections were actually visited
        const sections = document.querySelectorAll('.form-section-page');
        const visitedSections = window.sectionHistory ? [...window.sectionHistory] : [];
        if (window.currentSectionIndex !== undefined && window.currentSectionIndex !== -1) {
            visitedSections.push(window.currentSectionIndex);
        }

        // 2. Disable required validation for unvisited sections
        sections.forEach((sec, idx) => {
            if (!visitedSections.includes(idx)) {
                const inputs = sec.querySelectorAll('input, select, textarea');
                inputs.forEach(inp => {
                    if (inp.required) {
                        inp.dataset.wasRequired = 'true';
                        inp.required = false;
                    }
                });
            }
        });

        // 3. Use Native HTML5 Validation (Google Forms Style)
        let isValidHTML5 = form.checkValidity();
        if (!isValidHTML5) {
            form.reportValidity();
        }

        // 4. Restore required attributes for form state integrity
        sections.forEach((sec, idx) => {
            if (!visitedSections.includes(idx)) {
                const inputs = sec.querySelectorAll('input, select, textarea');
                inputs.forEach(inp => {
                    if (inp.dataset.wasRequired === 'true') {
                        inp.required = true;
                        delete inp.dataset.wasRequired;
                    }
                });
            }
        });

        if (!isValidHTML5) return;

        // Custom validation for non-native cases if any
        if (!validateForm()) return;

        submitBtn.disabled = true;
        const btnText = submitBtn.querySelector(".btn-text");
        if (btnText) btnText.textContent = "Uploading...";

        // Handle File Uploads via Backend Form Storage (Google Drive or permitted Cloudinary)
        const config = window.formContext?.config || [];
        const fileUrls = {};

        try {
            for (const field of config) {
                if (field.type === 'file') {
                    const input = document.getElementById(field.id);
                    if (input && input.files.length > 0) {
                        const file = input.files[0];
                        const uploadFormData = new FormData();
                        uploadFormData.append("file", file);
                        uploadFormData.append("field_id", field.id);

                        const uploadRes = await axios.post(API_BASE + `/api/forms/${formSlug}/upload`, uploadFormData, {
                            validateStatus: () => true
                        });

                        if (uploadRes.status < 200 || uploadRes.status >= 300) {
                            const errData = uploadRes.data || {};
                            if (uploadRes.status === 503) {
                                throw new Error(errData.message || "Form storage is currently unavailable. Please contact the form owner.");
                            }
                            throw new Error(errData.message || errData.error || "File upload failed.");
                        }
                        const uploadResult = uploadRes.data;
                        fileUrls[field.id] = uploadResult.url || uploadResult.secure_url || ("/api/assets/" + uploadResult.assetId);
                    }
                }
            }
        } catch (err) {
            alert(`Upload Error: ${err.message}`);
            submitBtn.disabled = false;
            if (btnText) btnText.textContent = "Submit";
            return;
        }

        if (btnText) btnText.textContent = "Submitting...";

        // Collect names of all inputs within visited sections to filter them
        const validFields = new Set();
        sections.forEach((sec, idx) => {
            if (visitedSections.includes(idx)) {
                sec.querySelectorAll('input, select, textarea').forEach(inp => {
                    if (inp.name) validFields.add(inp.name);
                });
            }
        });

        const formData = collectData(fileUrls, validFields);
        const browserId = getOrCreateBrowserIdentifier();
        formData._browser_identifier = browserId;

        // Idempotency key protection
        if (!window._formSubmissionIdempotencyKey) {
            window._formSubmissionIdempotencyKey = (window.crypto && crypto.randomUUID)
                ? crypto.randomUUID()
                : ('sub_' + Date.now() + '_' + Math.random().toString(36).substring(2, 10));
        }
        formData._idempotency_key = window._formSubmissionIdempotencyKey;

        const slug = formSlug;
        const requiresGoogle = window.formContext?.design?.allowMultipleResponses === false
            && window.formContext?.design?.multipleResponseProtection === 'google';
        const googleToken = requiresGoogle ? sessionStorage.getItem(`google_verify_token:${slug}`) : null;
        if (requiresGoogle && !googleToken) {
            alert("Please verify your Google account before submitting this form.");
            submitBtn.disabled = false;
            if (btnText) btnText.textContent = "Submit";
            return;
        }

        try {
            const reqHeaders = { 'Content-Type': 'application/json' };
            if (window.deviceFingerprint) {
                reqHeaders['X-Device-Fingerprint'] = window.deviceFingerprint;
            }
            reqHeaders['X-Browser-Identifier'] = browserId;
            reqHeaders['Idempotency-Key'] = window._formSubmissionIdempotencyKey;
            if (googleToken) {
                reqHeaders['X-Respondent-Google-Token'] = googleToken;
            }

            const res = await axios.post(API_BASE + `/api/forms/${slug}/submit`, formData, {
                headers: reqHeaders,
                validateStatus: () => true
            });

            const result = res.data;

            if (res.status === 401 && result?.error === 'GOOGLE_VERIFICATION_REQUIRED') {
                sessionStorage.removeItem(`google_verify_token:${slug}`);
                sessionStorage.removeItem(`google_verify_email:${slug}`);
                renderGoogleVerifyBanner();
                alert(result?.message || "Please verify your Google account before submitting.");
                submitBtn.disabled = false;
                if (btnText) btnText.textContent = "Submit";
                return;
            }

            if (res.status === 409) {
                const friendlyMessage = result?.message || "A response has already been submitted using this browser or network.";
                alert(friendlyMessage);
                submitBtn.disabled = false;
                if (btnText) btnText.textContent = "Submit";
                return;
            }

            if (res.status === 403) {
                alert(`Cannot Submit: ${result.error || "Form is closed"}`);
                enforceClosedUI("Status Changed", result.error || "This form is no longer accepting responses.");
                return;
            }

            if (res.status === 503) {
                alert(result.message || "Storage unavailable: The form owner's storage connection needs attention. Please try again later.");
                submitBtn.disabled = false;
                if (btnText) btnText.textContent = "Submit";
                return;
            }

            if (res.status < 200 || res.status >= 300) throw new Error(result.error || "Submission failed");

            // Reset idempotency key upon successful submission
            window._formSubmissionIdempotencyKey = null;

            const headerCard = document.getElementById("formHeaderCard");
            if (headerCard) headerCard.style.display = "none";
            form.style.display = "none";
            successMessage.classList.add("show");
            handleSuccessLink();

            // Record submission locally
            localStorage.setItem(`form_submitted_${slug}`, "true");

            // Set up "Submit another response" button
            const allowMultiple = window.formContext?.design?.allowMultipleResponses !== false;
            if (registerAnotherBtn) {
                registerAnotherBtn.style.display = allowMultiple ? "block" : "none";
                if (allowMultiple) {
                    registerAnotherBtn.onclick = () => window.location.reload();
                }
            }

        } catch (err) {
            alert(err.message);
            submitBtn.disabled = false;
            if (btnText) btnText.textContent = "Submit";
        }
    });

    function collectData(fileUrls = {}, validFields = null) {
        const data = {};
        const config = window.formContext?.config || [];

        config.forEach(field => {
            if (field.type === 'description' || field.type === 'success_link' || field.type === 'image' || field.type === 'section_break') return;
            
            // If validFields is provided and this field's ID is not in it, skip it.
            if (validFields && !validFields.has(field.id)) return;

            if (field.type === 'checkbox_group') {
                const checked = form.querySelectorAll(`input[name="${field.id}"]:checked`);
                data[field.id] = Array.from(checked).map(cb => cb.value);
            } else if (field.type === 'checkbox') {
                const checkbox = document.getElementById(field.id);
                data[field.id] = checkbox ? checkbox.checked : false;
            } else if (field.type === 'radio') {
                const selected = form.querySelector(`input[name="${field.id}"]:checked`);
                data[field.id] = selected ? selected.value : '';
            } else if (field.type === 'tel') {
                const input = document.getElementById(field.id);
                const prefix = document.getElementById(`${field.id}_prefix`);
                if (input && prefix) {
                    const val = input.value.trim();
                    data[field.id] = val ? `${prefix.value} ${val}` : '';
                } else {
                    data[field.id] = input ? input.value.trim() : '';
                }
            } else if (field.type === 'file') {
                const input = document.getElementById(field.id);
                data[field.id] = fileUrls[field.id] || (input?.files?.length > 0 ? 'file-staged' : '');
            } else {
                const input = document.getElementById(field.id);
                data[field.id] = input ? input.value.trim() : '';
            }
        });
        return data;
    }

    function validateForm() {
        let ok = true;
        const config = window.formContext?.config || [];
        const currentData = collectData();

        config.forEach(field => {
            if (field.type === 'description' || field.type === 'success_link' || field.type === 'image') return;

            const val = currentData[field.id];
            const err = document.getElementById(field.id + "Error");
            let fieldOk = true;

            // Check required (Native handles most but we keep this for visual consistency)
            if (field.required && (!val || (Array.isArray(val) && val.length === 0) || val === false)) {
                fieldOk = false;
            }

            // Email format check
            if (fieldOk && field.type === 'email' && val) {
                const emailRegex = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
                if (!emailRegex.test(val)) {
                    fieldOk = false;
                    if (err) err.textContent = "Please enter a valid email address (e.g., name@domain.com)";
                }
            }

            if (!fieldOk) {
                if (err) {
                    err.style.display = "block";
                }
                ok = false;
            } else if (err) {
                err.style.display = "none";
            }
        });
        return ok;
    }

    function handleSuccessLink() {
        const config = window.formContext?.config || [];
        const link = config.find(f => f.type === 'success_link');
        const waBtn = document.getElementById("whatsappLink");
        if (link && waBtn) {
            waBtn.href = link.linkUrl;
            
            let icon = '<i class="fa-brands fa-whatsapp"></i>';
            let bg = '#25D366';
            let text = link.label || 'Join WhatsApp Group';
            
            if (link.linkApp === 'telegram') { icon = '<i class="fa-brands fa-telegram"></i>'; bg = '#0088cc'; text = link.label || 'Join Telegram Group'; }
            else if (link.linkApp === 'instagram') { icon = '<i class="fa-brands fa-instagram"></i>'; bg = '#E1306C'; text = link.label || 'Follow on Instagram'; }
            else if (link.linkApp === 'youtube') { icon = '<i class="fa-brands fa-youtube"></i>'; bg = '#FF0000'; text = link.label || 'Subscribe on YouTube'; }
            else if (link.linkApp === 'custom') { icon = '<i class="fa-solid fa-link"></i>'; bg = 'var(--primary)'; text = link.label || 'Action Link'; }

            waBtn.style.background = bg;
            waBtn.innerHTML = `${icon} ${text}`;
            waBtn.parentNode.style.display = "block";
            
            const groupText = waBtn.parentNode.querySelector('p');
            if (groupText && link.linkApp) {
                groupText.textContent = link.linkApp === 'custom' ? 'Next step:' : 'Please connect with us for updates:';
            }
        }
    }
    function renderGoogleVerifyBanner() {
        const requiresGoogle = window.formContext?.design?.allowMultipleResponses === false
            && window.formContext?.design?.multipleResponseProtection === 'google';
        let banner = document.getElementById("googleVerifyBanner");
        if (!requiresGoogle) {
            if (banner) banner.remove();
            return;
        }

        const slug = formSlug || window.formContext?.slug || "";
        const email = sessionStorage.getItem(`google_verify_email:${slug}`);
        const token = sessionStorage.getItem(`google_verify_token:${slug}`);

        if (!banner && submitBtn) {
            const actionsRow = submitBtn.closest(".form-actions") || submitBtn.parentNode;
            const insertParent = actionsRow.parentNode || actionsRow;
            banner = document.createElement("div");
            banner.id = "googleVerifyBanner";
            banner.style.cssText = "width:100%; box-sizing:border-box; margin:16px 0 12px; padding:16px 20px; background:var(--theme-bg-card, #111114); border:1px solid var(--theme-border, #27272a); border-radius:10px; display:flex; align-items:center; justify-content:space-between; gap:14px; flex-wrap:wrap; font-size:0.9rem; color:var(--theme-text-secondary, #a1a1aa);";
            if (insertParent !== actionsRow) {
                insertParent.insertBefore(banner, actionsRow);
            } else {
                actionsRow.insertBefore(banner, submitBtn);
            }
        }
        if (!banner) return;

        if (token && email) {
            const safeEmail = String(email).replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
            banner.innerHTML = `
                <span style="color:#10b981; font-weight:500;">Verified as <strong>${safeEmail}</strong></span>
                <button type="button" id="googleVerifyChangeBtn" style="background:none; border:1px solid var(--border, #d1d5db); padding:6px 10px; border-radius:6px; cursor:pointer; font-size:0.8rem; color:inherit;">Change</button>
            `;
            const changeBtn = banner.querySelector("#googleVerifyChangeBtn");
            if (changeBtn) {
                changeBtn.onclick = () => {
                    sessionStorage.removeItem(`google_verify_token:${slug}`);
                    sessionStorage.removeItem(`google_verify_email:${slug}`);
                    renderGoogleVerifyBanner();
                };
            }
        } else {
            banner.innerHTML = `
                <span>Verify your Google account to submit (1 response per account).</span>
                <button type="button" id="googleVerifyStartBtn" style="background:#fff; color:#111; border:1px solid #d1d5db; padding:7px 14px; border-radius:6px; cursor:pointer; font-weight:600; font-size:0.85rem; display:inline-flex; align-items:center; gap:6px;">
                    <i class="fa-brands fa-google"></i> Verify with Google
                </button>
            `;
            const startBtn = banner.querySelector("#googleVerifyStartBtn");
            if (startBtn) {
                startBtn.onclick = async () => {
                    try {
                        startBtn.disabled = true;
                        const res = await axios.get(`${API_BASE}/api/forms/${encodeURIComponent(slug)}/google-auth`, {
                            validateStatus: () => true
                        });
                        const authUrl = res.data?.authUrl || res.data?.url;
                        if (res.status >= 200 && res.status < 300 && authUrl) {
                            const w = 520, h = 640;
                            const left = window.screen.width / 2 - w / 2;
                            const top = window.screen.height / 2 - h / 2;
                            window.open(authUrl, "RespondentGoogleVerify", `width=${w},height=${h},top=${top},left=${left}`);
                        } else {
                            alert(res.data?.error || "Could not start Google verification.");
                        }
                    } catch (err) {
                        alert("Error starting Google verification: " + err.message);
                    } finally {
                        startBtn.disabled = false;
                    }
                };
            }
        }
    }

    window.addEventListener("message", (e) => {
        if (e.data?.type === "RESPONDENT_GOOGLE_VERIFIED" && e.data?.token && e.data?.email) {
            const slug = e.data.slug || formSlug || window.formContext?.slug || "";
            sessionStorage.setItem(`google_verify_token:${slug}`, e.data.token);
            sessionStorage.setItem(`google_verify_email:${slug}`, e.data.email);
            renderGoogleVerifyBanner();
        }
    });

    init();
    // Wait for window.formContext to finish loading from API before rendering the Google verify banner
    let gBannerTries = 0;
    const gBannerTimer = setInterval(() => {
        gBannerTries++;
        if (window.formContext?.design) {
            renderGoogleVerifyBanner();
            clearInterval(gBannerTimer);
        } else if (gBannerTries >= 25) {
            clearInterval(gBannerTimer);
        }
    }, 120);
});

