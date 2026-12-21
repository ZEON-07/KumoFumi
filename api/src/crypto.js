/**
 * Cryptographic Utility for Token Encryption, Decryption, and OAuth State Verification
 * Uses the Web Crypto API supported natively in Cloudflare Workers.
 */

/**
 * Derive a 256-bit AES-GCM CryptoKey from a secret string.
 * @param {string} secretKey
 * @returns {Promise<CryptoKey>}
 */
async function getAesKey(secretKey) {
    if (!secretKey) {
        throw new Error('Server misconfiguration: encryption secret key is required.');
    }
    const enc = new TextEncoder();
    // SHA-256 hash ensures a consistent 256-bit key length
    const hash = await crypto.subtle.digest('SHA-256', enc.encode(secretKey));
    return await crypto.subtle.importKey(
        'raw',
        hash,
        { name: 'AES-GCM' },
        false,
        ['encrypt', 'decrypt']
    );
}

/**
 * Encrypt a plaintext token using AES-256-GCM.
 * @param {string} plaintext
 * @param {string} secretKey
 * @returns {Promise<string>} iv_hex:ciphertext_hex
 */
export async function encryptToken(plaintext, secretKey) {
    if (!plaintext) return null;
    const key = await getAesKey(secretKey);
    const iv = crypto.getRandomValues(new Uint8Array(12)); // 96-bit IV recommended for GCM
    const enc = new TextEncoder();
    const encoded = enc.encode(plaintext);

    const ciphertextBuffer = await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv },
        key,
        encoded
    );

    const ivHex = Array.from(iv).map(b => b.toString(16).padStart(2, '0')).join('');
    const cipherHex = Array.from(new Uint8Array(ciphertextBuffer)).map(b => b.toString(16).padStart(2, '0')).join('');

    return `${ivHex}:${cipherHex}`;
}

/**
 * Decrypt an AES-256-GCM encrypted token.
 * @param {string} encryptedString iv_hex:ciphertext_hex
 * @param {string} secretKey
 * @returns {Promise<string|null>} decrypted plaintext
 */
export async function decryptToken(encryptedString, secretKey) {
    if (!encryptedString || !encryptedString.includes(':')) return null;
    try {
        const [ivHex, cipherHex] = encryptedString.split(':');
        if (!ivHex || !cipherHex) return null;

        const ivBytes = new Uint8Array(ivHex.match(/.{1,2}/g).map(byte => parseInt(byte, 16)));
        const cipherBytes = new Uint8Array(cipherHex.match(/.{1,2}/g).map(byte => parseInt(byte, 16)));

        const key = await getAesKey(secretKey);
        const decryptedBuffer = await crypto.subtle.decrypt(
            { name: 'AES-GCM', iv: ivBytes },
            key,
            cipherBytes
        );

        const dec = new TextDecoder();
        return dec.decode(decryptedBuffer);
    } catch (err) {
        console.error('Failed to decrypt token:', err.message);
        return null;
    }
}

/**
 * Create a signed, tamper-proof OAuth state token containing user ID, timestamp, and nonce.
 * @param {string} userId
 * @param {string} secret
 * @returns {Promise<string>}
 */
export async function createOAuthState(userId, secret) {
    if (!secret) {
        throw new Error('Server misconfiguration: OAuth state HMAC secret is required.');
    }
    const payload = JSON.stringify({
        userId,
        timestamp: Date.now(),
        nonce: crypto.randomUUID()
    });

    const enc = new TextEncoder();
    const key = await crypto.subtle.importKey(
        'raw',
        enc.encode(secret),
        { name: 'HMAC', hash: 'SHA-256' },
        false,
        ['sign']
    );

    const signature = await crypto.subtle.sign('HMAC', key, enc.encode(payload));
    const sigHex = Array.from(new Uint8Array(signature)).map(b => b.toString(16).padStart(2, '0')).join('');
    const payloadB64 = btoa(payload);

    return `${payloadB64}.${sigHex}`;
}

/**
 * Verify and parse an OAuth state token.
 * Validates HMAC signature and verifies token is not older than maxAgeMs (default 15 mins).
 * @param {string} state
 * @param {string} secret
 * @param {number} maxAgeMs
 * @returns {Promise<{ userId: string }|null>}
 */
export async function verifyOAuthState(state, secret, maxAgeMs = 15 * 60 * 1000) {
    if (!state || !state.includes('.') || !secret) return null;
    try {
        const [payloadB64, sigHex] = state.split('.');
        if (!payloadB64 || !sigHex) return null;

        const payloadStr = atob(payloadB64);
        const enc = new TextEncoder();

        const key = await crypto.subtle.importKey(
            'raw',
            enc.encode(secret),
            { name: 'HMAC', hash: 'SHA-256' },
            false,
            ['verify']
        );

        const sigBytes = new Uint8Array(sigHex.match(/.{1,2}/g).map(byte => parseInt(byte, 16)));
        const isValid = await crypto.subtle.verify('HMAC', key, sigBytes, enc.encode(payloadStr));
        if (!isValid) return null;

        const data = JSON.parse(payloadStr);
        if (Date.now() - data.timestamp > maxAgeMs) {
            return null; // Expired
        }

        return data;
    } catch (e) {
        return null;
    }
}
