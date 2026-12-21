import { SignJWT, jwtVerify } from "jose";

export async function signToken(payload, secret) {
    const secretKey = new TextEncoder().encode(secret);
    return await new SignJWT(payload)
        .setProtectedHeader({ alg: "HS256" })
        .setIssuedAt()
        .setExpirationTime("30d")
        .sign(secretKey);
}

export async function verifyToken(token, secret) {
    try {
        const secretKey = new TextEncoder().encode(secret);
        const { payload } = await jwtVerify(token, secretKey);
        return payload;
    } catch (error) {
        return null;
    }
}

/**
 * Constant-time comparison for passwords preventing timing attacks.
 * @param {string} a - The user-provided password
 * @param {string} b - The correct password (stored in env)
 * @returns {boolean}
 */
function constantTimeEqual(aBuf, bBuf) {
    if (aBuf.length !== bBuf.length) return false;
    if (typeof crypto?.subtle?.timingSafeEqual === "function") {
        return crypto.subtle.timingSafeEqual(aBuf, bBuf);
    }
    let diff = 0;
    for (let i = 0; i < aBuf.length; i++) {
        diff |= aBuf[i] ^ bBuf[i];
    }
    return diff === 0;
}

export async function checkPassword(a, b) {
    if (!a || !b) return false;
    const enc = new TextEncoder();
    const aBuf = enc.encode(a);
    const bBuf = enc.encode(b);

    if (aBuf.length !== bBuf.length) {
       return compareHashes(a, b);
    }

    return constantTimeEqual(aBuf, bBuf);
}

async function compareHashes(a, b) {
    const enc = new TextEncoder();
    const aHash = new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(a)));
    const bHash = new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(b)));
    return constantTimeEqual(aHash, bHash);
}

/**
 * PBKDF2 Password Hashing (100,000 iterations of SHA-256)
 * Supported natively by Cloudflare Workers Web Crypto API.
 * Format: pbkdf2:100000:<salt>:<hexHash>
 * @param {string} password
 * @param {string} salt - crypto.randomUUID()
 * @returns {Promise<string>}
 */
export async function hashPassword(password, salt) {
    const enc = new TextEncoder();
    const keyMaterial = await crypto.subtle.importKey(
        "raw",
        enc.encode(password),
        { name: "PBKDF2" },
        false,
        ["deriveBits"]
    );
    const derivedBits = await crypto.subtle.deriveBits(
        {
            name: "PBKDF2",
            salt: enc.encode(salt),
            iterations: 100000,
            hash: "SHA-256"
        },
        keyMaterial,
        256
    );
    const hex = Array.from(new Uint8Array(derivedBits))
        .map(b => b.toString(16).padStart(2, "0"))
        .join("");
    return `pbkdf2:100000:${salt}:${hex}`;
}

/**
 * Verify a user password against a stored hash and salt.
 * Supports PBKDF2 and backwards-compatible salted SHA-256.
 * @param {string} inputPassword - User provided password
 * @param {string} storedHash - Stored hash (PBKDF2 format or legacy hex)
 * @param {string} storedSalt - Salt stored in DB
 * @returns {Promise<boolean>}
 */
export async function verifyUserPassword(inputPassword, storedHash, storedSalt) {
    if (!inputPassword || !storedHash || !storedSalt) return false;
    const enc = new TextEncoder();

    if (storedHash.startsWith("pbkdf2:")) {
        const parts = storedHash.split(":");
        if (parts.length !== 4) return false;
        const iterations = parseInt(parts[1], 10);
        const salt = parts[2];
        const expectedHex = parts[3];

        const keyMaterial = await crypto.subtle.importKey(
            "raw",
            enc.encode(inputPassword),
            { name: "PBKDF2" },
            false,
            ["deriveBits"]
        );
        const derivedBits = await crypto.subtle.deriveBits(
            {
                name: "PBKDF2",
                salt: enc.encode(salt),
                iterations: iterations,
                hash: "SHA-256"
            },
            keyMaterial,
            256
        );
        const computedHex = Array.from(new Uint8Array(derivedBits))
            .map(b => b.toString(16).padStart(2, "0"))
            .join("");

        const a = enc.encode(computedHex);
        const b = enc.encode(expectedHex);
        return constantTimeEqual(a, b);
    }

    // Legacy salted SHA-256 fallback: hex(SHA-256(salt + ":" + password))
    const legacyData = enc.encode(`${storedSalt}:${inputPassword}`);
    const hashBuffer = await crypto.subtle.digest("SHA-256", legacyData);
    const computedHex = Array.from(new Uint8Array(hashBuffer))
        .map(b => b.toString(16).padStart(2, "0"))
        .join("");
    const a = enc.encode(computedHex);
    const b = enc.encode(storedHash);
    return constantTimeEqual(a, b);
}

// Alias for backwards-compatibility with previous sub-admin code
export const verifySubAdminPassword = verifyUserPassword;
