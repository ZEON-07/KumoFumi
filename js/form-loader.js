/* js/form-loader.js - Loads form context BEFORE form-logic.js */
import { API_BASE } from "./api.js";

function parseFormattedText(text) {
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

// Make this async to handle fetching
(async function () {
    const urlParams = new URLSearchParams(window.location.search);
    const formSlug = urlParams.get('form');  // New slug-based parameter
    const formId = urlParams.get('id');      // Legacy ID parameter

    let savedForm = null;

    if (formSlug || formId) {
        // Fetch from backend API (single source of truth)
        const identifier = formSlug || formId;

        try {
            console.log("Fetching form config from backend for:", identifier);
            const res = await axios.get(`${API_BASE}/api/forms/${identifier}`, {
                validateStatus: () => true
            });
            if (res.status >= 200 && res.status < 300) {
                savedForm = res.data;
            } else {
                console.error("Form not found in backend:", res.status);
            }
        } catch (e) {
            console.error("Failed to fetch form config:", e);
        }

        if (savedForm) {
            window.formContext = {
                id: savedForm.id,
                slug: savedForm.slug,
                config: savedForm.config,
                formName: savedForm.name,
                status: savedForm.status || "open",
                design: savedForm.design
            };
            console.log("Loaded form context:", window.formContext);

            // Trigger DOM update manually since we might be async
            if (document.readyState === "loading") {
                document.addEventListener("DOMContentLoaded", updateDesign);
            } else {
                updateDesign();
            }

            // Also trigger form logic if it's already loaded
            if (typeof renderForm === 'function') renderForm();
            return;
        } else {
            // Form not found - show error
            console.error("Form not found");
            window.formContext = null;

            if (document.readyState === "loading") {
                document.addEventListener("DOMContentLoaded", showFormNotFound);
            } else {
                showFormNotFound();
            }
            return;
        }
    }

    // No form ID/slug provided - show error
    console.warn("No form identifier provided");
    window.formContext = null;

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", showFormNotFound);
    } else {
        showFormNotFound();
    }

})();

function showFormNotFound() {
    const formEl = document.getElementById("registrationForm");
    const closedMsg = document.getElementById("formClosedMessage");

    if (formEl) formEl.style.display = "none";
    if (closedMsg) {
        closedMsg.classList.add("show");
        const h2 = closedMsg.querySelector('h2');
        const p = closedMsg.querySelector('p');
        if (h2) h2.textContent = "Form Not Found";
        if (p) p.textContent = "This form does not exist or has been removed.";
    }
}


function updateDesign() {
    if (!window.formContext || !window.formContext.design) return;
    const design = window.formContext.design;

    // 1. Set Webpage Title (Tab Title) - HIGHEST PRIORITY
    if (design.webTitle && design.webTitle.trim() !== "") {
        document.title = design.webTitle;
    } else if (design.formTitle && design.formTitle.trim() !== "") {
        document.title = design.formTitle;
    } else {
        document.title = "Zeon Forms";
    }

    // 2. Set Form Header Title (The actual text on the page)
    const titleEl = document.getElementById("dynamicFormTitle");
    if (titleEl && design.formTitle) {
        titleEl.textContent = design.formTitle;
    }

    // 3. Set Form Description (subtitle)
    const descEl = document.getElementById("dynamicFormDescription");
    const formDesc = design.formDescription || window.formContext?.description || window.formContext?.design?.formDescription || "";
    if (descEl && formDesc && formDesc.trim()) {
        descEl.innerHTML = parseFormattedText(formDesc);
        descEl.style.display = "block";
    } else if (descEl) {
        descEl.innerHTML = "";
        descEl.style.display = "none";
    }

    // 4. Apply Banner
    const headerCard = document.getElementById("formHeaderCard");
    const bannerEl = headerCard?.querySelector(".header-banner");
    if (design.banner && design.banner.trim() !== "") {
        document.documentElement.style.setProperty("--header-image-url", `url('${design.banner}')`);
        if (bannerEl) bannerEl.style.backgroundImage = `url("${design.banner}")`;
        if (headerCard) headerCard.classList.add("has-banner");
    } else {
        document.documentElement.style.setProperty("--header-image-url", "none");
        if (bannerEl) bannerEl.style.backgroundImage = "none";
        if (headerCard) headerCard.classList.remove("has-banner");
    }

    // 5. Logo visibility and src
    const logoEl = document.getElementById("dynamicLogo");
    const textWrapper = document.getElementById("headerTextWrapper");
    const hasLogo = !!(design.logoLight || design.logoDark);

    if (logoEl && hasLogo) {
        const currentTheme = document.documentElement.getAttribute('data-theme');
        const isDark = currentTheme === 'dark';
        const lightSrc = design.logoLight || design.logoDark;
        const darkSrc = design.logoDark || design.logoLight;
        logoEl.src = isDark ? darkSrc : lightSrc;
        logoEl.style.display = "block";
    } else if (logoEl) {
        logoEl.style.display = "none";
    }

    if (textWrapper) {
        textWrapper.style.marginLeft = hasLogo ? "80px" : "0";
    }

    // 6. Theme Color & Dynamic RGB computation
    if (design.themeColor) {
        document.documentElement.style.setProperty('--theme-primary', design.themeColor);
        document.documentElement.style.setProperty('--theme-primary-hover', design.themeColor);

        const rgb = hexToRgb(design.themeColor);
        if (rgb) {
            document.documentElement.style.setProperty('--theme-primary-rgb', `${rgb.r}, ${rgb.g}, ${rgb.b}`);
            document.documentElement.style.setProperty('--theme-primary-light', `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.1)`);
            document.documentElement.style.setProperty('--theme-primary-glow', `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.25)`);
        }

        // Apply custom cursor if colors match (using timeout to ensure body exists)
        setTimeout(() => {
            const svg = `<svg width='32' height='32' viewBox='0 0 32 32' fill='none' xmlns='http://www.w3.org/2000/svg'><path d='M2 2 L14 28 L18 18 L28 14 L2 2 Z' fill='${design.themeColor}' stroke='white' stroke-width='1.5' fill-opacity='0.6' /></svg>`;
            const url = `url("data:image/svg+xml,${encodeURIComponent(svg)}") 2 2, auto`;
            document.body.style.cursor = url;
        }, 0);
    }
}

function hexToRgb(hex) {
    if (!hex) return null;
    const rgbMatch = hex.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/i);
    if (rgbMatch) {
        return { r: parseInt(rgbMatch[1]), g: parseInt(rgbMatch[2]), b: parseInt(rgbMatch[3]) };
    }
    let c = hex.replace('#', '').trim();
    if (c.length === 3) {
        c = c[0] + c[0] + c[1] + c[1] + c[2] + c[2];
    }
    if (c.length !== 6) return null;
    const num = parseInt(c, 16);
    if (isNaN(num)) return null;
    return {
        r: (num >> 16) & 255,
        g: (num >> 8) & 255,
        b: num & 255
    };
}
