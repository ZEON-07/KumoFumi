/**
 * Cloudinary Security & Integration Service
 * Strictly enforces access policy: Only Superadmin and explicitly assigned Admins
 * may generate signatures or upload to Cloudinary.
 */

/**
 * Check if the given user is authorized to use Cloudinary storage.
 * @param {object} user
 * @returns {boolean}
 */
export function isCloudinaryAllowed(user) {
    if (!user) return false;
    if (user.role === 'superadmin') return true;
    if (user.role === 'admin' && user.storage_provider === 'cloudinary') return true;
    return false;
}

/**
 * Enforce Cloudinary access policy. Throws 403 error if not permitted.
 * @param {object} user
 */
export function verifyCloudinaryAccess(user) {
    if (!isCloudinaryAllowed(user)) {
        const err = new Error('Cloudinary storage is not available for this account.');
        err.status = 403;
        err.code = 'STORAGE_PROVIDER_NOT_ALLOWED';
        throw err;
    }
}

/**
 * Generate a Cloudinary upload signature.
 * Cloudinary signs sorted parameter string: "key1=val1&key2=val2<api_secret>" using SHA-1.
 * @param {object} params
 * @param {string} apiSecret
 * @returns {Promise<string>} hex signature
 */
export async function generateCloudinarySignature(params, apiSecret) {
    if (!apiSecret) {
        throw new Error('CLOUDINARY_API_SECRET is not configured on server.');
    }

    // Filter out file, resource_type, api_key, and undefined/null values
    const filteredKeys = Object.keys(params)
        .filter(k => k !== 'file' && k !== 'resource_type' && k !== 'api_key' && params[k] !== undefined && params[k] !== null && params[k] !== '')
        .sort();

    const paramString = filteredKeys.map(k => `${k}=${params[k]}`).join('&');
    const toSign = `${paramString}${apiSecret}`;

    const enc = new TextEncoder();
    const digest = await crypto.subtle.digest('SHA-1', enc.encode(toSign));
    return Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Upload a file directly to Cloudinary using server-side Worker secrets.
 * @param {Uint8Array|ArrayBuffer} fileBytes
 * @param {string} filename
 * @param {string} mimeType
 * @param {string} folder
 * @param {object} env
 * @returns {Promise<{ public_id: string, secure_url: string, bytes: number }>}
 */
export async function uploadToCloudinary(fileBytes, filename, mimeType, folder = 'zeon_forms', env) {
    const cloudName = env.CLOUDINARY_CLOUD_NAME;
    const apiKey = env.CLOUDINARY_API_KEY;
    const apiSecret = env.CLOUDINARY_API_SECRET;

    if (!cloudName || !apiKey || !apiSecret) {
        throw new Error('Cloudinary server configuration is incomplete (missing cloud name, key, or secret).');
    }

    const timestamp = Math.floor(Date.now() / 1000);
    const signParams = {
        folder,
        timestamp
    };

    const signature = await generateCloudinarySignature(signParams, apiSecret);

    const formData = new FormData();
    const blob = new Blob([fileBytes], { type: mimeType });
    formData.append('file', blob, filename);
    formData.append('api_key', apiKey);
    formData.append('timestamp', timestamp.toString());
    formData.append('folder', folder);
    formData.append('signature', signature);

    const uploadUrl = `https://api.cloudinary.com/v1_1/${cloudName}/auto/upload`;
    const res = await fetch(uploadUrl, {
        method: 'POST',
        body: formData
    });

    if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson.error?.message || `Cloudinary upload failed with status ${res.status}`);
    }

    const data = await res.json();
    return {
        public_id: data.public_id,
        secure_url: data.secure_url,
        bytes: data.bytes || 0
    };
}
