/**
 * Google Drive Storage & OAuth Integration
 * Uses Google Drive API v3 with the restricted `drive.file` scope.
 * Files are isolated in an application-managed folder structure.
 */

import { encryptToken, decryptToken, createOAuthState, verifyOAuthState } from './crypto.js';

const GOOGLE_OAUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GOOGLE_DRIVE_API_BASE = 'https://www.googleapis.com/drive/v3';
const GOOGLE_DRIVE_UPLOAD_BASE = 'https://www.googleapis.com/upload/drive/v3';
const GOOGLE_USERINFO_URL = 'https://www.googleapis.com/oauth2/v2/userinfo';

const DRIVE_SCOPES = [
    'https://www.googleapis.com/auth/drive.file',
    'https://www.googleapis.com/auth/userinfo.email'
].join(' ');

/**
 * Generate Google OAuth 2.0 consent URL.
 */
export async function getGoogleAuthUrl(userId, env, redirectUri) {
    const secret = env.JWT_SECRET || env.DRIVE_ENCRYPTION_KEY;
    if (!secret) {
        throw new Error('Google OAuth is not configured: Missing JWT_SECRET or DRIVE_ENCRYPTION_KEY');
    }
    const state = await createOAuthState(userId, secret);
    const clientId = env.GOOGLE_CLIENT_ID;
    const rUri = redirectUri || env.GOOGLE_REDIRECT_URI;

    if (!clientId) {
        throw new Error('Google OAuth is not configured: Missing GOOGLE_CLIENT_ID');
    }

    const params = new URLSearchParams({
        client_id: clientId,
        redirect_uri: rUri,
        response_type: 'code',
        scope: DRIVE_SCOPES,
        access_type: 'offline',
        prompt: 'consent', // Ensure refresh_token is always issued
        state: state
    });

    return `${GOOGLE_OAUTH_URL}?${params.toString()}`;
}

/**
 * Exchange OAuth authorization code for tokens and Google email.
 */
export async function exchangeOAuthCode(code, state, env, redirectUri) {
    const secret = env.JWT_SECRET || env.DRIVE_ENCRYPTION_KEY;
    if (!secret) {
        throw new Error('Google OAuth is not configured: Missing JWT_SECRET or DRIVE_ENCRYPTION_KEY');
    }
    const verified = await verifyOAuthState(state, secret);
    if (!verified || !verified.userId) {
        throw new Error('Invalid or expired OAuth state');
    }

    const clientId = env.GOOGLE_CLIENT_ID;
    const clientSecret = env.GOOGLE_CLIENT_SECRET;
    const rUri = redirectUri || env.GOOGLE_REDIRECT_URI;

    const tokenRes = await fetch(GOOGLE_TOKEN_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
            code,
            client_id: clientId,
            client_secret: clientSecret,
            redirect_uri: rUri,
            grant_type: 'authorization_code'
        }).toString()
    });

    if (!tokenRes.ok) {
        const errText = await tokenRes.text();
        console.error('Google token exchange error:', errText);
        throw new Error('Failed to exchange authorization code with Google');
    }

    const tokenData = await tokenRes.json();
    const accessToken = tokenData.access_token;
    const refreshToken = tokenData.refresh_token;

    // Fetch user email from Google
    let googleEmail = null;
    try {
        const userInfoRes = await fetch(GOOGLE_USERINFO_URL, {
            headers: { Authorization: `Bearer ${accessToken}` }
        });
        if (userInfoRes.ok) {
            const userInfo = await userInfoRes.json();
            googleEmail = userInfo.email || null;
        }
    } catch (e) {
        console.warn('Could not fetch Google user info:', e.message);
    }

    return {
        userId: verified.userId,
        accessToken,
        refreshToken,
        expiresIn: tokenData.expires_in || 3600,
        googleEmail
    };
}

/**
 * Obtain a valid Google Drive access token for a user.
 * Automatically refreshes expired tokens using the encrypted refresh token.
 */
export async function getValidDriveAccessToken(user, env) {
    if (!user) {
        const err = new Error('User not found');
        err.code = 'USER_NOT_FOUND';
        throw err;
    }

    // Check if user has connected Drive
    if (user.storage_provider !== 'google_drive' || !user.drive_refresh_token_encrypted) {
        const err = new Error('Google Drive is not connected. Please connect Google Drive in account settings.');
        err.code = 'DRIVE_NOT_CONNECTED';
        throw err;
    }

    // Try KV cache for access token
    const kv = env.LIMITER;
    const kvKey = `drive_access_token:${user.id}`;
    if (kv) {
        const cachedToken = await kv.get(kvKey);
        if (cachedToken) {
            return cachedToken;
        }
    }

    // Decrypt refresh token
    const masterKey = env.DRIVE_ENCRYPTION_KEY || env.JWT_SECRET;
    const refreshToken = await decryptToken(user.drive_refresh_token_encrypted, masterKey);

    if (!refreshToken) {
        const err = new Error('Stored Google Drive credentials are corrupted or invalid.');
        err.code = 'DRIVE_CREDENTIALS_INVALID';
        throw err;
    }

    // Request new access token from Google
    const tokenRes = await fetch(GOOGLE_TOKEN_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
            refresh_token: refreshToken,
            client_id: env.GOOGLE_CLIENT_ID,
            client_secret: env.GOOGLE_CLIENT_SECRET,
            grant_type: 'refresh_token'
        }).toString()
    });

    if (!tokenRes.ok) {
        const errorData = await tokenRes.json().catch(() => ({}));
        const errMessage = errorData.error_description || errorData.error || 'Failed to refresh access token';

        if (errorData.error === 'invalid_grant') {
            // Permission expired / revoked
            try {
                await env.DB.prepare(
                    'UPDATE admin_users SET drive_status = ?, drive_error_message = ?, updated_at = ? WHERE id = ?'
                )
                    .bind('permission_expired', 'Google access revoked or expired', Date.now(), user.id)
                    .run();
            } catch (dbErr) {
                console.error('Failed to update drive_status in DB:', dbErr.message);
            }

            const err = new Error('Google Drive authorization has expired or was revoked. Please reconnect your account.');
            err.code = 'DRIVE_PERMISSION_EXPIRED';
            throw err;
        }

        const err = new Error(`Google Drive token refresh failed: ${errMessage}`);
        err.code = 'DRIVE_TOKEN_REFRESH_FAILED';
        throw err;
    }

    const newTokens = await tokenRes.json();
    const newAccessToken = newTokens.access_token;
    const expiresIn = newTokens.expires_in || 3600;

    // Cache access token for 5 minutes less than expiry (minimum 60s)
    if (kv) {
        const ttl = Math.max(60, expiresIn - 300);
        await kv.put(kvKey, newAccessToken, { expirationTtl: ttl });
    }

    // Ensure status is active/connected
    if (user.drive_status !== 'connected') {
        try {
            await env.DB.prepare(
                'UPDATE admin_users SET drive_status = ?, drive_error_message = NULL, updated_at = ? WHERE id = ?'
            )
                .bind('connected', Date.now(), user.id)
                .run();
        } catch (_) {}
    }

    return newAccessToken;
}

/**
 * Search for an existing folder or create it in Google Drive.
 */
export async function findOrCreateDriveFolder(accessToken, folderName, parentId = null) {
    const safeName = String(folderName || 'common');
    let q = `mimeType = 'application/vnd.google-apps.folder' and name = '${safeName.replace(/'/g, "\\'")}' and trashed = false`;
    if (parentId) {
        q += ` and '${parentId}' in parents`;
    }

    const searchRes = await fetch(`${GOOGLE_DRIVE_API_BASE}/files?q=${encodeURIComponent(q)}&fields=files(id,name)`, {
        headers: { Authorization: `Bearer ${accessToken}` }
    });

    if (searchRes.ok) {
        const searchData = await searchRes.json();
        if (searchData.files && searchData.files.length > 0) {
            return searchData.files[0].id;
        }
    }

    // Create folder
    const metadata = {
        name: safeName,
        mimeType: 'application/vnd.google-apps.folder',
        parents: parentId ? [parentId] : undefined
    };

    const createRes = await fetch(`${GOOGLE_DRIVE_API_BASE}/files`, {
        method: 'POST',
        headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json'
        },
        body: JSON.stringify(metadata)
    });

    if (!createRes.ok) {
        const err = await createRes.text();
        throw new Error(`Failed to create Google Drive folder "${folderName}": ${err}`);
    }

    const newFolder = await createRes.json();
    return newFolder.id;
}

function sanitizeFolderName(name, fallback = 'Untitled Form') {
    const cleaned = String(name || '')
        .replace(/[/\\:*?"<>|]/g, '-')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 80);
    return cleaned || fallback;
}

/**
 * Initialize application folder structure for a user in their Google Drive:
 * KumoFumi Forms/
 */
export async function initUserDriveFolders(accessToken) {
    const rootId = await findOrCreateDriveFolder(accessToken, 'KumoFumi Forms');
    return { rootId, userFolderId: rootId, formsFolderId: rootId };
}

const FOLDER_CACHE_TTL = 60 * 60 * 24; // 24 hours

async function cachedFolder(kv, key, createFn) {
    if (kv) {
        const hit = await kv.get(key);
        if (hit) return hit;
    }
    const id = await createFn();
    if (kv && id) {
        await kv.put(key, id, { expirationTtl: FOLDER_CACHE_TTL });
    }
    return id;
}

/**
 * Ensure form-specific folder structure:
 * KumoFumi Forms/
 *   <Form Name>/
 *     assets/       (form logos, banners, field images)
 *     responses/    (response images, attachments & backups)
 *
 * Uses KV caching + parallel subfolder creation to avoid 4 sequential API calls per request.
 */
export async function ensureFormDriveFolders(accessToken, user, formId, formName = null, env = null) {
    const kv = env?.LIMITER || null;
    const uid = user?.id || 'anon';
    const rootId = await cachedFolder(kv, `drive_folder:${uid}:root`, () =>
        findOrCreateDriveFolder(accessToken, 'KumoFumi Forms')
    );
    const folderLabel = sanitizeFolderName(formName || formId, formId || 'General');
    const formFolderId = await cachedFolder(kv, `drive_folder:${uid}:${formId}:form`, () =>
        findOrCreateDriveFolder(accessToken, folderLabel, rootId)
    );
    const [assetsFolderId, responsesFolderId] = await Promise.all([
        cachedFolder(kv, `drive_folder:${uid}:${formId}:assets`, () =>
            findOrCreateDriveFolder(accessToken, 'assets', formFolderId)
        ),
        cachedFolder(kv, `drive_folder:${uid}:${formId}:responses`, () =>
            findOrCreateDriveFolder(accessToken, 'responses', formFolderId)
        ),
    ]);

    return { formFolderId, assetsFolderId, responsesFolderId, attachmentsFolderId: responsesFolderId };
}

/**
 * Upload a file (binary or text) to Google Drive using multipart upload.
 */
export async function uploadFileToDrive(accessToken, folderId, filename, mimeType, fileBufferOrUint8) {
    const boundary = `----ZeonBoundary${crypto.randomUUID()}`;
    const delimiter = `\r\n--${boundary}\r\n`;
    const closeDelimiter = `\r\n--${boundary}--`;

    const metadata = {
        name: filename,
        parents: [folderId],
        mimeType: mimeType
    };

    const enc = new TextEncoder();
    const metaPart = `${delimiter}Content-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n`;
    const filePartHeader = `${delimiter}Content-Type: ${mimeType}\r\n\r\n`;

    const metaBytes = enc.encode(metaPart);
    const filePartHeaderBytes = enc.encode(filePartHeader);
    const closeBytes = enc.encode(closeDelimiter);

    const fileBytes = fileBufferOrUint8 instanceof Uint8Array ? fileBufferOrUint8 : new Uint8Array(fileBufferOrUint8);

    const totalLength = metaBytes.length + filePartHeaderBytes.length + fileBytes.length + closeBytes.length;
    const combined = new Uint8Array(totalLength);

    let offset = 0;
    combined.set(metaBytes, offset); offset += metaBytes.length;
    combined.set(filePartHeaderBytes, offset); offset += filePartHeaderBytes.length;
    combined.set(fileBytes, offset); offset += fileBytes.length;
    combined.set(closeBytes, offset);

    const uploadRes = await fetch(`${GOOGLE_DRIVE_UPLOAD_BASE}/files?uploadType=multipart&fields=id,name,mimeType,size`, {
        method: 'POST',
        headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': `multipart/related; boundary=${boundary}`,
            'Content-Length': totalLength.toString()
        },
        body: combined
    });

    if (!uploadRes.ok) {
        const errText = await uploadRes.text();
        console.error('Google Drive file upload failed:', errText);
        throw new Error(`Google Drive upload failed: ${errText}`);
    }

    return await uploadRes.json();
}

/**
 * Fetch a file from Google Drive as a binary response stream.
 */
export async function fetchFileFromDrive(accessToken, fileId) {
    // 1. Fetch file metadata
    const metaRes = await fetch(`${GOOGLE_DRIVE_API_BASE}/files/${fileId}?fields=id,name,mimeType,size`, {
        headers: { Authorization: `Bearer ${accessToken}` }
    });

    if (!metaRes.ok) {
        const errText = await metaRes.text();
        const err = new Error(`Drive file not found or inaccessible: ${errText}`);
        err.status = metaRes.status;
        throw err;
    }

    const meta = await metaRes.json();

    // 2. Fetch file content
    const contentRes = await fetch(`${GOOGLE_DRIVE_API_BASE}/files/${fileId}?alt=media`, {
        headers: { Authorization: `Bearer ${accessToken}` }
    });

    if (!contentRes.ok) {
        const errText = await contentRes.text();
        const err = new Error(`Failed to stream Drive file content: ${errText}`);
        err.status = contentRes.status;
        throw err;
    }

    return {
        meta,
        stream: contentRes.body,
        arrayBuffer: () => contentRes.arrayBuffer(),
        text: () => contentRes.text()
    };
}

/**
 * Delete a file from Google Drive.
 */
export async function deleteFileFromDrive(accessToken, fileId) {
    const res = await fetch(`${GOOGLE_DRIVE_API_BASE}/files/${fileId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${accessToken}` }
    });

    if (!res.ok && res.status !== 404) {
        console.warn(`Failed to delete Drive file ${fileId}: HTTP ${res.status}`);
    }
    return true;
}

/**
 * Store a sanitized form definition document into user's Google Drive.
 * Keeps sensitive platform metadata in D1; writes only permitted fields to Drive.
 */
export async function saveFormDefinitionToDrive(accessToken, user, formId, formObj, env = null) {
    const { formFolderId } = await ensureFormDriveFolders(accessToken, user, formId, formObj.title || formObj.name || null, env);

    // Permitted fields allowlist
    const sanitized = {
        id: formObj.id,
        slug: formObj.slug,
        title: formObj.title || formObj.name,
        fields: formObj.fields || [],
        design: formObj.design || {},
        status: formObj.status || 'open',
        version: formObj.version || 1,
        updatedAt: Date.now()
    };

    const jsonStr = JSON.stringify(sanitized, null, 2);
    const enc = new TextEncoder();
    const result = await uploadFileToDrive(accessToken, formFolderId, 'form.json', 'application/json', enc.encode(jsonStr));
    return result.id;
}

/**
 * Store a sanitized response payload document into form owner's Google Drive.
 */
export async function saveResponsePayloadToDrive(accessToken, user, formId, responseId, responseData, attachments = [], formName = null, env = null) {
    const { responsesFolderId } = await ensureFormDriveFolders(accessToken, user, formId, formName, env);

    // Permitted fields allowlist
    const sanitized = {
        responseId,
        formId,
        submittedAt: Date.now(),
        data: responseData,
        attachments: attachments
    };

    const jsonStr = JSON.stringify(sanitized, null, 2);
    const enc = new TextEncoder();
    const result = await uploadFileToDrive(accessToken, responsesFolderId, `response-${responseId}.json`, 'application/json', enc.encode(jsonStr));
    return result.id;
}
