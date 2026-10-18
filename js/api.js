const LOCAL_API_URL = "http://127.0.0.1:8787";
const PRODUCTION_API_URL = "https://custom-forms-api.mr-adhi125.workers.dev";

if (!PRODUCTION_API_URL || typeof PRODUCTION_API_URL !== "string" || !PRODUCTION_API_URL.startsWith("https://")) {
    console.error("[Configuration Error] PRODUCTION_API_URL is invalid or missing in js/api.js");
}

const hostname = typeof window !== "undefined" && window.location ? window.location.hostname : "";
const protocol = typeof window !== "undefined" && window.location ? window.location.protocol : "";
const port = typeof window !== "undefined" && window.location ? window.location.port : "";
const origin = typeof window !== "undefined" && window.location ? window.location.origin : "";

// Any local environment uses the wrangler dev API
const isLocal = hostname === "localhost" || hostname === "127.0.0.1" || protocol === "file:";
// When wrangler itself serves the page (port 8787), use relative URLs to avoid CORS preflight
const isWranglerSelf = isLocal && port === "8787";

// When deployed to the worker that serves both static assets and API, use relative URLs
const isApiWorkerHost = origin === PRODUCTION_API_URL || hostname === "custom-forms-api.mr-adhi125.workers.dev";

export const API_BASE = isLocal
    ? (isWranglerSelf ? "" : LOCAL_API_URL)
    : (isApiWorkerHost ? "" : PRODUCTION_API_URL);

// Expose globally for any non-module scripts
if (typeof window !== "undefined") {
    window.API_BASE = API_BASE;
}
