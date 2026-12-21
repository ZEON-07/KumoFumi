import { verifyToken, signToken, checkPassword, hashPassword, verifyUserPassword, verifySubAdminPassword } from './auth.js';
import {
	validate,
	signupSchema,
	loginSchema,
	forgotPasswordSchema,
	resetPasswordSchema,
	saveFormSchema,
	updateFormSchema,
	createSubmissionSchema,
	createAdminUserSchema,
	banUserSchema,
	deleteUserSchema,
	bulkDeleteUsersSchema,
	updatePlanSchema,
	updateLimitsSchema,
	updateStorageProviderSchema,
} from './validation.js';
import { encryptToken, decryptToken, createOAuthState, verifyOAuthState } from './crypto.js';
import {
	getGoogleAuthUrl,
	exchangeOAuthCode,
	getValidDriveAccessToken,
	initUserDriveFolders,
	ensureFormDriveFolders,
	uploadFileToDrive,
	fetchFileFromDrive,
	deleteFileFromDrive,
	saveFormDefinitionToDrive,
	saveResponsePayloadToDrive,
} from './drive.js';
import {
	isCloudinaryAllowed,
	verifyCloudinaryAccess,
	generateCloudinarySignature,
	uploadToCloudinary,
} from './cloudinary.js';

// --- Subscription Tier Limits Configuration ---
export const PLAN_LIMITS = {
	free: {
		max_forms: 10,
		max_pages_per_form: 10,
		max_fields_per_form: 100,
		max_responses_per_form: 1000,
		max_total_responses: 5000,
		max_storage_bytes: 100 * 1024 * 1024, // 100 MB
		max_file_size_bytes: 5 * 1024 * 1024, // 5 MB
		max_response_json_bytes: 50 * 1024, // 50 KB
	},
	pro: {
		max_forms: 100,
		max_pages_per_form: 50,
		max_fields_per_form: 500,
		max_responses_per_form: 10000,
		max_total_responses: 100000,
		max_storage_bytes: 5 * 1024 * 1024 * 1024, // 5 GB
		max_file_size_bytes: 25 * 1024 * 1024, // 25 MB
		max_response_json_bytes: 100 * 1024, // 100 KB
	},
	admin: {
		max_forms: 999999,           // displays as "Unlimited" (threshold: >=100000)
		max_pages_per_form: 9999,
		max_fields_per_form: 99999,
		max_responses_per_form: 9999999, // displays as "Unlimited"
		max_total_responses: 9999999,    // displays as "Unlimited" (threshold: >=1000000)
		max_storage_bytes: 200 * 1024 * 1024 * 1024, // 200 GB → displays as "Unlimited" (threshold: >=100GB)
		max_file_size_bytes: 100 * 1024 * 1024, // 100 MB
		max_response_json_bytes: 5 * 1024 * 1024, // 5 MB
	},
};

// Quota resolver incorporating user plan & individual overrides
async function resolveUserLimits(userId, plan, env) {
	const effectivePlan = plan && PLAN_LIMITS[plan] ? plan : 'free';
	const base = PLAN_LIMITS[effectivePlan];
	if (!userId || !env.DB) return { ...base };

	try {
		const override = await env.DB.prepare('SELECT * FROM plan_overrides WHERE user_id = ?').bind(userId).first();
		if (!override) return { ...base };

		return {
			max_forms: override.max_forms != null ? override.max_forms : base.max_forms,
			max_pages_per_form: override.max_pages_per_form != null ? override.max_pages_per_form : base.max_pages_per_form,
			max_fields_per_form: override.max_fields_per_form != null ? override.max_fields_per_form : base.max_fields_per_form,
			max_responses_per_form: override.max_responses_per_form != null ? override.max_responses_per_form : base.max_responses_per_form,
			max_total_responses: override.max_total_responses != null ? override.max_total_responses : base.max_total_responses,
			max_storage_bytes: override.max_storage_bytes != null ? override.max_storage_bytes : base.max_storage_bytes,
			max_file_size_bytes: override.max_file_size_bytes != null ? override.max_file_size_bytes : base.max_file_size_bytes,
			max_response_json_bytes: base.max_response_json_bytes,
		};
	} catch (e) {
		console.warn('Could not resolve plan overrides:', e.message);
		return { ...base };
	}
}

// Security - Rate Limiting
async function checkKvRateLimit(kv, key, limit = 5, windowSec = 60) {
	if (!kv) return true; // Fail open if no KV configured
	const now = Math.floor(Date.now() / 1000);
	const currentWindow = Math.floor(now / windowSec);
	const kvKey = `rate_limit:${key}:${currentWindow}`;

	const count = await kv.get(kvKey);
	const currentCount = count ? parseInt(count, 10) : 0;

	if (currentCount >= limit) return false;

	await kv.put(kvKey, (currentCount + 1).toString(), { expirationTtl: windowSec * 2 });
	return true;
}

// Security - JSON Body Validation
async function parseAndValidate(request, schema, maxSize = 10485760) {
	const contentType = request.headers.get('content-type') || '';
	if (!contentType.includes('application/json')) {
		throw new Error('Invalid Content-Type. Expected application/json.');
	}

	const contentLength = parseInt(request.headers.get('content-length') || '0', 10);
	if (contentLength > maxSize) {
		const err = new Error(`Payload too large (Max ${Math.round(maxSize / 1024)}KB)`);
		err.status = 413;
		throw err;
	}

	let body;
	try {
		body = await request.json();
	} catch (e) {
		throw new Error('Invalid JSON body');
	}

	if (schema) {
		return await validate(schema, body);
	}
	return body;
}

function logSecurityEvent(request, reason, context = {}) {
	const ip = request.headers.get('cf-connecting-ip') || 'unknown';
	const method = request.method;
	const url = request.url;
	console.info(`[SECURITY_REJECTION] ${reason} | IP: ${ip} | Method: ${method} | URL: ${url}`, context);
}

function normalizeIp(rawIp) {
	if (!rawIp) return 'unknown';
	let ip = rawIp.trim().toLowerCase();
	if (ip.startsWith('[') && ip.includes(']')) {
		ip = ip.substring(1, ip.indexOf(']'));
	} else if (ip.includes(':') && !ip.includes('::') && ip.split(':').length === 2) {
		ip = ip.split(':')[0];
	}
	return ip;
}

async function computeIdentityHash(secret, formId, mode, identifier) {
	const message = `${formId}:${mode}:${identifier}`;
	const enc = new TextEncoder();
	const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
	const signature = await crypto.subtle.sign('HMAC', key, enc.encode(message));
	return Array.from(new Uint8Array(signature))
		.map((b) => b.toString(16).padStart(2, '0'))
		.join('');
}

function addSecurityHeaders(headers) {
	headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains; preload');
	headers.set('X-Frame-Options', 'DENY');
	headers.set('X-Content-Type-Options', 'nosniff');
	headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
	headers.set('X-XSS-Protection', '1; mode=block');
	headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
	headers.set(
		'Content-Security-Policy',
		"default-src 'self'; script-src 'self' 'unsafe-inline' https://challenges.cloudflare.com https://cdn.jsdelivr.net https://cdnjs.cloudflare.com https://cdn.sheetjs.com https://static.cloudflareinsights.com; frame-src https://challenges.cloudflare.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://cdnjs.cloudflare.com https://cdn.jsdelivr.net; font-src 'self' https://fonts.gstatic.com https://cdnjs.cloudflare.com; img-src 'self' data: https: blob:; connect-src 'self' https: http://127.0.0.1:8787 http://localhost:8787;",
	);
}

function getCookie(request, name) {
	const cookieHeader = request.headers.get('Cookie');
	if (!cookieHeader) return null;
	const cookies = cookieHeader.split(';');
	for (const cookie of cookies) {
		const [k, v] = cookie.trim().split('=');
		if (k === name) return decodeURIComponent(v);
	}
	return null;
}

function buildAuthCookie(token, isProduction) {
	const secure = isProduction ? '; Secure; SameSite=None; Partitioned' : '; SameSite=Lax';
	return `token=${token}; Path=/; HttpOnly; Max-Age=2592000${secure}`;
}

export default {
	async fetch(request, env, ctx) {
		const url = new URL(request.url);

		// Short form URL redirect: /<username>/<slug> (or legacy /f/<username>/<slug> and /f/<slug>) -> /form.html?form=<slug>
		const reservedPrefixes = new Set(['api', 'css', 'js', 'img', 'f', 'assets', 'storage', 'favicon.ico']);
		const directUserFormMatch = url.pathname.match(/^\/([^\/\.]+)\/([^\/\.]+)\/?$/);
		const userShortFormMatch = url.pathname.match(/^\/f\/([^\/]+)\/([^\/]+)\/?$/);
		const resolvedUserForm = userShortFormMatch || (directUserFormMatch && !reservedPrefixes.has(directUserFormMatch[1].toLowerCase()) ? directUserFormMatch : null);
		if (resolvedUserForm) {
			const ownerParam = decodeURIComponent(resolvedUserForm[1]).trim().toLowerCase();
			const slugParam = decodeURIComponent(resolvedUserForm[2]).trim();
			const isAdminOwner = ownerParam === 'admin' || ownerParam === 'superadmin';
			const matchedForm = isAdminOwner
				? await env.DB.prepare(
					"SELECT slug FROM forms WHERE slug = ? AND (created_by IS NULL OR created_by = '' OR LOWER(created_by) IN ('superadmin', 'super admin'))",
				).bind(slugParam).first()
				: await env.DB.prepare(
					'SELECT slug FROM forms WHERE slug = ? AND LOWER(created_by) = ?',
				).bind(slugParam, ownerParam).first();
			if (!matchedForm) {
				return new Response('Form not found', { status: 404 });
			}
			return Response.redirect(`${url.origin}/form.html?form=${encodeURIComponent(matchedForm.slug)}`, 302);
		}

		const shortFormMatch = url.pathname.match(/^\/f\/([^\/]+)\/?$/);
		if (shortFormMatch) {
			const slug = shortFormMatch[1];
			return Response.redirect(`${url.origin}/form.html?form=${encodeURIComponent(slug)}`, 302);
		}

		// Clean URL rewriting: /page -> /page.html
		let isCleanUrl = false;
		if (url.pathname !== '/' && !url.pathname.includes('.') && !url.pathname.startsWith('/api')) {
			url.pathname += '.html';
			isCleanUrl = true;
		}

		const ip = request.headers.get('cf-connecting-ip') || 'unknown';
		const origin = request.headers.get('Origin');

		// Environment-aware allowed origins
		const isProduction = env.ENVIRONMENT === 'production';
		const configuredOrigins = (env.ALLOWED_ORIGIN || '')
			.split(',')
			.map((o) => o.trim().replace(/\/+$/, ''))
			.filter(Boolean);

		const cleanOrigin = origin ? origin.trim().replace(/\/+$/, '') : null;
		const cleanRequestOrigin = url.origin ? url.origin.trim().replace(/\/+$/, '') : null;

		const isLocalDevOrigin = !isProduction && cleanOrigin && (/^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(cleanOrigin) || cleanOrigin === 'null');

		const isKnownProductionOrigin = isProduction && Boolean(
			cleanOrigin === 'https://forms.ceal.in' ||
			cleanOrigin === 'https://custom-forms-api.mr-adhi125.workers.dev' ||
			cleanOrigin === 'https://zeon-forms-frontend.mr-adhi125.workers.dev' ||
			(cleanOrigin && cleanOrigin.endsWith('.workers.dev') && cleanOrigin.includes('forms'))
		);

		const isOriginAllowed =
			!cleanOrigin ||
			cleanOrigin === cleanRequestOrigin ||
			configuredOrigins.includes(cleanOrigin) ||
			Boolean(isLocalDevOrigin) ||
			isKnownProductionOrigin;

		const corsHeaders = {
			'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
			'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Device-Fingerprint, X-Browser-Identifier, Idempotency-Key, X-Idempotency-Key, X-Requested-With, Accept',
			'Access-Control-Max-Age': '86400',
			'Vary': 'Origin',
		};

		if (origin && isOriginAllowed) {
			corsHeaders['Access-Control-Allow-Origin'] = origin;
			corsHeaders['Access-Control-Allow-Credentials'] = 'true';
		}

		// Handle OPTIONS preflight
		if (request.method === 'OPTIONS') {
			if (origin && !isOriginAllowed) {
				logSecurityEvent(request, 'CORS_PREFLIGHT_REJECTION', { origin });
				return new Response('Forbidden: Origin Not Allowed', { status: 403, headers: corsHeaders });
			}
			return new Response(null, { status: 204, headers: corsHeaders });
		}

		// Reject unknown browser origins
		if (origin && !isOriginAllowed) {
			logSecurityEvent(request, 'CORS_REJECTION', { origin });
			return new Response('Forbidden: Origin Not Allowed', { status: 403, headers: corsHeaders });
		}

		const secureRes = (body, init = {}) => {
			const headers = new Headers(init.headers || {});
			Object.entries(corsHeaders).forEach(([k, v]) => headers.set(k, v));
			addSecurityHeaders(headers);
			return new Response(body, { ...init, headers });
		};

		// All non-API requests are frontend/static asset requests.
		if (!url.pathname.startsWith('/api/')) {
			const finalRequest = isCleanUrl ? new Request(url.toString(), request) : request;
			if (env.ASSETS) {
				return env.ASSETS.fetch(finalRequest);
			}
			return new Response('Static asset binding is unavailable.', {
				status: 404,
			});
		}

		try {
			// ==========================================
			// PUBLIC API ROUTES
			// ==========================================

			// Health Check
			if (url.pathname === '/api/health' && request.method === 'GET') {
				return secureRes(JSON.stringify({ success: true, status: 'ok', timestamp: Date.now() }), {
					headers: { 'Content-Type': 'application/json' },
				});
			}

			// 1. Public Signup
			if ((url.pathname === '/api/auth/signup' || url.pathname === '/api/signup') && request.method === 'POST') {
				const isAllowed = await checkKvRateLimit(env.LIMITER, `signup:${ip}`, 30, 60);
				if (!isAllowed) {
					logSecurityEvent(request, 'RATE_LIMIT_EXCEEDED', { type: 'signup' });
					return secureRes(
						JSON.stringify({
							success: false,
							code: 'RATE_LIMIT_EXCEEDED',
							message: 'Too many signup attempts. Please wait 60 seconds.',
						}),
						{ status: 429, headers: { 'Content-Type': 'application/json' } },
					);
				}

				const data = await parseAndValidate(request, signupSchema, 5120);
				return handleSignup(data, env, secureRes, request);
			}

			// 2. Login (Username or Email, or Superadmin Password)
			if (url.pathname === '/api/login' && request.method === 'POST') {
				const isAllowed = await checkKvRateLimit(env.LIMITER, `login:${ip}`, 60, 60);
				if (!isAllowed) {
					logSecurityEvent(request, 'RATE_LIMIT_EXCEEDED', { type: 'login' });
					return secureRes(
						JSON.stringify({
							success: false,
							code: 'RATE_LIMIT_EXCEEDED',
							message: 'Too many login attempts. Please wait 60 seconds.',
						}),
						{ status: 429, headers: { 'Content-Type': 'application/json' } },
					);
				}

				const data = await parseAndValidate(request, loginSchema, 5120);
				return handleLogin(data, env, secureRes, request);
			}

			// 2b. Forgot Password (Request Reset Link)
			// 2b. Forgot Password via Google OAuth (replaces Resend email reset)
			if (url.pathname === '/api/auth/forgot-password/google' && request.method === 'GET') {
				return handleGooglePasswordResetStart(url, env, secureRes);
			}

			if (url.pathname === '/api/auth/forgot-password' && request.method === 'POST') {
				const forgotLimit = ip === 'unknown' ? 100 : 5;
				const isAllowed = await checkKvRateLimit(env.LIMITER, `forgot_pwd:${ip}`, forgotLimit, 900); // 5 per 15 min in prod
				if (!isAllowed) {
					logSecurityEvent(request, 'RATE_LIMIT_EXCEEDED', { type: 'forgot_password' });
					return secureRes(
						JSON.stringify({
							success: false,
							code: 'RATE_LIMIT_EXCEEDED',
							message: 'Too many password reset requests. Please wait a few minutes.',
						}),
						{ status: 429, headers: { 'Content-Type': 'application/json' } },
					);
				}

				const data = await parseAndValidate(request, forgotPasswordSchema, 2048);
				return handleForgotPassword(data, env, secureRes, request);
			}

			// 2c. Reset Password (Verify Token & Update Password)
			if (url.pathname === '/api/auth/reset-password' && request.method === 'POST') {
				const resetLimit = ip === 'unknown' ? 100 : 10;
				const isAllowed = await checkKvRateLimit(env.LIMITER, `reset_pwd:${ip}`, resetLimit, 900);
				if (!isAllowed) {
					logSecurityEvent(request, 'RATE_LIMIT_EXCEEDED', { type: 'reset_password' });
					return secureRes(
						JSON.stringify({
							success: false,
							code: 'RATE_LIMIT_EXCEEDED',
							message: 'Too many attempts. Please wait a few minutes.',
						}),
						{ status: 429, headers: { 'Content-Type': 'application/json' } },
					);
				}

				const data = await parseAndValidate(request, resetPasswordSchema, 2048);
				return handleResetPassword(data, env, secureRes, request);
			}

			// 3. Get Form (Public)
			if (url.pathname.match(/^\/api\/forms\/[^\/]+$/) && request.method === 'GET') {
				const slug = url.pathname.split('/').pop();
				return getFormBySlug(slug, env, secureRes);
			}

			// 4. Submit Response (Public)
			if (
				(url.pathname.match(/^\/api\/forms\/[^\/]+\/submit$/) || url.pathname.match(/^\/api\/forms\/[^\/]+\/responses$/)) &&
				request.method === 'POST'
			) {
				const slug = url.pathname.split('/')[3];
				const isAllowed = await checkKvRateLimit(env.LIMITER, `submit:${ip}:${slug}`, 10, 60);
				if (!isAllowed) {
					logSecurityEvent(request, 'RATE_LIMIT_EXCEEDED', { type: 'submit', slug });
					return secureRes(JSON.stringify({ success: false, code: 'RATE_LIMIT_EXCEEDED', message: 'Too Many Requests' }), {
						status: 429,
						headers: { 'Content-Type': 'application/json' },
					});
				}

				return submitResponse(slug, request, env, secureRes);
			}

			// 5. Form Stats (Public)
			if (url.pathname === '/api/form-stats' && request.method === 'GET') {
				const id = url.searchParams.get('id');
				const isAllowed = await checkKvRateLimit(env.LIMITER, `stats:${ip}`, 20, 60);
				if (!isAllowed)
					return secureRes(JSON.stringify({ success: false, code: 'RATE_LIMIT_EXCEEDED', message: 'Too Many Requests' }), {
						status: 429,
						headers: { 'Content-Type': 'application/json' },
					});

				return getFormStats(id, env, secureRes);
			}

			// 5b. Google OAuth Callback (Public Redirect from Google — handles both creator Drive & respondent verification)
			if (url.pathname === '/api/storage/google/callback' && request.method === 'GET') {
				return handleGoogleOAuthCallback(url, env, secureRes, request);
			}

			// 5b2. Public Respondent Google Sign-In Start (for Google Account duplicate protection)
			if (url.pathname.match(/^\/api\/forms\/[^\/]+\/google-auth$/) && request.method === 'GET') {
				const slug = url.pathname.split('/')[3];
				return handleRespondentGoogleAuthStart(slug, url, env, secureRes);
			}

			// 5c. Protected Asset Streaming Proxy (Public/Owner Access Enforced Internally)
			if (url.pathname.match(/^\/api\/assets\/[^\/]+$/) && request.method === 'GET') {
				const assetId = url.pathname.split('/').pop();
				return serveAsset(assetId, request, env, secureRes);
			}

			// 5d. Public Respondent File Upload (Attachment for form questions)
			if (url.pathname.match(/^\/api\/forms\/[^\/]+\/upload$/) && request.method === 'POST') {
				const slug = url.pathname.split('/')[3];
				return handlePublicFormUpload(slug, request, env, secureRes);
			}

			// ==========================================
			// PROTECTED API ROUTES
			// ==========================================

			const user = await isAuthenticated(request, env);
			if (!user) {
				return secureRes(JSON.stringify({ success: false, code: 'UNAUTHORIZED', error: 'Unauthorized' }), {
					status: 401,
					headers: { 'Content-Type': 'application/json' },
				});
			}

			// 6. User Profile & Quotas (Dashboard)
			if (url.pathname === '/api/user/me' && request.method === 'GET') {
				return getUserProfileAndQuota(user, env, secureRes);
			}

			// 6aa. User Storage Breakdown per Form
			if (url.pathname === '/api/user/storage-breakdown' && request.method === 'GET') {
				return getUserStorageBreakdown(user, env, secureRes);
			}

			// 6ab. Self-Delete Account (non-superadmin, requires password confirmation)
			if (url.pathname === '/api/user/account' && request.method === 'DELETE') {
				return handleSelfDeleteAccount(user, request, env, secureRes);
			}

			// 6a. Storage Status
			if (url.pathname === '/api/storage/status' && request.method === 'GET') {
				return getStorageStatus(user, env, secureRes);
			}

			// 6b. Google Drive OAuth Start
			if (url.pathname === '/api/storage/google/auth' && request.method === 'GET') {
				return handleGoogleOAuthStart(user, url, env, secureRes);
			}

			// 6c. Google Drive Disconnect
			if (url.pathname === '/api/storage/google/disconnect' && request.method === 'POST') {
				return handleGoogleDisconnect(user, env, secureRes);
			}

			// 6d. Cloudinary Signature Endpoint (Strict Policy: Superadmin & Assigned Admin Only)
			if (url.pathname === '/api/storage/cloudinary/sign' && request.method === 'POST') {
				return handleCloudinarySign(user, request, env, secureRes);
			}

			// 6e. Creator Direct Asset Upload (Logos, banners, question images)
			if (url.pathname === '/api/storage/upload' && request.method === 'POST') {
				return handleCreatorAssetUpload(user, request, env, secureRes);
			}

			// 6f. Legacy Asset Migration to Google Drive
			if (url.pathname === '/api/storage/migrate-legacy' && request.method === 'POST') {
				return handleMigrateLegacyAssets(user, request, env, secureRes);
			}

			// --- Super-Admin Only: User Management ---

			// List users with search, filter, pagination, quota usage
			if (url.pathname === '/api/admin/users' && request.method === 'GET') {
				if (!isSuperAdmin(user)) {
					return secureRes(JSON.stringify({ success: false, code: 'FORBIDDEN', error: 'Forbidden: Superadmin access required' }), {
						status: 403,
						headers: { 'Content-Type': 'application/json' },
					});
				}
				return listAdminUsers(env, secureRes, url);
			}

			// Create/provision user manually
			if (url.pathname === '/api/admin/users' && request.method === 'POST') {
				if (!isSuperAdmin(user)) {
					return secureRes(JSON.stringify({ success: false, code: 'FORBIDDEN', error: 'Forbidden: Superadmin access required' }), {
						status: 403,
						headers: { 'Content-Type': 'application/json' },
					});
				}
				const data = await parseAndValidate(request, createAdminUserSchema, 2048);
				return createAdminUser(data, env, secureRes, user);
			}

			// Ban User
			if (url.pathname.match(/^\/api\/admin\/users\/[^\/]+\/ban$/) && request.method === 'POST') {
				if (!isSuperAdmin(user)) {
					return secureRes(JSON.stringify({ success: false, code: 'FORBIDDEN', error: 'Forbidden: Superadmin access required' }), {
						status: 403,
						headers: { 'Content-Type': 'application/json' },
					});
				}
				const targetId = url.pathname.split('/')[4];
				const data = await parseAndValidate(request, banUserSchema, 1024);
				return banAdminUser(targetId, data.reason, env, secureRes, user);
			}

			// Unban User
			if (url.pathname.match(/^\/api\/admin\/users\/[^\/]+\/unban$/) && request.method === 'POST') {
				if (!isSuperAdmin(user)) {
					return secureRes(JSON.stringify({ success: false, code: 'FORBIDDEN', error: 'Forbidden: Superadmin access required' }), {
						status: 403,
						headers: { 'Content-Type': 'application/json' },
					});
				}
				const targetId = url.pathname.split('/')[4];
				return unbanAdminUser(targetId, env, secureRes, user);
			}

			// Bulk Delete Users (Soft Delete)
			if ((url.pathname === '/api/admin/users/bulk-delete' || url.pathname === '/api/admin/users/bulk') && (request.method === 'POST' || request.method === 'DELETE')) {
				if (!isSuperAdmin(user)) {
					return secureRes(JSON.stringify({ success: false, code: 'FORBIDDEN', error: 'Forbidden: Superadmin access required' }), {
						status: 403,
						headers: { 'Content-Type': 'application/json' },
					});
				}
				const data = await parseAndValidate(request, bulkDeleteUsersSchema, 51200);
				return bulkDeleteAdminUsers(data.userIds, data.reason, env, secureRes, user);
			}

			// Delete User (Soft Delete)
			if (url.pathname.match(/^\/api\/admin\/users\/[^\/]+$/) && request.method === 'DELETE') {
				if (!isSuperAdmin(user)) {
					return secureRes(JSON.stringify({ success: false, code: 'FORBIDDEN', error: 'Forbidden: Superadmin access required' }), {
						status: 403,
						headers: { 'Content-Type': 'application/json' },
					});
				}
				const targetId = url.pathname.split('/').pop();
				let reason = 'Deleted by administrator';
				try {
					const data = await parseAndValidate(request, deleteUserSchema, 1024);
					if (data && data.reason) reason = data.reason;
				} catch (_) {
					// Reason optional from query or header if not in body
				}
				return deleteAdminUser(targetId, reason, env, secureRes, user);
			}

			// Change User Plan
			if (url.pathname.match(/^\/api\/admin\/users\/[^\/]+\/plan$/) && request.method === 'PUT') {
				if (!isSuperAdmin(user)) {
					return secureRes(JSON.stringify({ success: false, code: 'FORBIDDEN', error: 'Forbidden: Superadmin access required' }), {
						status: 403,
						headers: { 'Content-Type': 'application/json' },
					});
				}
				const targetId = url.pathname.split('/')[4];
				const data = await parseAndValidate(request, updatePlanSchema, 1024);
				return updateUserPlan(targetId, data.plan, env, secureRes, user);
			}

			// Custom Plan Limits Override
			if (url.pathname.match(/^\/api\/admin\/users\/[^\/]+\/limits$/) && request.method === 'PUT') {
				if (!isSuperAdmin(user)) {
					return secureRes(JSON.stringify({ success: false, code: 'FORBIDDEN', error: 'Forbidden: Superadmin access required' }), {
						status: 403,
						headers: { 'Content-Type': 'application/json' },
					});
				}
				const targetId = url.pathname.split('/')[4];
				const data = await parseAndValidate(request, updateLimitsSchema, 2048);
				return updateUserLimits(targetId, data, env, secureRes, user);
			}

			// Change User Storage Provider
			if (url.pathname.match(/^\/api\/admin\/users\/[^\/]+\/storage$/) && request.method === 'PUT') {
				if (!isSuperAdmin(user)) {
					return secureRes(JSON.stringify({ success: false, code: 'FORBIDDEN', error: 'Forbidden: Superadmin access required' }), {
						status: 403,
						headers: { 'Content-Type': 'application/json' },
					});
				}
				const targetId = url.pathname.split('/')[4];
				const data = await parseAndValidate(request, updateStorageProviderSchema, 1024);
				return updateUserStorageProvider(targetId, data.storage_provider, env, secureRes, user);
			}

			// Change sub-admin password
			if (url.pathname === '/api/admin/password' && request.method === 'PUT') {
				if (isSuperAdmin(user)) {
					return secureRes(JSON.stringify({ error: 'Superadmin password cannot be changed here' }), {
						status: 403,
						headers: { 'Content-Type': 'application/json' },
					});
				}
				const data = await parseAndValidate(request, null, 1024);
				if (!data.newPassword || data.newPassword.length < 8) {
					return secureRes(JSON.stringify({ error: 'Password must be at least 8 characters' }), {
						status: 400,
						headers: { 'Content-Type': 'application/json' },
					});
				}
				return updateAdminPassword(user.username, data.newPassword, env, secureRes);
			}

			// 7. List Forms
			if (url.pathname === '/api/forms/library/all' && request.method === 'GET') {
				return getAllForms(env, secureRes, user);
			}

			// 8. Create Form
			if (url.pathname === '/api/forms' && request.method === 'POST') {
				const data = await parseAndValidate(request, saveFormSchema, 10485760);
				return saveForm(data, env, secureRes, user, ctx);
			}

			// 9. Delete Form (Single or Bulk)
			if (url.pathname === '/api/forms/delete' && request.method === 'POST') {
				const data = await parseAndValidate(request, null, 10240);
				if (data.slugs && Array.isArray(data.slugs)) {
					return bulkDeleteForms(data.slugs, env, secureRes, user);
				}
				if (!data.slug) throw new Error('Slug or slugs array is required');
				return deleteForm(data.slug, env, secureRes, user);
			}

			// 9b. Duplicate Form
			if (url.pathname.match(/^\/api\/forms\/[^\/]+\/duplicate$/) && request.method === 'POST') {
				const target = url.pathname.split('/')[3];
				return duplicateForm(target, env, secureRes, user, ctx);
			}

			// 10. Update Form Status
			if (url.pathname.match(/^\/api\/forms\/[^\/]+\/status$/) && request.method === 'POST') {
				const slug = url.pathname.split('/')[3];
				const data = await parseAndValidate(request, null, 1024);
				if (!data.status) throw new Error('Status is required');
				return updateFormStatus(slug, data.status, env, secureRes, user);
			}

			// 11. Responses Management
			if (url.pathname.match(/^\/api\/forms\/[^\/]+\/responses\/bulk-delete$/) && request.method === 'POST') {
				const slug = url.pathname.split('/')[3];
				const data = await parseAndValidate(request, null, 51200);
				if (!data.ids || !Array.isArray(data.ids)) throw new Error('Response IDs array is required');
				return bulkDeleteResponses(slug, data.ids, env, secureRes, user);
			}

			if (url.pathname.match(/^\/api\/forms\/[^\/]+\/responses$/)) {
				const slug = url.pathname.split('/')[3];
				if (request.method === 'GET') return getResponses(slug, env, secureRes, user);
				if (request.method === 'DELETE') return clearResponses(slug, env, secureRes, user);
			}

			if (url.pathname.match(/^\/api\/forms\/[^\/]+\/responses\/[^\/]+$/)) {
				const slug = url.pathname.split('/')[3];
				const responseId = url.pathname.split('/')[5];
				if (request.method === 'DELETE') return deleteResponse(responseId, env, secureRes, user);
				if (request.method === 'PUT') {
					const data = await parseAndValidate(request, null, 51200);
					return updateResponseData(responseId, data, env, secureRes, user);
				}
			}

			// 12. Update Form
			if (url.pathname.match(/^\/api\/forms\/[^\/]+$/) && request.method === 'PUT') {
				const id = url.pathname.split('/').pop();
				const data = await parseAndValidate(request, updateFormSchema, 10485760);
				return updateForm(id, data, env, secureRes, user, ctx);
			}

			// If no API route matched
			return secureRes(JSON.stringify({ success: false, error: 'Not Found' }), {
				status: 404,
				headers: { 'Content-Type': 'application/json' },
			});
		} catch (error) {
			logSecurityEvent(request, 'WORKER_ERROR', { error: error.message });
			const status =
				error.status ||
				(error.message.includes('Unauthorized') || error.message.includes('Authentication')
					? 401
					: error.message.includes('Forbidden')
						? 403
						: error.message.includes('Validation') || error.message.includes('required') || error.message.includes('Invalid')
							? 400
							: 500);

			return secureRes(
				JSON.stringify({
					success: false,
					code: error.code || 'ERROR',
					error: error.message,
					message: error.message,
				}),
				{
					status: status,
					headers: { 'Content-Type': 'application/json' },
				},
			);
		}
	},
};

// ==========================================
// AUTHENTICATION & SESSION LOGIC
// ==========================================

async function handleSignup(data, env, secureRes, request) {
	const { name, username, email, password } = data;
	const normUsername = username.trim().toLowerCase();
	const normEmail = email.trim().toLowerCase();

	// 1. Reserved Identity Check
	const reserved = await env.DB.prepare(
		'SELECT id, normalized_value, reason FROM reserved_identities WHERE normalized_value = ? OR normalized_value = ?',
	)
		.bind(normUsername, normEmail)
		.first();

	if (reserved) {
		logSecurityEvent(request, 'SIGNUP_RESERVED_IDENTITY', { normUsername, normEmail });
		const isReservedUser = reserved.normalized_value === normUsername;
		return secureRes(
			JSON.stringify({
				success: false,
				code: 'RESERVED_IDENTITY',
				message: isReservedUser
					? `The username "${username.trim()}" is permanently reserved and cannot be registered.`
					: `The email address "${email.trim()}" is permanently reserved and cannot be registered.`,
			}),
			{ status: 409, headers: { 'Content-Type': 'application/json' } },
		);
	}

	// 2. Existing User Check (case-insensitive, excluding soft-deleted accounts)
	const existing = await env.DB.prepare(
		'SELECT id, username, email FROM admin_users WHERE status != \'deleted\' AND (normalized_username = ? OR normalized_email = ? OR username = ? COLLATE NOCASE OR email = ? COLLATE NOCASE)',
	)
		.bind(normUsername, normEmail, username.trim(), email.trim())
		.first();

	if (existing) {
		logSecurityEvent(request, 'SIGNUP_DUPLICATE_IDENTITY', { normUsername, normEmail });
		const isSameUsername = existing.username && existing.username.toLowerCase() === normUsername;
		return secureRes(
			JSON.stringify({
				success: false,
				code: isSameUsername ? 'USERNAME_TAKEN' : 'EMAIL_TAKEN',
				message: isSameUsername ? `Username "${username.trim()}" is already taken.` : 'An account with this email address already exists.',
			}),
			{ status: 409, headers: { 'Content-Type': 'application/json' } },
		);
	}

	// 3. If a previously deleted account used this username or email, clean it up so the user can re-register with their old info
	await env.DB.prepare(
		'DELETE FROM admin_users WHERE status = \'deleted\' AND (normalized_username = ? OR normalized_email = ? OR username = ? COLLATE NOCASE OR email = ? COLLATE NOCASE)',
	)
		.bind(normUsername, normEmail, username.trim(), email.trim())
		.run();

	// 3. Hash Password using PBKDF2
	const salt = crypto.randomUUID();
	const passwordHash = await hashPassword(password, salt);
	const id = crypto.randomUUID();
	const now = Date.now();

	// 4. Store user in D1 with default 'free' plan
	await env.DB.prepare(
		`
		INSERT INTO admin_users (
			id, name, username, normalized_username, email, normalized_email,
			password_hash, salt, role, plan, status, token_version,
			storage_used_bytes, created_at, updated_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'user', 'free', 'active', 1, 0, ?, ?)
	`,
	)
		.bind(id, name.trim(), username.trim(), normUsername, email.trim(), normEmail, passwordHash, salt, now, now)
		.run();

	return secureRes(
		JSON.stringify({
			success: true,
			message: 'Account created successfully.',
			user: {
				id,
				name: name.trim(),
				username: username.trim(),
				email: email.trim(),
				role: 'user',
				plan: 'free',
				status: 'active',
			},
		}),
		{ status: 201, headers: { 'Content-Type': 'application/json' } },
	);
}

function getJwtSecret(env) {
	if (!env.JWT_SECRET) {
		throw new Error('Server misconfiguration: JWT_SECRET is not configured.');
	}
	return env.JWT_SECRET;
}

async function handleLogin(data, env, secureRes, request) {
	const { password, username, identifier } = data;
	const rawIdent = (identifier || username || '').trim();
	const isProduction = env.ENVIRONMENT === 'production';

	const normIdent = rawIdent.toLowerCase();
	// Superadmin keywords — empty, "admin", or "superadmin"
	const isSuperAdminIdent = !rawIdent || normIdent === 'admin' || normIdent === 'superadmin';

	// --- STEP 1: Always try superadmin credentials first for superadmin identifiers ---
	// This ensures a DB user named "admin" cannot shadow the superadmin.
	if (isSuperAdminIdent) {
		if (!env.ADMIN_PASSWORD) {
			console.error('[SECURITY_MISCONFIG] ADMIN_PASSWORD is not configured.');
			return secureRes(JSON.stringify({ success: false, error: 'Server authentication is not configured.' }), {
				status: 500,
				headers: { 'Content-Type': 'application/json' },
			});
		}
		const isValid = await checkPassword(password, env.ADMIN_PASSWORD);
		if (isValid) {
			const token = await signToken({ role: 'superadmin', username: 'Super Admin', plan: 'admin' }, getJwtSecret(env));
			const cookieHeader = buildAuthCookie(token, isProduction);
			return secureRes(
				JSON.stringify({
					success: true,
					token,
					user: {
						role: 'superadmin',
						username: 'Super Admin',
						plan: 'admin',
						status: 'active',
					},
				}),
				{
					headers: {
						'Content-Type': 'application/json',
						'Set-Cookie': cookieHeader,
					},
				},
			);
		}
		// Superadmin password wrong — if no identifier given, reject immediately
		if (!rawIdent) {
			logSecurityEvent(request, 'INVALID_SUPERADMIN_LOGIN_ATTEMPT');
			return secureRes(JSON.stringify({ success: false, error: 'Invalid credentials' }), {
				status: 401,
				headers: { 'Content-Type': 'application/json' },
			});
		}
		// Identifier was "admin"/"superadmin" but password didn't match superadmin — fall through to DB lookup
	}

	// --- STEP 2: DB lookup for regular users ---
	if (!rawIdent) {
		// No identifier and superadmin check already failed above
		return secureRes(JSON.stringify({ success: false, error: 'Invalid credentials' }), {
			status: 401,
			headers: { 'Content-Type': 'application/json' },
		});
	}

	const userRecord = await env.DB.prepare(
		`
		SELECT id, name, username, normalized_username, email, normalized_email, password_hash, salt, role, plan, status, token_version, storage_used_bytes, ban_reason
		FROM admin_users
		WHERE normalized_username = ? OR normalized_email = ? OR username = ? COLLATE NOCASE OR email = ? COLLATE NOCASE
	`,
	)
		.bind(normIdent, normIdent, rawIdent, rawIdent)
		.first();

	if (!userRecord) {
		logSecurityEvent(request, 'INVALID_USER_LOGIN', { identifier: rawIdent });
		return secureRes(JSON.stringify({ success: false, error: 'Invalid credentials' }), {
			status: 401,
			headers: { 'Content-Type': 'application/json' },
		});
	}

	// Account status checks
	if (userRecord.status === 'banned') {
		logSecurityEvent(request, 'BANNED_USER_LOGIN_ATTEMPT', { username: userRecord.username });
		return secureRes(
			JSON.stringify({
				success: false,
				code: 'ACCOUNT_BANNED',
				error: 'Your account has been banned.',
				ban_reason: userRecord.ban_reason || 'No reason specified.',
			}),
			{ status: 403, headers: { 'Content-Type': 'application/json' } },
		);
	}

	if (userRecord.status === 'deleted') {
		logSecurityEvent(request, 'DELETED_USER_LOGIN_ATTEMPT', { username: userRecord.username });
		return secureRes(
			JSON.stringify({
				success: false,
				code: 'ACCOUNT_DELETED',
				error: 'This account has been deleted.',
			}),
			{ status: 403, headers: { 'Content-Type': 'application/json' } },
		);
	}

	// Verify password using PBKDF2 / SHA-256 fallback
	const isPasswordValid = await verifyUserPassword(password, userRecord.password_hash, userRecord.salt);
	if (!isPasswordValid) {
		logSecurityEvent(request, 'INVALID_PASSWORD', { username: userRecord.username });
		return secureRes(JSON.stringify({ success: false, error: 'Invalid credentials' }), {
			status: 401,
			headers: { 'Content-Type': 'application/json' },
		});
	}

	// Issue JWT with token version
	const token = await signToken(
		{
			uid: userRecord.id,
			username: userRecord.username,
			email: userRecord.email,
			role: userRecord.role || 'user',
			plan: userRecord.plan || 'free',
			status: userRecord.status,
			tv: userRecord.token_version || 1,
		},
		getJwtSecret(env),
	);

	const cookieHeader = buildAuthCookie(token, isProduction);
	return secureRes(
		JSON.stringify({
			success: true,
			token,
			user: {
				id: userRecord.id,
				name: userRecord.name || userRecord.username,
				username: userRecord.username,
				email: userRecord.email,
				role: userRecord.role || 'user',
				plan: userRecord.plan || 'free',
				status: userRecord.status,
			},
		}),
		{
			headers: {
				'Content-Type': 'application/json',
				'Set-Cookie': cookieHeader,
			},
		},
	);
}

async function handleForgotPassword(data, env, secureRes, request) {
	return secureRes(
		JSON.stringify({
			success: false,
			error: 'Email reset links have been replaced with Google Account verification. Use "Continue with Google" to reset your password.',
		}),
		{ status: 410, headers: { 'Content-Type': 'application/json' } },
	);
}

async function handleGooglePasswordResetStart(url, env, secureRes) {
	try {
		if (!env.GOOGLE_CLIENT_ID) {
			return secureRes(JSON.stringify({ success: false, error: 'Google OAuth is not configured on this server.' }), {
				status: 500,
				headers: { 'Content-Type': 'application/json' },
			});
		}
		const stateSecret = env.JWT_SECRET || env.DRIVE_ENCRYPTION_KEY;
		if (!stateSecret) {
			throw new Error('Server misconfiguration: JWT_SECRET is required.');
		}
		const state = await createOAuthState(`pwreset:${crypto.randomUUID()}`, stateSecret);
		const redirectUri = env.GOOGLE_REDIRECT_URI || `${url.origin}/api/storage/google/callback`;
		const params = new URLSearchParams({
			client_id: env.GOOGLE_CLIENT_ID,
			redirect_uri: redirectUri,
			response_type: 'code',
			scope: 'openid email',
			prompt: 'select_account',
			state,
		});
		const authUrl = `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
		return secureRes(JSON.stringify({ success: true, url: authUrl, authUrl }), {
			headers: { 'Content-Type': 'application/json' },
		});
	} catch (e) {
		return secureRes(JSON.stringify({ success: false, error: e.message }), {
			status: 500,
			headers: { 'Content-Type': 'application/json' },
		});
	}
}

async function handleResetPassword(data, env, secureRes, request) {
	const { token, password } = data;
	const now = Date.now();

	if (!token) {
		return secureRes(
			JSON.stringify({ success: false, code: 'INVALID_TOKEN', error: 'Reset token is required.' }),
			{ status: 400, headers: { 'Content-Type': 'application/json' } },
		);
	}

	// Compute SHA-256 hash of provided token
	const enc = new TextEncoder();
	const hashBuf = await crypto.subtle.digest('SHA-256', enc.encode(token.trim()));
	const tokenHash = Array.from(new Uint8Array(hashBuf)).map((b) => b.toString(16).padStart(2, '0')).join('');

	// Lookup active, unexpired, unused reset token
	const resetRecord = await env.DB.prepare(
		'SELECT id, user_id, expires_at, used_at FROM password_reset_tokens WHERE token_hash = ?'
	)
		.bind(tokenHash)
		.first();

	if (!resetRecord || resetRecord.used_at !== null || resetRecord.expires_at < now) {
		logSecurityEvent(request, 'INVALID_PASSWORD_RESET_TOKEN');
		return secureRes(
			JSON.stringify({
				success: false,
				code: 'INVALID_OR_EXPIRED_TOKEN',
				error: 'This password reset link is invalid or has expired. Please request a new one.',
			}),
			{ status: 400, headers: { 'Content-Type': 'application/json' } },
		);
	}

	const user = await env.DB.prepare('SELECT id, username, status FROM admin_users WHERE id = ?')
		.bind(resetRecord.user_id)
		.first();

	if (!user || user.status !== 'active') {
		return secureRes(
			JSON.stringify({
				success: false,
				code: 'USER_INACTIVE',
				error: 'This user account is not active or has been deleted.',
			}),
			{ status: 403, headers: { 'Content-Type': 'application/json' } },
		);
	}

	// Hash new password using PBKDF2
	const salt = crypto.randomUUID();
	const passwordHash = await hashPassword(password, salt);

	// Batch: update password + increment token_version (invalidating active sessions) + mark token used + audit log
	const statements = [
		env.DB.prepare(
			'UPDATE admin_users SET password_hash = ?, salt = ?, token_version = token_version + 1, updated_at = ? WHERE id = ?'
		).bind(passwordHash, salt, now, user.id),

		env.DB.prepare('UPDATE password_reset_tokens SET used_at = ? WHERE id = ?').bind(now, resetRecord.id),

		env.DB.prepare(
			'INSERT INTO audit_logs (id, action, actor_id, target_user_id, details, created_at) VALUES (?, \'PASSWORD_RESET_COMPLETED\', ?, ?, ?, ?)'
		).bind(crypto.randomUUID(), user.username, user.id, JSON.stringify({ resetAt: now }), now),
	];

	await env.DB.batch(statements);

	logSecurityEvent(request, 'PASSWORD_RESET_SUCCESSFUL', { username: user.username });

	return secureRes(
		JSON.stringify({
			success: true,
			message: 'Your password has been reset successfully. You can now sign in with your new password.',
			username: user.username,
		}),
		{ headers: { 'Content-Type': 'application/json' } },
	);
}

async function isAuthenticated(request, env) {
	let token = null;
	const auth = request.headers.get('Authorization');
	if (auth && auth.startsWith('Bearer ')) {
		token = auth.replace('Bearer ', '').trim();
	} else {
		token = getCookie(request, 'token');
	}
	if (!token) return null;

	if (!env.JWT_SECRET) {
		console.error('[SECURITY_MISCONFIG] JWT_SECRET is not configured.');
		return null;
	}
	const payload = await verifyToken(token, env.JWT_SECRET);
	if (!payload) return null;

	if (payload.role === 'superadmin') {
		let saDrive = {};
		if (env.LIMITER) {
			try {
				const raw = await env.LIMITER.get('superadmin_drive_config');
				if (raw) saDrive = JSON.parse(raw);
			} catch (_) {
				// Ignore malformed KV cache
			}
		}
		return {
			...payload,
			id: 'superadmin',
			role: 'superadmin',
			storage_provider: 'cloudinary',
			drive_status: saDrive.drive_status || 'not_connected',
			drive_refresh_token_encrypted: saDrive.drive_refresh_token_encrypted || null,
			drive_root_folder_id: saDrive.drive_root_folder_id || null,
			drive_email: saDrive.drive_email || null,
			drive_connected_at: saDrive.drive_connected_at || null,
			drive_error_message: saDrive.drive_error_message || null,
		};
	}

	const userId = payload.uid || payload.id;
	const username = payload.username;
	let userRecord = null;

	const userColumns = `
		id, name, username, normalized_username, email, normalized_email, role, plan, status, token_version, storage_used_bytes,
		storage_provider, drive_status, drive_refresh_token_encrypted, drive_root_folder_id, drive_email, drive_connected_at, drive_error_message
	`;

	if (userId) {
		userRecord = await env.DB.prepare(`SELECT ${userColumns} FROM admin_users WHERE id = ?`).bind(userId).first();
	} else if (username) {
		userRecord = await env.DB.prepare(`SELECT ${userColumns} FROM admin_users WHERE username = ?`).bind(username).first();
	}

	if (!userRecord) return null;

	if (userRecord.status === 'banned') {
		const err = new Error('Forbidden: Account is banned');
		err.status = 403;
		err.code = 'ACCOUNT_BANNED';
		throw err;
	}
	if (userRecord.status === 'deleted') {
		const err = new Error('Forbidden: Account is deleted');
		err.status = 403;
		err.code = 'ACCOUNT_DELETED';
		throw err;
	}

	// Verify token version (immediate session invalidation)
	if (payload.tv !== undefined && payload.tv !== userRecord.token_version) {
		return null;
	}

	return {
		...payload,
		...userRecord,
	};
}

function isSuperAdmin(user) {
	return user && user.role === 'superadmin';
}

async function isFormOwner(slugOrId, env, user) {
	if (isSuperAdmin(user)) return true;
	const form = await env.DB.prepare('SELECT created_by FROM forms WHERE slug = ? OR id = ?').bind(slugOrId, slugOrId).first();
	if (!form) return false;
	return form.created_by === user.username;
}

async function isResponseOwner(responseId, env, user) {
	if (isSuperAdmin(user)) return true;
	const response = await env.DB.prepare('SELECT form_slug FROM responses WHERE id = ?').bind(responseId).first();
	if (!response) return false;
	return await isFormOwner(response.form_slug, env, user);
}

// ==========================================
// USER DASHBOARD & QUOTA VIEWER
// ==========================================

async function getUserProfileAndQuota(user, env, secureRes) {
	const limits = await resolveUserLimits(user.id, user.plan, env);
	let formCount = 0;
	let respCount = 0;

	if (isSuperAdmin(user)) {
		const f = await env.DB.prepare(
			"SELECT COUNT(*) as count FROM forms WHERE created_by IS NULL OR created_by = '' OR LOWER(created_by) IN ('superadmin', 'super admin')",
		).first();
		const r = await env.DB.prepare(
			"SELECT COUNT(*) as count FROM responses r JOIN forms f ON r.form_slug = f.slug WHERE f.created_by IS NULL OR f.created_by = '' OR LOWER(f.created_by) IN ('superadmin', 'super admin')",
		).first();
		formCount = f?.count || 0;
		respCount = r?.count || 0;
	} else {
		const f = await env.DB.prepare('SELECT COUNT(*) as count FROM forms WHERE created_by = ?').bind(user.username).first();
		const r = await env.DB.prepare(
			'SELECT COUNT(*) as count FROM responses r JOIN forms f ON r.form_slug = f.slug WHERE f.created_by = ?',
		)
			.bind(user.username)
			.first();
		formCount = f?.count || 0;
		respCount = r?.count || 0;
	}

	return secureRes(
		JSON.stringify({
			success: true,
			user: {
				id: user.id,
				name: user.name || user.username,
				username: user.username,
				email: user.email,
				role: user.role || 'user',
				plan: user.plan || 'free',
				status: user.status || 'active',
				storage_provider: user.storage_provider || (isSuperAdmin(user) ? 'cloudinary' : 'none'),
				drive_status: user.drive_status || 'not_connected',
				drive_email: user.drive_email || null,
				drive_connected_at: user.drive_connected_at || null,
				drive_error_message: user.drive_error_message || null,
				cloudinary_allowed: isCloudinaryAllowed(user),
				storage_used_bytes: user.storage_used_bytes || 0,
			},
			quota: {
				plan: user.plan || 'free',
				forms: { used: formCount, limit: limits.max_forms },
				responses: { used: respCount, limit: limits.max_total_responses },
				storageBytes: { used: user.storage_used_bytes || 0, limit: limits.max_storage_bytes },
				maxFileSize: limits.max_file_size_bytes,
				maxPagesPerForm: limits.max_pages_per_form,
				maxFieldsPerForm: limits.max_fields_per_form,
				maxResponsesPerForm: limits.max_responses_per_form,
			},
		}),
		{ headers: { 'Content-Type': 'application/json' } },
	);
}

async function getUserStorageBreakdown(user, env, secureRes) {
	const isSA = isSuperAdmin(user);
	const formsRes = isSA
		? await env.DB.prepare("SELECT id, slug, name, status, storage_provider, updated_at FROM forms WHERE created_by IS NULL OR created_by = '' OR LOWER(created_by) IN ('superadmin', 'super admin') ORDER BY updated_at DESC").all()
		: await env.DB.prepare('SELECT id, slug, name, status, storage_provider, updated_at FROM forms WHERE created_by = ? OR created_by = ? ORDER BY updated_at DESC').bind(user.username, user.id || '').all();

	const forms = formsRes.results || [];
	const assetsRes = isSA
		? await env.DB.prepare("SELECT form_id, COUNT(*) AS file_count, COALESCE(SUM(size_bytes), 0) AS total_bytes FROM form_assets WHERE LOWER(COALESCE(owner_user_id, '')) IN ('superadmin', 'super admin', '') GROUP BY form_id").all()
		: await env.DB.prepare('SELECT form_id, COUNT(*) AS file_count, COALESCE(SUM(size_bytes), 0) AS total_bytes FROM form_assets WHERE owner_user_id = ? GROUP BY form_id').bind(user.id || '').all();

	const assetMap = new Map();
	for (const row of (assetsRes.results || [])) {
		assetMap.set(row.form_id, {
			fileCount: row.file_count || 0,
			totalBytes: row.total_bytes || 0,
		});
	}

	const respRes = await env.DB.prepare('SELECT form_id, COUNT(*) AS resp_count FROM responses GROUP BY form_id').all();
	const respMap = new Map();
	for (const row of (respRes.results || [])) {
		respMap.set(row.form_id, row.resp_count || 0);
	}

	let grandTotalBytes = 0;
	let grandTotalFiles = 0;
	const breakdown = forms.map((f) => {
		const a = assetMap.get(f.id) || { fileCount: 0, totalBytes: 0 };
		grandTotalBytes += a.totalBytes;
		grandTotalFiles += a.fileCount;
		return {
			id: f.id,
			slug: f.slug,
			name: f.name,
			status: f.status || 'open',
			storageProvider: f.storage_provider || user.storage_provider || 'none',
			fileCount: a.fileCount,
			storageBytes: a.totalBytes,
			responseCount: respMap.get(f.id) || 0,
			updatedAt: f.updated_at,
		};
	});

	return secureRes(
		JSON.stringify({
			success: true,
			totalBytes: grandTotalBytes,
			totalFiles: grandTotalFiles,
			forms: breakdown,
		}),
		{ headers: { 'Content-Type': 'application/json' } },
	);
}

async function handleSelfDeleteAccount(user, request, env, secureRes) {
	if (isSuperAdmin(user) || !user?.id) {
		return secureRes(JSON.stringify({ success: false, error: 'Super Admin account cannot be deleted from the dashboard.' }), {
			status: 403,
			headers: { 'Content-Type': 'application/json' },
		});
	}
	const body = await parseAndValidate(request, null, 2048);
	const password = (body?.password || '').toString();
	if (!password) {
		return secureRes(JSON.stringify({ success: false, error: 'Please enter your password to confirm account deletion.' }), {
			status: 400,
			headers: { 'Content-Type': 'application/json' },
		});
	}

	const dbUser = await env.DB.prepare('SELECT id, username, email, password_hash, salt FROM admin_users WHERE id = ?').bind(user.id).first();
	if (!dbUser) {
		return secureRes(JSON.stringify({ success: false, error: 'Account not found.' }), {
			status: 404,
			headers: { 'Content-Type': 'application/json' },
		});
	}

	const valid = await verifyUserPassword(password, dbUser.password_hash, dbUser.salt);
	if (!valid) {
		return secureRes(JSON.stringify({ success: false, error: 'Incorrect password.' }), {
			status: 401,
			headers: { 'Content-Type': 'application/json' },
		});
	}

	const now = Date.now();
	await env.DB.prepare(
		"UPDATE admin_users SET status = 'deleted', deleted_at = ?, delete_reason = 'User requested deletion', drive_refresh_token_encrypted = NULL, drive_status = 'not_connected', token_version = COALESCE(token_version, 1) + 1, updated_at = ? WHERE id = ?"
	).bind(now, now, dbUser.id).run();

	if (env.LIMITER) {
		await env.LIMITER.delete(`drive_access_token:${dbUser.id}`);
	}

	return secureRes(JSON.stringify({ success: true, message: 'Account deleted.' }), {
		headers: {
			'Content-Type': 'application/json',
			'Set-Cookie': 'token=; Path=/; HttpOnly; Max-Age=0; SameSite=Lax',
		},
	});
}

// ==========================================
// SUPER-ADMIN USER MANAGEMENT
// ==========================================

async function listAdminUsers(env, secureRes, url) {
	try {
		const urlObj = new URL(url);
		const search = urlObj.searchParams.get('search') || '';
		const statusFilter = urlObj.searchParams.get('status') || '';
		const planFilter = urlObj.searchParams.get('plan') || '';
		const page = parseInt(urlObj.searchParams.get('page') || '1', 10);
		const limit = parseInt(urlObj.searchParams.get('limit') || '50', 10);
		const offset = (page - 1) * limit;

		let baseQuery = `
			SELECT u.id, u.name, u.username, u.email, u.role, u.plan, u.status, u.created_at, u.storage_used_bytes,
			       u.storage_provider, u.drive_status, u.drive_email, u.drive_connected_at, u.drive_error_message,
			       u.banned_at, u.banned_by, u.ban_reason, u.deleted_at,
			       (SELECT COUNT(*) FROM forms f WHERE f.created_by = u.username) AS form_count,
			       (SELECT COUNT(*) FROM responses r JOIN forms f ON r.form_slug = f.slug WHERE f.created_by = u.username) AS response_count
			FROM admin_users u
			WHERE 1=1
		`;
		let countQuery = `SELECT COUNT(*) AS total FROM admin_users u WHERE 1=1`;
		const params = [];
		const countParams = [];

		if (search) {
			const s = `%${search.trim().toLowerCase()}%`;
			baseQuery += ` AND (LOWER(u.username) LIKE ? OR LOWER(u.name) LIKE ? OR LOWER(u.email) LIKE ?)`;
			countQuery += ` AND (LOWER(u.username) LIKE ? OR LOWER(u.name) LIKE ? OR LOWER(u.email) LIKE ?)`;
			params.push(s, s, s);
			countParams.push(s, s, s);
		}

		if (statusFilter && statusFilter !== 'all') {
			baseQuery += ` AND u.status = ?`;
			countQuery += ` AND u.status = ?`;
			params.push(statusFilter);
			countParams.push(statusFilter);
		} else {
			baseQuery += ` AND u.status != 'deleted'`;
			countQuery += ` AND u.status != 'deleted'`;
		}

		if (planFilter && planFilter !== 'all') {
			baseQuery += ` AND u.plan = ?`;
			countQuery += ` AND u.plan = ?`;
			params.push(planFilter);
			countParams.push(planFilter);
		}

		baseQuery += ` ORDER BY u.created_at DESC LIMIT ? OFFSET ?`;
		params.push(limit, offset);

		let userStmt = env.DB.prepare(baseQuery);
		if (params.length > 0) userStmt = userStmt.bind(...params);
		const { results } = await userStmt.all();

		let countStmt = env.DB.prepare(countQuery);
		if (countParams.length > 0) countStmt = countStmt.bind(...countParams);
		const totalRow = await countStmt.first();

		return secureRes(
			JSON.stringify({
				success: true,
				users: results || [],
				pagination: {
					page,
					limit,
					total: totalRow?.total || 0,
				},
			}),
			{ headers: { 'Content-Type': 'application/json' } },
		);
	} catch (e) {
		console.error('listAdminUsers error:', e);
		return secureRes(JSON.stringify({ success: false, error: e.message }), {
			status: 500,
			headers: { 'Content-Type': 'application/json' },
		});
	}
}

async function createAdminUser(data, env, secureRes, currentUser) {
	const { username, password, name, email, role, plan } = data;
	const normUsername = username.trim().toLowerCase();
	const normEmail = email ? email.trim().toLowerCase() : null;

	const reserved = await env.DB.prepare(
		'SELECT id, normalized_value FROM reserved_identities WHERE normalized_value = ? OR (normalized_value = ? AND ? IS NOT NULL)',
	)
		.bind(normUsername, normEmail || '', normEmail)
		.first();

	if (reserved) {
		return secureRes(JSON.stringify({ success: false, error: `Identity "${reserved.normalized_value}" is permanently reserved.` }), {
			status: 409,
			headers: { 'Content-Type': 'application/json' },
		});
	}

	const existing = await env.DB.prepare(
		'SELECT id FROM admin_users WHERE status != \'deleted\' AND (normalized_username = ? OR (normalized_email = ? AND ? IS NOT NULL))',
	)
		.bind(normUsername, normEmail || '', normEmail)
		.first();

	if (existing) {
		return secureRes(JSON.stringify({ success: false, error: `User with username "${username}" or email already exists.` }), {
			status: 409,
			headers: { 'Content-Type': 'application/json' },
		});
	}

	// Clean up any soft-deleted account with this username or email
	await env.DB.prepare(
		'DELETE FROM admin_users WHERE status = \'deleted\' AND (normalized_username = ? OR (normalized_email = ? AND ? IS NOT NULL))',
	)
		.bind(normUsername, normEmail || '', normEmail)
		.run();

	const id = crypto.randomUUID();
	const salt = crypto.randomUUID();
	const password_hash = await hashPassword(password, salt);
	const now = Date.now();

	await env.DB.prepare(
		`
		INSERT INTO admin_users (
			id, name, username, normalized_username, email, normalized_email,
			password_hash, salt, role, plan, status, token_version, storage_used_bytes, created_at, updated_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', 1, 0, ?, ?)
	`,
	)
		.bind(
			id,
			name ? name.trim() : username.trim(),
			username.trim(),
			normUsername,
			email ? email.trim() : null,
			normEmail,
			password_hash,
			salt,
			role || 'admin',
			plan || 'admin',
			now,
			now,
		)
		.run();

	// Log audit
	await env.DB.prepare(
		'INSERT INTO audit_logs (id, action, actor_id, target_user_id, details, created_at) VALUES (?, "USER_CREATED", ?, ?, ?, ?)',
	)
		.bind(crypto.randomUUID(), currentUser.username || 'superadmin', id, JSON.stringify({ username: normUsername, role, plan }), now)
		.run();

	return secureRes(JSON.stringify({ success: true, id, username: username.trim() }), {
		status: 201,
		headers: { 'Content-Type': 'application/json' },
	});
}

async function banAdminUser(targetId, reason, env, secureRes, currentUser) {
	if (targetId === '1' || targetId === 'superadmin' || targetId.toLowerCase() === 'admin') {
		return secureRes(JSON.stringify({ success: false, error: 'Super-admin cannot be banned.' }), {
			status: 403,
			headers: { 'Content-Type': 'application/json' },
		});
	}

	const target = await env.DB.prepare('SELECT id, username, normalized_username, email, normalized_email, role, status FROM admin_users WHERE id = ?')
		.bind(targetId)
		.first();

	if (!target) {
		return secureRes(JSON.stringify({ success: false, error: 'User not found' }), {
			status: 404,
			headers: { 'Content-Type': 'application/json' },
		});
	}

	// Super-admin protection
	if (target.role === 'superadmin' || target.username.toLowerCase() === 'admin' || target.id === '1') {
		return secureRes(JSON.stringify({ success: false, error: 'Super-admin cannot be banned.' }), {
			status: 403,
			headers: { 'Content-Type': 'application/json' },
		});
	}

	// Cannot ban self
	if (target.id === currentUser.id || target.username === currentUser.username) {
		return secureRes(JSON.stringify({ success: false, error: 'You cannot ban your own account.' }), {
			status: 403,
			headers: { 'Content-Type': 'application/json' },
		});
	}

	const now = Date.now();
	const normUser = target.normalized_username || target.username.toLowerCase();
	const normEmail = target.normalized_email || (target.email ? target.email.toLowerCase() : null);

	const statements = [
		env.DB.prepare(
			`UPDATE admin_users SET status = 'banned', banned_at = ?, banned_by = ?, ban_reason = ?, token_version = token_version + 1, updated_at = ? WHERE id = ?`,
		).bind(now, currentUser.username || 'superadmin', reason, now, targetId),

		env.DB.prepare(
			`INSERT OR IGNORE INTO reserved_identities (id, identity_type, normalized_value, reason, user_id, created_at, created_by) VALUES (?, 'username', ?, ?, ?, ?, ?)`,
		).bind(crypto.randomUUID(), normUser, `User banned: ${reason}`, targetId, now, currentUser.username || 'superadmin'),

		env.DB.prepare(
			`INSERT INTO audit_logs (id, action, actor_id, target_user_id, details, created_at) VALUES (?, 'USER_BANNED', ?, ?, ?, ?)`,
		).bind(crypto.randomUUID(), currentUser.username || 'superadmin', targetId, JSON.stringify({ reason }), now),
	];

	if (normEmail) {
		statements.push(
			env.DB.prepare(
				`INSERT OR IGNORE INTO reserved_identities (id, identity_type, normalized_value, reason, user_id, created_at, created_by) VALUES (?, 'email', ?, ?, ?, ?, ?)`,
			).bind(crypto.randomUUID(), normEmail, `User banned: ${reason}`, targetId, now, currentUser.username || 'superadmin'),
		);
	}

	await env.DB.batch(statements);
	return secureRes(JSON.stringify({ success: true, message: `User "${target.username}" has been banned.` }), {
		headers: { 'Content-Type': 'application/json' },
	});
}

async function unbanAdminUser(targetId, env, secureRes, currentUser) {
	const target = await env.DB.prepare('SELECT id, username, role, status FROM admin_users WHERE id = ?').bind(targetId).first();

	if (!target) {
		return secureRes(JSON.stringify({ success: false, error: 'User not found' }), {
			status: 404,
			headers: { 'Content-Type': 'application/json' },
		});
	}

	const now = Date.now();
	// Token version incremented on unban: user's old sessions do not restore; must log in again
	const statements = [
		env.DB.prepare(
			`UPDATE admin_users SET status = 'active', banned_at = NULL, banned_by = NULL, ban_reason = NULL, token_version = token_version + 1, updated_at = ? WHERE id = ?`,
		).bind(now, targetId),

		env.DB.prepare(
			`DELETE FROM reserved_identities WHERE user_id = ?`,
		).bind(targetId),

		env.DB.prepare(
			`INSERT INTO audit_logs (id, action, actor_id, target_user_id, details, created_at) VALUES (?, 'USER_UNBANNED', ?, ?, ?, ?)`,
		).bind(crypto.randomUUID(), currentUser.username || 'superadmin', targetId, JSON.stringify({ restored: true }), now),
	];

	await env.DB.batch(statements);
	return secureRes(JSON.stringify({ success: true, message: `User "${target.username}" has been unbanned.` }), {
		headers: { 'Content-Type': 'application/json' },
	});
}

async function deleteAdminUser(targetId, reason, env, secureRes, currentUser) {
	if (targetId === '1' || targetId === 'superadmin' || targetId.toLowerCase() === 'admin') {
		return secureRes(JSON.stringify({ success: false, error: 'Super-admin cannot be deleted.' }), {
			status: 403,
			headers: { 'Content-Type': 'application/json' },
		});
	}

	const target = await env.DB.prepare('SELECT id, username, normalized_username, email, normalized_email, role, status FROM admin_users WHERE id = ?')
		.bind(targetId)
		.first();

	if (!target) {
		return secureRes(JSON.stringify({ success: false, error: 'User not found' }), {
			status: 404,
			headers: { 'Content-Type': 'application/json' },
		});
	}

	// Super-admin protection
	if (target.role === 'superadmin' || target.username.toLowerCase() === 'admin' || target.id === '1') {
		return secureRes(JSON.stringify({ success: false, error: 'Super-admin cannot be deleted.' }), {
			status: 403,
			headers: { 'Content-Type': 'application/json' },
		});
	}

	// Cannot delete self
	if (target.id === currentUser.id || target.username === currentUser.username) {
		return secureRes(JSON.stringify({ success: false, error: 'You cannot delete your own account.' }), {
			status: 403,
			headers: { 'Content-Type': 'application/json' },
		});
	}

	const now = Date.now();

	// Soft-delete user & record audit log (identities are NOT reserved so user can sign up again later)
	const statements = [
		env.DB.prepare(
			`UPDATE admin_users SET status = 'deleted', deleted_at = ?, deleted_by = ?, delete_reason = ?, token_version = token_version + 1, updated_at = ? WHERE id = ?`,
		).bind(now, currentUser.username || 'superadmin', reason, now, targetId),

		env.DB.prepare(
			`INSERT INTO audit_logs (id, action, actor_id, target_user_id, details, created_at) VALUES (?, 'USER_DELETED', ?, ?, ?, ?)`,
		).bind(crypto.randomUUID(), currentUser.username || 'superadmin', targetId, JSON.stringify({ reason }), now),
	];

	await env.DB.batch(statements);
	return secureRes(JSON.stringify({ success: true, message: `User "${target.username}" deleted.` }), {
		headers: { 'Content-Type': 'application/json' },
	});
}

async function bulkDeleteAdminUsers(userIds, reason, env, secureRes, currentUser) {
	if (!Array.isArray(userIds) || userIds.length === 0) {
		return secureRes(JSON.stringify({ success: false, error: 'No user IDs provided' }), {
			status: 400,
			headers: { 'Content-Type': 'application/json' },
		});
	}

	const cleanIds = Array.from(new Set(userIds.map(id => String(id).trim()).filter(Boolean)));
	if (cleanIds.length === 0) {
		return secureRes(JSON.stringify({ success: false, error: 'No valid user IDs provided' }), {
			status: 400,
			headers: { 'Content-Type': 'application/json' },
		});
	}

	const currentUserIdStr = currentUser?.id ? String(currentUser.id) : null;
	const currentUserNameLower = currentUser?.username ? currentUser.username.toLowerCase() : '';

	const candidateIds = [];
	const skippedUsers = [];

	for (const id of cleanIds) {
		const idLower = id.toLowerCase();
		if (id === '1' || idLower === 'superadmin' || idLower === 'admin' || id === currentUserIdStr || idLower === currentUserNameLower) {
			skippedUsers.push({ id, reason: 'Protected account' });
		} else {
			candidateIds.push(id);
		}
	}

	if (candidateIds.length === 0) {
		return secureRes(JSON.stringify({
			success: false,
			error: 'None of the requested user IDs can be deleted (protected accounts)',
			skipped: skippedUsers,
		}), {
			status: 400,
			headers: { 'Content-Type': 'application/json' },
		});
	}

	const placeholders = candidateIds.map(() => '?').join(',');
	const usersResult = await env.DB.prepare(
		`SELECT id, username, normalized_username, email, normalized_email, role, status FROM admin_users WHERE id IN (${placeholders})`
	).bind(...candidateIds).all();

	const candidates = usersResult?.results || [];
	if (candidates.length === 0) {
		return secureRes(JSON.stringify({ success: false, error: 'No matching users found to delete' }), {
			status: 404,
			headers: { 'Content-Type': 'application/json' },
		});
	}

	const eligibleUsers = [];

	for (const u of candidates) {
		const uIdStr = String(u.id);
		const uNameLower = (u.username || '').toLowerCase();

		if (u.role === 'superadmin' || uNameLower === 'admin' || uIdStr === '1' || uIdStr === currentUserIdStr || uNameLower === currentUserNameLower) {
			skippedUsers.push({ id: u.id, username: u.username, reason: 'Protected account' });
		} else if (u.status === 'deleted') {
			skippedUsers.push({ id: u.id, username: u.username, reason: 'Already deleted' });
		} else {
			eligibleUsers.push(u);
		}
	}

	if (eligibleUsers.length === 0) {
		return secureRes(JSON.stringify({
			success: false,
			error: 'None of the selected users could be deleted (accounts may be protected or already deleted)',
			skipped: skippedUsers,
		}), {
			status: 400,
			headers: { 'Content-Type': 'application/json' },
		});
	}

	const now = Date.now();
	const actor = currentUser.username || 'superadmin';
	const allStatements = [];

	for (const target of eligibleUsers) {
		allStatements.push(
			env.DB.prepare(
				`UPDATE admin_users SET status = 'deleted', deleted_at = ?, deleted_by = ?, delete_reason = ?, token_version = token_version + 1, updated_at = ? WHERE id = ?`,
			).bind(now, actor, reason, now, target.id)
		);

		allStatements.push(
			env.DB.prepare(
				`INSERT INTO audit_logs (id, action, actor_id, target_user_id, details, created_at) VALUES (?, 'USER_DELETED', ?, ?, ?, ?)`,
			).bind(crypto.randomUUID(), actor, target.id, JSON.stringify({ reason, bulk: true }), now)
		);
	}

	const BATCH_SIZE = 50;
	for (let i = 0; i < allStatements.length; i += BATCH_SIZE) {
		const chunk = allStatements.slice(i, i + BATCH_SIZE);
		await env.DB.batch(chunk);
	}

	return secureRes(JSON.stringify({
		success: true,
		message: `Successfully deleted ${eligibleUsers.length} user(s).`,
		deletedCount: eligibleUsers.length,
		skippedCount: skippedUsers.length,
		deletedUsernames: eligibleUsers.map(u => u.username),
		skipped: skippedUsers,
	}), {
		headers: { 'Content-Type': 'application/json' },
	});
}

async function updateUserPlan(targetId, newPlan, env, secureRes, currentUser) {
	if (targetId === '1' || targetId === 'superadmin' || targetId.toLowerCase() === 'admin') {
		return secureRes(JSON.stringify({ success: false, error: 'Cannot modify super-admin plan.' }), {
			status: 403,
			headers: { 'Content-Type': 'application/json' },
		});
	}

	const target = await env.DB.prepare('SELECT id, username, role, plan FROM admin_users WHERE id = ?').bind(targetId).first();

	if (!target) {
		return secureRes(JSON.stringify({ success: false, error: 'User not found' }), {
			status: 404,
			headers: { 'Content-Type': 'application/json' },
		});
	}

	if (target.role === 'superadmin' || target.username.toLowerCase() === 'admin' || target.id === '1') {
		return secureRes(JSON.stringify({ success: false, error: 'Cannot modify super-admin plan.' }), {
			status: 403,
			headers: { 'Content-Type': 'application/json' },
		});
	}

	const now = Date.now();
	await env.DB.prepare('UPDATE admin_users SET plan = ?, updated_at = ? WHERE id = ?').bind(newPlan, now, targetId).run();

	await env.DB.prepare(
		'INSERT INTO audit_logs (id, action, actor_id, target_user_id, details, created_at) VALUES (?, "PLAN_CHANGED", ?, ?, ?, ?)',
	)
		.bind(crypto.randomUUID(), currentUser.username || 'superadmin', targetId, JSON.stringify({ oldPlan: target.plan, newPlan }), now)
		.run();

	return secureRes(JSON.stringify({ success: true, message: `Plan for "${target.username}" updated to ${newPlan}.` }), {
		headers: { 'Content-Type': 'application/json' },
	});
}

async function updateUserLimits(targetId, limits, env, secureRes, currentUser) {
	const target = await env.DB.prepare('SELECT id, username, role FROM admin_users WHERE id = ?').bind(targetId).first();

	if (!target) {
		return secureRes(JSON.stringify({ success: false, error: 'User not found' }), {
			status: 404,
			headers: { 'Content-Type': 'application/json' },
		});
	}

	const now = Date.now();
	await env.DB.prepare(
		`
		INSERT INTO plan_overrides (
			user_id, max_forms, max_pages_per_form, max_fields_per_form,
			max_responses_per_form, max_total_responses, max_storage_bytes,
			max_file_size_bytes, updated_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
		ON CONFLICT(user_id) DO UPDATE SET
			max_forms = excluded.max_forms,
			max_pages_per_form = excluded.max_pages_per_form,
			max_fields_per_form = excluded.max_fields_per_form,
			max_responses_per_form = excluded.max_responses_per_form,
			max_total_responses = excluded.max_total_responses,
			max_storage_bytes = excluded.max_storage_bytes,
			max_file_size_bytes = excluded.max_file_size_bytes,
			updated_at = excluded.updated_at
	`,
	)
		.bind(
			targetId,
			limits.max_forms ?? null,
			limits.max_pages_per_form ?? null,
			limits.max_fields_per_form ?? null,
			limits.max_responses_per_form ?? null,
			limits.max_total_responses ?? null,
			limits.max_storage_bytes ?? null,
			limits.max_file_size_bytes ?? null,
			now,
		)
		.run();

	await env.DB.prepare(
		'INSERT INTO audit_logs (id, action, actor_id, target_user_id, details, created_at) VALUES (?, "LIMITS_OVERRIDDEN", ?, ?, ?, ?)',
	)
		.bind(crypto.randomUUID(), currentUser.username || 'superadmin', targetId, JSON.stringify(limits), now)
		.run();

	return secureRes(JSON.stringify({ success: true, message: `Limits updated for "${target.username}".` }), {
		headers: { 'Content-Type': 'application/json' },
	});
}

async function updateUserStorageProvider(targetId, newProvider, env, secureRes, currentUser) {
	if (targetId === '1' || targetId === 'superadmin' || targetId.toLowerCase() === 'admin') {
		return secureRes(JSON.stringify({ success: false, error: 'Cannot modify super-admin storage provider.' }), {
			status: 403,
			headers: { 'Content-Type': 'application/json' },
		});
	}

	const target = await env.DB.prepare('SELECT id, username, role, plan, storage_provider FROM admin_users WHERE id = ?').bind(targetId).first();

	if (!target) {
		return secureRes(JSON.stringify({ success: false, error: 'User not found' }), {
			status: 404,
			headers: { 'Content-Type': 'application/json' },
		});
	}

	if (target.role === 'superadmin' || target.username.toLowerCase() === 'admin' || target.id === '1') {
		return secureRes(JSON.stringify({ success: false, error: 'Cannot modify super-admin storage provider.' }), {
			status: 403,
			headers: { 'Content-Type': 'application/json' },
		});
	}

	// Cloudinary can ONLY be assigned to Admin accounts
	if (newProvider === 'cloudinary' && target.role !== 'admin') {
		return secureRes(
			JSON.stringify({
				success: false,
				code: 'STORAGE_PROVIDER_NOT_ALLOWED',
				error: 'Cloudinary storage can only be assigned to Admin accounts created or managed by superadmin.',
				message: 'Cloudinary storage can only be assigned to Admin accounts created or managed by superadmin.',
			}),
			{ status: 403, headers: { 'Content-Type': 'application/json' } },
		);
	}

	const now = Date.now();
	await env.DB.prepare('UPDATE admin_users SET storage_provider = ?, updated_at = ? WHERE id = ?').bind(newProvider, now, targetId).run();

	await env.DB.prepare(
		'INSERT INTO audit_logs (id, action, actor_id, target_user_id, details, created_at) VALUES (?, "STORAGE_PROVIDER_CHANGED", ?, ?, ?, ?)',
	)
		.bind(crypto.randomUUID(), currentUser.username || 'superadmin', targetId, JSON.stringify({ oldProvider: target.storage_provider, newProvider }), now)
		.run();

	return secureRes(
		JSON.stringify({
			success: true,
			message: `Storage provider for "${target.username}" updated to ${newProvider}.`,
			storage_provider: newProvider,
		}),
		{ headers: { 'Content-Type': 'application/json' } },
	);
}

async function updateAdminPassword(username, newPassword, env, secureRes) {
	try {
		const existing = await env.DB.prepare('SELECT id FROM admin_users WHERE username = ?').bind(username).first();
		if (!existing) {
			return secureRes(JSON.stringify({ error: 'User not found' }), { status: 404, headers: { 'Content-Type': 'application/json' } });
		}

		const newSalt = crypto.randomUUID();
		const newHash = await hashPassword(newPassword, newSalt);

		// Increment token_version so old sessions are terminated on password change
		await env.DB.prepare('UPDATE admin_users SET password_hash = ?, salt = ?, token_version = token_version + 1, updated_at = ? WHERE username = ?')
			.bind(newHash, newSalt, Date.now(), username)
			.run();

		return secureRes(JSON.stringify({ success: true }), { headers: { 'Content-Type': 'application/json' } });
	} catch (e) {
		console.error('updateAdminPassword error:', e);
		return secureRes(JSON.stringify({ error: e.message }), { status: 500, headers: { 'Content-Type': 'application/json' } });
	}
}

// ==========================================
// FORM MANAGEMENT & QUOTA ENFORCEMENT
// ==========================================

async function getFormBySlug(slug, env, secureRes) {
	const form = await env.DB.prepare('SELECT * FROM forms WHERE slug = ? OR id = ?').bind(slug, slug).first();
	if (!form) return secureRes(JSON.stringify({ error: 'Form not found' }), { status: 404, headers: { 'Content-Type': 'application/json' } });
	const parsedDesign = JSON.parse(form.design || '{}');
	return secureRes(
		JSON.stringify({
			...form,
			description: parsedDesign?.formDescription || '',
			config: JSON.parse(form.config || '[]'),
			design: parsedDesign,
		}),
		{ headers: { 'Content-Type': 'application/json' } },
	);
}

async function getAllForms(env, secureRes, user) {
	try {
		try {
			await env.DB.prepare('ALTER TABLE forms ADD COLUMN created_by TEXT').run();
		} catch (_) {}

		let stmt;
		if (isSuperAdmin(user)) {
			stmt = await env.DB.prepare('SELECT * FROM forms ORDER BY updated_at DESC').all();
		} else {
			stmt = await env.DB.prepare('SELECT * FROM forms WHERE created_by = ? ORDER BY updated_at DESC')
				.bind(user.username || 'unknown')
				.all();
		}

		const results = stmt.results || [];
		const forms = results.map((r) => {
			const parsedDesign = JSON.parse(r.design || '{}');
			return {
				...r,
				date: new Date(r.updated_at).toLocaleDateString(),
				description: parsedDesign?.formDescription || '',
				config: JSON.parse(r.config || '[]'),
				design: parsedDesign,
			};
		});
		return secureRes(JSON.stringify(forms), { headers: { 'Content-Type': 'application/json' } });
	} catch (e) {
		console.error('getAllForms error:', e);
		return secureRes(JSON.stringify({ error: e.message }), { status: 500, headers: { 'Content-Type': 'application/json' } });
	}
}

async function duplicateForm(target, env, secureRes, user, ctx = null) {
	const existing = await env.DB.prepare('SELECT * FROM forms WHERE id = ? OR slug = ?').bind(target, target).first();
	if (!existing) {
		return secureRes(JSON.stringify({ success: false, error: 'Form not found.' }), {
			status: 404,
			headers: { 'Content-Type': 'application/json' },
		});
	}

	const allowed = await isFormOwner(existing.slug, env, user);
	if (!allowed) {
		return secureRes(JSON.stringify({ success: false, error: 'Forbidden: You do not own this form.' }), {
			status: 403,
			headers: { 'Content-Type': 'application/json' },
		});
	}

	let fields = [];
	let design = {};
	try { fields = JSON.parse(existing.config || '[]'); } catch (_) { fields = []; }
	try { design = JSON.parse(existing.design || '{}'); } catch (_) { design = {}; }

	const now = Date.now();
	const clonedFields = (Array.isArray(fields) ? fields : []).map((f, idx) => ({
		...f,
		id: `field_${now}_${idx}_${Math.random().toString(36).substring(2, 6)}`,
	}));
	const copyTitle = `${existing.name || 'Untitled Form'} (Copy)`;
	const clonedDesign = {
		...design,
		formTitle: copyTitle,
	};

	return saveForm(
		{
			title: copyTitle,
			description: clonedDesign.formDescription || '',
			fields: clonedFields,
			design: clonedDesign,
			multipleResponseProtection: clonedDesign.multipleResponseProtection || 'standard',
			uniqueFieldId: null, // field IDs changed; user can re-pick if using unique_field
			allowMultipleResponses: clonedDesign.allowMultipleResponses !== false,
			responseLimit: clonedDesign.responseLimit || null,
			closingDate: clonedDesign.closingDate || null,
		},
		env,
		secureRes,
		user,
		ctx,
	);
}

async function saveForm(data, env, secureRes, user, ctx = null) {
	const limits = await resolveUserLimits(user.id, user.plan, env);

	// Quota Check: Maximum Forms
	if (!isSuperAdmin(user)) {
		const countRow = await env.DB.prepare('SELECT COUNT(*) as count FROM forms WHERE created_by = ?').bind(user.username).first();
		const currentForms = countRow?.count || 0;
		if (currentForms >= limits.max_forms) {
			return secureRes(
				JSON.stringify({
					success: false,
					code: 'PLAN_LIMIT_REACHED',
					message: `Your ${user.plan ? user.plan.charAt(0).toUpperCase() + user.plan.slice(1) : 'Free'} plan allows a maximum of ${limits.max_forms} forms.`,
					limit: limits.max_forms,
					usage: currentForms,
					resource: 'forms',
				}),
				{ status: 403, headers: { 'Content-Type': 'application/json' } },
			);
		}
	}

	const title = data.title && data.title.trim() ? data.title.trim() : 'Untitled Form';
	const description = data.description || (data.design && data.design.formDescription) || '';
	const fields = data.fields || [];

	// Quota Check: Fields per form
	if (fields.length > limits.max_fields_per_form) {
		return secureRes(
			JSON.stringify({
				success: false,
				code: 'PLAN_LIMIT_REACHED',
				message: `Your plan allows a maximum of ${limits.max_fields_per_form} fields per form.`,
				limit: limits.max_fields_per_form,
				usage: fields.length,
				resource: 'fields',
			}),
			{ status: 403, headers: { 'Content-Type': 'application/json' } },
		);
	}

	// Quota Check: Pages per form
	const pageCount = fields.filter((f) => f.type === 'section_break').length + 1;
	if (pageCount > limits.max_pages_per_form) {
		return secureRes(
			JSON.stringify({
				success: false,
				code: 'PLAN_LIMIT_REACHED',
				message: `Your plan allows a maximum of ${limits.max_pages_per_form} pages per form.`,
				limit: limits.max_pages_per_form,
				usage: pageCount,
				resource: 'pages',
			}),
			{ status: 403, headers: { 'Content-Type': 'application/json' } },
		);
	}

	const design = data.design || {
		themeColor: '#db4437',
		formTitle: title,
		formDescription: description,
	};

	const protectionMode = data.multipleResponseProtection || design.multipleResponseProtection || 'standard';
	const uniqueFieldId = protectionMode === 'unique_field' ? (data.uniqueFieldId || design.uniqueFieldId || null) : null;

	const cleanDesign = {
		...design,
		multipleResponseProtection: protectionMode,
		uniqueFieldId,
		banner: design.banner || null,
		logoLight: design.logoLight || null,
		logoDark: design.logoDark || null,
		formTitle: title,
		formDescription: description,
		responseLimit: data.responseLimit || design.responseLimit || null,
		closingDate: data.closingDate || design.closingDate || null,
		allowMultipleResponses: data.allowMultipleResponses !== undefined ? Boolean(data.allowMultipleResponses) : design.allowMultipleResponses !== false,
	};

	// Storage Policy Check: Free users must connect Google Drive for file/image fields, banners, logos
	const hasStorageFeatures = fields.some((f) => f.type === 'file' || f.type === 'image') || Boolean(cleanDesign.banner || cleanDesign.logoLight || cleanDesign.logoDark);
	if (!isSuperAdmin(user) && user.storage_provider !== 'cloudinary' && user.storage_provider !== 'google_drive') {
		if (hasStorageFeatures) {
			return secureRes(
				JSON.stringify({
					success: false,
					code: 'STORAGE_NOT_CONFIGURED',
					error: 'Connect Google Drive to use images, file uploads, form banners and response attachments. Files will be stored in your own Drive and will not consume platform storage.',
					message: 'Connect Google Drive to use images, file uploads, form banners and response attachments. Files will be stored in your own Drive and will not consume platform storage.',
				}),
				{ status: 400, headers: { 'Content-Type': 'application/json' } },
			);
		}
	}

	const requestedSlug = typeof data.slug === 'string' ? data.slug.trim() : '';
	let slug = '';
	if (requestedSlug) {
		slug = requestedSlug
			.toLowerCase()
			.replace(/[^a-z0-9-]+/g, '-')
			.replace(/-+/g, '-')
			.replace(/(^-|-$)/g, '')
			.slice(0, 40);
		const reserved = new Set(['api', 'admin', 'builder', 'login', 'index', 'form', 'assets', 'storage']);
		if (!slug || reserved.has(slug)) {
			return secureRes(JSON.stringify({ success: false, error: 'That custom slug is invalid or reserved. Use letters, numbers, and hyphens.' }), {
				status: 400,
				headers: { 'Content-Type': 'application/json' },
			});
		}
		const taken = await env.DB.prepare('SELECT id FROM forms WHERE slug = ?').bind(slug).first();
		if (taken) {
			return secureRes(JSON.stringify({ success: false, error: `The slug "${slug}" is already taken. Try another.` }), {
				status: 409,
				headers: { 'Content-Type': 'application/json' },
			});
		}
	} else {
		let baseSlug = title
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, '-')
			.replace(/(^-|-$)/g, '')
			.slice(0, 40);
		if (!baseSlug) baseSlug = 'form';

		slug = baseSlug;
		let counter = 0;
		let exists = true;
		while (exists) {
			const check = await env.DB.prepare('SELECT id FROM forms WHERE slug = ?').bind(slug).first();
			if (!check) {
				exists = false;
			} else {
				counter++;
				slug = `${baseSlug}-${counter}`;
			}
		}
	}

	const id = crypto.randomUUID();
	const now = Date.now();
	const creator = user && user.username ? user.username : 'superadmin';

	// Offload sanitized form definition to owner's Google Drive in the background so form creation returns immediately
	let driveFileId = null;
	if (user && user.storage_provider === 'google_drive' && user.drive_refresh_token_encrypted) {
		const syncToDrive = async () => {
			try {
				const accessToken = await getValidDriveAccessToken(user, env);
				const newDriveId = await saveFormDefinitionToDrive(accessToken, user, id, {
					id,
					slug,
					title,
					fields,
					design: cleanDesign,
					status: 'open',
					version: 1,
				}, env);
				if (newDriveId) {
					await env.DB.prepare('UPDATE forms SET drive_file_id = ? WHERE id = ?').bind(newDriveId, id).run();
				}
			} catch (driveErr) {
				console.warn('[DRIVE_FORM_OFFLOAD_WARNING]', driveErr.message);
			}
		};
		if (ctx && typeof ctx.waitUntil === 'function') {
			ctx.waitUntil(syncToDrive());
		} else {
			await syncToDrive();
		}
	}

	await env.DB.prepare(
		`
		INSERT INTO forms (id, slug, name, config, design, status, created_at, updated_at, created_by, storage_provider, drive_file_id, version)
		VALUES (?, ?, ?, ?, ?, 'open', ?, ?, ?, ?, ?, 1)
	`,
	)
		.bind(id, slug, title, JSON.stringify(fields), JSON.stringify(cleanDesign), now, now, creator, user?.storage_provider || 'none', driveFileId)
		.run();

	return secureRes(JSON.stringify({ success: true, id, slug }), {
		status: 201,
		headers: { 'Content-Type': 'application/json' },
	});
}

async function updateForm(targetId, data, env, secureRes, user, ctx = null) {
	if (!(await isFormOwner(targetId, env, user))) {
		return secureRes(JSON.stringify({ error: 'Forbidden' }), { status: 403, headers: { 'Content-Type': 'application/json' } });
	}

	const limits = await resolveUserLimits(user.id, user.plan, env);
	const { title: updatedTitle, description: updatedDescription, fields: updatedFields, design: updatedDesign, responseLimit: updatedResponseLimit } = data;

	if (updatedFields) {
		if (updatedFields.length > limits.max_fields_per_form) {
			return secureRes(
				JSON.stringify({
					success: false,
					code: 'PLAN_LIMIT_REACHED',
					message: `Your plan allows a maximum of ${limits.max_fields_per_form} fields per form.`,
					limit: limits.max_fields_per_form,
					usage: updatedFields.length,
					resource: 'fields',
				}),
				{ status: 403, headers: { 'Content-Type': 'application/json' } },
			);
		}
		const pageCount = updatedFields.filter((f) => f.type === 'section_break').length + 1;
		if (pageCount > limits.max_pages_per_form) {
			return secureRes(
				JSON.stringify({
					success: false,
					code: 'PLAN_LIMIT_REACHED',
					message: `Your plan allows a maximum of ${limits.max_pages_per_form} pages per form.`,
					limit: limits.max_pages_per_form,
					usage: pageCount,
					resource: 'pages',
				}),
				{ status: 403, headers: { 'Content-Type': 'application/json' } },
			);
		}
	}

	const formRecord = await env.DB.prepare(`SELECT id, slug, name, config, design FROM forms WHERE id=? OR slug=?`).bind(targetId, targetId).first();
	if (!formRecord) {
		return secureRes(JSON.stringify({ error: 'Form not found' }), {
			status: 404,
			headers: { 'Content-Type': 'application/json' },
		});
	}
	const resolvedId = formRecord.id;
	let formSlug = formRecord.slug;
	const requestedUpdateSlug = typeof data.slug === 'string' ? data.slug.trim() : '';
	if (requestedUpdateSlug) {
		const cleanedSlug = requestedUpdateSlug
			.toLowerCase()
			.replace(/[^a-z0-9-]+/g, '-')
			.replace(/-+/g, '-')
			.replace(/(^-|-$)/g, '')
			.slice(0, 40);
		const reserved = new Set(['api', 'admin', 'builder', 'login', 'index', 'form', 'assets', 'storage']);
		if (!cleanedSlug || reserved.has(cleanedSlug)) {
			return secureRes(JSON.stringify({ success: false, error: 'That custom slug is invalid or reserved. Use letters, numbers, and hyphens.' }), {
				status: 400,
				headers: { 'Content-Type': 'application/json' },
			});
		}
		if (cleanedSlug !== formRecord.slug) {
			const taken = await env.DB.prepare('SELECT id FROM forms WHERE slug = ? AND id != ?').bind(cleanedSlug, resolvedId).first();
			if (taken) {
				return secureRes(JSON.stringify({ success: false, error: `The slug "${cleanedSlug}" is already taken. Try another.` }), {
					status: 409,
					headers: { 'Content-Type': 'application/json' },
				});
			}
			formSlug = cleanedSlug;
		}
	}
	const updateTime = Date.now();

	const resolvedTitle = updatedTitle !== undefined ? updatedTitle : (formRecord.name || 'Untitled Form');
	const resolvedFields = updatedFields !== undefined ? updatedFields : JSON.parse(formRecord.config || '[]');
	const existingDesign = JSON.parse(formRecord.design || '{}');

	const resolvedDesc =
		updatedDescription !== undefined && updatedDescription !== null && updatedDescription !== ''
			? updatedDescription
			: updatedDesign && updatedDesign.formDescription
				? updatedDesign.formDescription
				: (existingDesign.formDescription || '');

	const updatedProtectionMode = data.multipleResponseProtection || updatedDesign?.multipleResponseProtection || existingDesign.multipleResponseProtection || 'standard';
	const updatedUniqueFieldId = updatedProtectionMode === 'unique_field'
		? (data.uniqueFieldId !== undefined ? data.uniqueFieldId : (updatedDesign?.uniqueFieldId !== undefined ? updatedDesign.uniqueFieldId : (existingDesign.uniqueFieldId || null)))
		: null;

	const cleanDesign = {
		...existingDesign,
		...(updatedDesign || {}),
		multipleResponseProtection: updatedProtectionMode,
		uniqueFieldId: updatedUniqueFieldId,
		banner: updatedDesign?.banner !== undefined ? updatedDesign.banner : (existingDesign.banner || null),
		logoLight: updatedDesign?.logoLight !== undefined ? updatedDesign.logoLight : (existingDesign.logoLight || null),
		logoDark: updatedDesign?.logoDark !== undefined ? updatedDesign.logoDark : (existingDesign.logoDark || null),
		formTitle: resolvedTitle,
		formDescription: resolvedDesc,
		responseLimit: updatedResponseLimit !== undefined ? updatedResponseLimit : (updatedDesign?.responseLimit !== undefined ? updatedDesign.responseLimit : (existingDesign.responseLimit || null)),
		closingDate: data.closingDate !== undefined ? data.closingDate : (updatedDesign?.closingDate !== undefined ? updatedDesign.closingDate : (existingDesign.closingDate || null)),
		allowMultipleResponses:
			data.allowMultipleResponses !== undefined ? Boolean(data.allowMultipleResponses) : (updatedDesign?.allowMultipleResponses !== undefined ? Boolean(updatedDesign.allowMultipleResponses) : existingDesign.allowMultipleResponses !== false),
	};

	// Storage Policy Check: Free users must connect Google Drive for file/image fields, banners, logos
	const hasStorageFeatures = resolvedFields.some((f) => f.type === 'file' || f.type === 'image') || Boolean(cleanDesign.banner || cleanDesign.logoLight || cleanDesign.logoDark);
	if (!isSuperAdmin(user) && user.storage_provider !== 'cloudinary' && user.storage_provider !== 'google_drive') {
		if (hasStorageFeatures) {
			return secureRes(
				JSON.stringify({
					success: false,
					code: 'STORAGE_NOT_CONFIGURED',
					error: 'Connect Google Drive to use images, file uploads, form banners and response attachments. Files will be stored in your own Drive and will not consume platform storage.',
					message: 'Connect Google Drive to use images, file uploads, form banners and response attachments. Files will be stored in your own Drive and will not consume platform storage.',
				}),
				{ status: 400, headers: { 'Content-Type': 'application/json' } },
			);
		}
	}

	let driveFileId = formRecord.drive_file_id || null;
	if (user.storage_provider === 'google_drive' && user.drive_refresh_token_encrypted) {
		const syncUpdateToDrive = async () => {
			try {
				const accessToken = await getValidDriveAccessToken(user, env);
				const updatedDriveId = await saveFormDefinitionToDrive(accessToken, user, resolvedId, {
					id: resolvedId,
					slug: formSlug,
					title: resolvedTitle,
					fields: resolvedFields,
					design: cleanDesign,
					status: formRecord.status || 'open',
					version: (formRecord.version || 1) + 1,
				}, env);
				if (updatedDriveId) {
					await env.DB.prepare('UPDATE forms SET drive_file_id = ? WHERE id = ?').bind(updatedDriveId, resolvedId).run();
				}
			} catch (e) {
				console.warn('[DRIVE_FORM_UPDATE_WARNING]', e.message);
			}
		};
		if (ctx && typeof ctx.waitUntil === 'function') {
			ctx.waitUntil(syncUpdateToDrive());
		} else {
			await syncUpdateToDrive();
		}
	}

	const slugChanged = formSlug !== formRecord.slug;
	await env.DB.prepare(
		`
		UPDATE forms 
		SET slug=?, name=?, config=?, design=?, updated_at=?, storage_provider=?, drive_file_id=?, version=version+1
		WHERE id=?
	`,
	)
		.bind(formSlug, resolvedTitle, JSON.stringify(resolvedFields), JSON.stringify(cleanDesign), updateTime, user.storage_provider || 'none', driveFileId, resolvedId)
		.run();
	if (slugChanged) {
		await env.DB.prepare('UPDATE responses SET form_slug = ? WHERE form_id = ?').bind(formSlug, resolvedId).run();
		await env.DB.prepare('UPDATE form_stats SET form_slug = ? WHERE form_slug = ?').bind(formSlug, formRecord.slug).run();
	}

	return secureRes(JSON.stringify({ success: true, id: resolvedId, slug: formSlug }), {
		headers: { 'Content-Type': 'application/json' },
	});
}

async function deleteForm(slug, env, secureRes, user) {
	if (!(await isFormOwner(slug, env, user))) {
		return secureRes(JSON.stringify({ error: 'Forbidden' }), { status: 403, headers: { 'Content-Type': 'application/json' } });
	}
	await env.DB.prepare('DELETE FROM forms WHERE slug = ?').bind(slug).run();
	await env.DB.prepare('DELETE FROM responses WHERE form_slug = ?').bind(slug).run();
	return secureRes(JSON.stringify({ status: 'deleted' }), { headers: { 'Content-Type': 'application/json' } });
}

async function bulkDeleteForms(slugs, env, secureRes, user) {
	if (!Array.isArray(slugs) || slugs.length === 0) {
		return secureRes(JSON.stringify({ error: 'No form slugs provided' }), {
			status: 400,
			headers: { 'Content-Type': 'application/json' },
		});
	}

	const validSlugs = slugs.map((s) => (typeof s === 'string' ? s.trim() : '')).filter(Boolean);
	if (validSlugs.length === 0) {
		return secureRes(JSON.stringify({ error: 'Invalid form slugs provided' }), {
			status: 400,
			headers: { 'Content-Type': 'application/json' },
		});
	}

	const authorizedSlugs = [];
	for (const slug of validSlugs) {
		if (await isFormOwner(slug, env, user)) {
			authorizedSlugs.push(slug);
		}
	}

	if (authorizedSlugs.length === 0) {
		return secureRes(JSON.stringify({ error: 'Forbidden: No permission to delete the specified forms' }), {
			status: 403,
			headers: { 'Content-Type': 'application/json' },
		});
	}

	const statements = [];
	for (const slug of authorizedSlugs) {
		statements.push(env.DB.prepare('DELETE FROM forms WHERE slug = ?').bind(slug));
		statements.push(env.DB.prepare('DELETE FROM responses WHERE form_slug = ?').bind(slug));
		statements.push(env.DB.prepare('DELETE FROM form_stats WHERE form_slug = ?').bind(slug));
	}

	if (statements.length > 0) {
		await env.DB.batch(statements);
	}

	return secureRes(
		JSON.stringify({
			success: true,
			status: 'deleted',
			count: authorizedSlugs.length,
			slugs: authorizedSlugs,
		}),
		{ headers: { 'Content-Type': 'application/json' } },
	);
}

async function updateFormStatus(slug, status, env, secureRes, user) {
	if (!(await isFormOwner(slug, env, user))) {
		return secureRes(JSON.stringify({ error: 'Forbidden' }), { status: 403, headers: { 'Content-Type': 'application/json' } });
	}
	await env.DB.prepare('UPDATE forms SET status = ?, updated_at = ? WHERE slug = ?').bind(status, Date.now(), slug).run();
	const updated = await env.DB.prepare('SELECT * FROM forms WHERE slug = ?').bind(slug).first();

	return secureRes(JSON.stringify(updated), {
		headers: { 'Content-Type': 'application/json' },
	});
}

// ==========================================
// ROLE-BASED STORAGE & ASSET MANAGEMENT
// ==========================================

function escapeHtml(str) {
	if (!str) return '';
	return String(str)
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')
		.replace(/'/g, '&#39;');
}

async function handleGoogleOAuthStart(user, url, env, secureRes) {
	const userId = user?.id || (isSuperAdmin(user) ? 'superadmin' : null);
	if (!userId) {
		return secureRes(
			JSON.stringify({
				success: false,
				error: 'Authentication required to connect Google Drive.',
			}),
			{ status: 400, headers: { 'Content-Type': 'application/json' } },
		);
	}
	try {
		const redirectUri = url.searchParams.get('redirect_uri') || env.GOOGLE_REDIRECT_URI || `${url.origin}/api/storage/google/callback`;
		const authUrl = await getGoogleAuthUrl(userId, env, redirectUri);
		return secureRes(JSON.stringify({ success: true, url: authUrl, authUrl }), {
			headers: { 'Content-Type': 'application/json' },
		});
	} catch (e) {
		console.error('handleGoogleOAuthStart error:', e.message);
		return secureRes(JSON.stringify({ success: false, error: e.message }), {
			status: 500,
			headers: { 'Content-Type': 'application/json' },
		});
	}
}

async function handleRespondentGoogleAuthStart(slug, url, env, secureRes) {
	try {
		if (!env.GOOGLE_CLIENT_ID) {
			return secureRes(JSON.stringify({ success: false, error: 'Google Sign-In is not configured on this server.' }), {
				status: 500,
				headers: { 'Content-Type': 'application/json' },
			});
		}
		const form = await env.DB.prepare('SELECT id, slug FROM forms WHERE slug = ? OR id = ?').bind(slug, slug).first();
		if (!form) {
			return secureRes(JSON.stringify({ success: false, error: 'Form not found.' }), {
				status: 404,
				headers: { 'Content-Type': 'application/json' },
			});
		}
		const stateSecret = env.JWT_SECRET || env.DRIVE_ENCRYPTION_KEY;
		if (!stateSecret) {
			throw new Error('Server misconfiguration: JWT_SECRET is required.');
		}
		const state = await createOAuthState(`respondent:${form.slug}`, stateSecret);
		const redirectUri = env.GOOGLE_REDIRECT_URI || `${url.origin}/api/storage/google/callback`;
		const params = new URLSearchParams({
			client_id: env.GOOGLE_CLIENT_ID,
			redirect_uri: redirectUri,
			response_type: 'code',
			scope: 'openid email',
			prompt: 'select_account',
			state,
		});
		const authUrl = `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
		return secureRes(JSON.stringify({ success: true, url: authUrl, authUrl }), {
			headers: { 'Content-Type': 'application/json' },
		});
	} catch (e) {
		return secureRes(JSON.stringify({ success: false, error: e.message }), {
			status: 500,
			headers: { 'Content-Type': 'application/json' },
		});
	}
}

async function handleGoogleOAuthCallback(url, env, secureRes, request) {
	const code = url.searchParams.get('code');
	const state = url.searchParams.get('state');
	const error = url.searchParams.get('error');

	if (error) {
		return new Response(
			`<!DOCTYPE html><html><body style="font-family:sans-serif;padding:30px;text-align:center;">
				<h2>Google Connection Cancelled</h2>
				<p>Error: ${escapeHtml(error)}</p>
				<script>if(window.opener){window.opener.postMessage({type:'GOOGLE_DRIVE_ERROR',error:'${escapeHtml(error)}'},'*');window.close();}</script>
			</body></html>`,
			{ status: 400, headers: { 'Content-Type': 'text/html; charset=utf-8' } },
		);
	}

	if (!code || !state) {
		return new Response('Missing code or state parameter', { status: 400 });
	}

	try {
		const redirectUri = env.GOOGLE_REDIRECT_URI || `${url.origin}/api/storage/google/callback`;
		const stateSecret = env.JWT_SECRET || env.DRIVE_ENCRYPTION_KEY;
		const maybeState = stateSecret ? await verifyOAuthState(state, stateSecret) : null;

		// Check if this callback is for Google Account password reset
		if (maybeState && typeof maybeState.userId === 'string' && maybeState.userId.startsWith('pwreset:')) {
			const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
				method: 'POST',
				headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
				body: new URLSearchParams({
					code,
					client_id: env.GOOGLE_CLIENT_ID,
					client_secret: env.GOOGLE_CLIENT_SECRET,
					redirect_uri: redirectUri,
					grant_type: 'authorization_code',
				}).toString(),
			});
			if (!tokenRes.ok) {
				throw new Error('Failed to verify Google account.');
			}
			const tokenData = await tokenRes.json();
			const infoRes = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
				headers: { Authorization: `Bearer ${tokenData.access_token}` },
			});
			if (!infoRes.ok) {
				throw new Error('Failed to fetch Google email.');
			}
			const info = await infoRes.json();
			const email = (info.email || '').trim().toLowerCase();
			if (!email) {
				throw new Error('No email returned from Google.');
			}

			const user = await env.DB.prepare(
				`SELECT id, username, email FROM admin_users WHERE status = 'active' AND (normalized_email = ? OR email = ? COLLATE NOCASE)`,
			).bind(email, email).first();

			if (!user) {
				return new Response(
					`<!DOCTYPE html><html><body style="font-family:sans-serif;padding:40px;text-align:center;background:#09090b;color:#fafafa;">
						<h2 style="color:#ef4444;">Account Not Found</h2>
						<p>No active KumoFumi account uses <strong>${escapeHtml(email)}</strong>.</p>
						<script>
							if (window.opener) {
								window.opener.postMessage({ type: 'GOOGLE_PASSWORD_RESET_ERROR', error: 'No active account found with that Google email.' }, '*');
								setTimeout(() => window.close(), 1200);
							}
						</script>
					</body></html>`,
					{ status: 404, headers: { 'Content-Type': 'text/html; charset=utf-8' } },
				);
			}

			const rawTokenBytes = new Uint8Array(32);
			crypto.getRandomValues(rawTokenBytes);
			const rawToken = Array.from(rawTokenBytes).map((b) => b.toString(16).padStart(2, '0')).join('');
			const hashBuf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(rawToken));
			const tokenHash = Array.from(new Uint8Array(hashBuf)).map((b) => b.toString(16).padStart(2, '0')).join('');

			const now = Date.now();
			const expiresAt = now + 15 * 60 * 1000; // 15 min
			await env.DB.prepare('UPDATE password_reset_tokens SET used_at = ? WHERE user_id = ? AND used_at IS NULL').bind(now, user.id).run();
			await env.DB.prepare(
				'INSERT INTO password_reset_tokens (id, user_id, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?)',
			).bind(crypto.randomUUID(), user.id, tokenHash, expiresAt, now).run();

			return new Response(
				`<!DOCTYPE html><html><body style="font-family:sans-serif;padding:40px;text-align:center;background:#09090b;color:#fafafa;">
					<h2 style="color:#10b981;">Verified!</h2>
					<p>Returning you to set a new password for <strong>${escapeHtml(user.username)}</strong>...</p>
					<script>
						if (window.opener) {
							window.opener.postMessage({ type: 'GOOGLE_PASSWORD_RESET_VERIFIED', token: ${JSON.stringify(rawToken)}, email: ${JSON.stringify(email)} }, '*');
							setTimeout(() => window.close(), 600);
						} else {
							window.location.href = '/index.html?mode=reset-password&token=${encodeURIComponent(rawToken)}';
						}
					</script>
				</body></html>`,
				{ headers: { 'Content-Type': 'text/html; charset=utf-8' } },
			);
		}

		// Check if this callback is for public respondent Google Account verification
		if (maybeState && typeof maybeState.userId === 'string' && maybeState.userId.startsWith('respondent:')) {
			const formSlug = maybeState.userId.slice('respondent:'.length);
			const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
				method: 'POST',
				headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
				body: new URLSearchParams({
					code,
					client_id: env.GOOGLE_CLIENT_ID,
					client_secret: env.GOOGLE_CLIENT_SECRET,
					redirect_uri: redirectUri,
					grant_type: 'authorization_code',
				}).toString(),
			});
			if (!tokenRes.ok) {
				throw new Error('Failed to verify Google account.');
			}
			const tokenData = await tokenRes.json();
			const infoRes = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
				headers: { Authorization: `Bearer ${tokenData.access_token}` },
			});
			if (!infoRes.ok) {
				throw new Error('Failed to fetch Google email.');
			}
			const info = await infoRes.json();
			const email = (info.email || '').trim().toLowerCase();
			if (!email) {
				throw new Error('No email returned from Google.');
			}
			const rToken = await signToken({ role: 'respondent', email, slug: formSlug }, getJwtSecret(env));
			return new Response(
				`<!DOCTYPE html><html><body style="font-family:sans-serif;padding:40px;text-align:center;background:#09090b;color:#fafafa;">
					<h2 style="color:#10b981;">Verified!</h2>
					<p>Signed in as <strong>${escapeHtml(email)}</strong></p>
					<script>
						if (window.opener) {
							window.opener.postMessage({ type: 'RESPONDENT_GOOGLE_VERIFIED', token: ${JSON.stringify(rToken)}, email: ${JSON.stringify(email)}, slug: ${JSON.stringify(formSlug)} }, '*');
							setTimeout(() => window.close(), 600);
						}
					</script>
				</body></html>`,
				{ headers: { 'Content-Type': 'text/html; charset=utf-8' } },
			);
		}

		const { userId, accessToken, refreshToken, googleEmail } = await exchangeOAuthCode(code, state, env, redirectUri);
		const masterKey = env.DRIVE_ENCRYPTION_KEY || env.JWT_SECRET;
		const encryptedRefresh = await encryptToken(refreshToken, masterKey);

		let rootId = null;
		try {
			const folders = await initUserDriveFolders(accessToken, userId);
			rootId = folders.rootId;
		} catch (folderErr) {
			console.warn('Folder initialization notice:', folderErr.message);
		}

		const now = Date.now();
		if (userId === 'superadmin') {
			if (env.LIMITER) {
				await env.LIMITER.put('superadmin_drive_config', JSON.stringify({
					drive_status: 'connected',
					drive_refresh_token_encrypted: encryptedRefresh,
					drive_root_folder_id: rootId,
					drive_email: googleEmail,
					drive_connected_at: now,
					drive_error_message: null,
				}));
				await env.LIMITER.delete('drive_access_token:superadmin');
			}
		} else {
			await env.DB.prepare(`
				UPDATE admin_users
				SET storage_provider = 'google_drive',
					drive_status = 'connected',
					drive_refresh_token_encrypted = ?,
					drive_root_folder_id = ?,
					drive_email = ?,
					drive_connected_at = ?,
					drive_error_message = NULL,
					updated_at = ?
				WHERE id = ?
			`).bind(encryptedRefresh, rootId, googleEmail, now, now, userId).run();

			if (env.LIMITER) {
				await env.LIMITER.delete(`drive_access_token:${userId}`);
			}
		}

		return new Response(
			`<!DOCTYPE html><html><body style="font-family:sans-serif;padding:40px;text-align:center;background:#f9fafb;">
				<h2 style="color:#10b981;">Google Drive Connected Successfully!</h2>
				<p>Connected account: <strong>${escapeHtml(googleEmail || '')}</strong></p>
				<p>This window will close automatically...</p>
				<script>
					if (window.opener) {
						window.opener.postMessage({ type: 'GOOGLE_DRIVE_CONNECTED', email: '${escapeHtml(googleEmail || '')}' }, '*');
						setTimeout(() => window.close(), 1000);
					} else {
						window.location.href = '/builder.html?drive_connected=true';
					}
				</script>
			</body></html>`,
			{ headers: { 'Content-Type': 'text/html; charset=utf-8' } },
		);
	} catch (e) {
		console.error('handleGoogleOAuthCallback error:', e);
		return new Response(
			`<!DOCTYPE html><html><body style="font-family:sans-serif;padding:30px;text-align:center;">
				<h2 style="color:#dc2626;">Google Drive Connection Failed</h2>
				<p>${escapeHtml(e.message)}</p>
				<script>if(window.opener){window.opener.postMessage({type:'GOOGLE_DRIVE_ERROR',error:'${escapeHtml(e.message)}'},'*');}</script>
			</body></html>`,
			{ status: 500, headers: { 'Content-Type': 'text/html; charset=utf-8' } },
		);
	}
}

async function handleGoogleDisconnect(user, env, secureRes) {
	try {
		if (user?.id === 'superadmin' || isSuperAdmin(user)) {
			if (env.LIMITER) {
				await env.LIMITER.delete('superadmin_drive_config');
				await env.LIMITER.delete('drive_access_token:superadmin');
			}
			return secureRes(JSON.stringify({ success: true, message: 'Google Drive disconnected.' }), {
				headers: { 'Content-Type': 'application/json' },
			});
		}
		const now = Date.now();
		await env.DB.prepare(`
			UPDATE admin_users
			SET storage_provider = 'none',
				drive_status = 'not_connected',
				drive_refresh_token_encrypted = NULL,
				drive_root_folder_id = NULL,
				drive_email = NULL,
				drive_connected_at = NULL,
				drive_error_message = NULL,
				updated_at = ?
			WHERE id = ?
		`).bind(now, user.id).run();

		if (env.LIMITER) {
			await env.LIMITER.delete(`drive_access_token:${user.id}`);
		}

		return secureRes(JSON.stringify({ success: true, message: 'Google Drive disconnected.' }), {
			headers: { 'Content-Type': 'application/json' },
		});
	} catch (e) {
		return secureRes(JSON.stringify({ success: false, error: e.message }), {
			status: 500,
			headers: { 'Content-Type': 'application/json' },
		});
	}
}

async function getStorageStatus(user, env, secureRes) {
	const storageProvider = user.storage_provider || 'none';
	const driveStatus = user.drive_status || 'not_connected';
	const driveEmail = user.drive_email || null;
	const driveConnectedAt = user.drive_connected_at || null;
	const driveErrorMessage = user.drive_error_message || null;
	const cloudinaryAllowed = isCloudinaryAllowed(user);

	return secureRes(
		JSON.stringify({
			success: true,
			storage_provider: storageProvider,
			storageProvider,
			drive_status: driveStatus,
			drive_email: driveEmail,
			drive_connected_at: driveConnectedAt,
			drive_error_message: driveErrorMessage,
			drive: {
				status: driveStatus,
				email: driveEmail,
				connectedAt: driveConnectedAt,
				errorMessage: driveErrorMessage,
			},
			cloudinary_allowed: cloudinaryAllowed,
			cloudinaryAllowed,
			role: user.role,
		}),
		{ headers: { 'Content-Type': 'application/json' } },
	);
}

async function handleCloudinarySign(user, request, env, secureRes) {
	// STRICT BACKEND VERIFICATION:
	// Cloudinary is available ONLY to superadmin OR admin with storage_provider === 'cloudinary'
	if (!isCloudinaryAllowed(user)) {
		return secureRes(
			JSON.stringify({
				error: 'STORAGE_PROVIDER_NOT_ALLOWED',
				message: 'Cloudinary storage is not available for this account.',
			}),
			{ status: 403, headers: { 'Content-Type': 'application/json' } },
		);
	}

	const body = await request.json().catch(() => ({}));
	const timestamp = Math.floor(Date.now() / 1000);
	const folder = body.folder || 'zeon_forms';

	const paramsToSign = {
		folder,
		timestamp,
		...(body.upload_preset ? { upload_preset: body.upload_preset } : {}),
	};

	try {
		const signature = await generateCloudinarySignature(paramsToSign, env.CLOUDINARY_API_SECRET);
		return secureRes(
			JSON.stringify({
				success: true,
				signature,
				timestamp,
				folder,
				cloudName: env.CLOUDINARY_CLOUD_NAME,
				apiKey: env.CLOUDINARY_API_KEY,
			}),
			{ headers: { 'Content-Type': 'application/json' } },
		);
	} catch (e) {
		return secureRes(JSON.stringify({ success: false, error: e.message }), {
			status: 500,
			headers: { 'Content-Type': 'application/json' },
		});
	}
}

async function handleCreatorAssetUpload(user, request, env, secureRes) {
	let formData;
	try {
		formData = await request.formData();
	} catch (_) {
		return secureRes(JSON.stringify({ error: 'Expected multipart/form-data' }), { status: 400, headers: { 'Content-Type': 'application/json' } });
	}

	const file = formData.get('file');
	const formId = formData.get('form_id') || 'general';
	const assetType = formData.get('asset_type') || 'field_image';

	if (!file || typeof file === 'string') {
		return secureRes(JSON.stringify({ error: 'No file provided' }), { status: 400, headers: { 'Content-Type': 'application/json' } });
	}

	const limits = await resolveUserLimits(user.id, user.plan, env);
	if (file.size > limits.max_file_size_bytes) {
		return secureRes(JSON.stringify({
			success: false,
			code: 'FILE_TOO_LARGE',
			error: `File size exceeds the plan limit of ${Math.round(limits.max_file_size_bytes / (1024 * 1024))}MB.`,
		}), { status: 413, headers: { 'Content-Type': 'application/json' } });
	}

	const mimeType = file.type || 'application/octet-stream';
	const filename = file.name || 'upload';
	const fileBytes = await file.arrayBuffer();

	// 1. Cloudinary permitted?
	if (isCloudinaryAllowed(user)) {
		try {
			const cRes = await uploadToCloudinary(fileBytes, filename, mimeType, `zeon_forms/${user.username || 'admin'}`, env);
			const assetId = crypto.randomUUID();
			const now = Date.now();

			await env.DB.prepare(`
				INSERT INTO form_assets (
					id, form_id, owner_user_id, storage_provider, cloudinary_public_id, cloudinary_url,
					filename, mime_type, size_bytes, asset_type, created_at
				) VALUES (?, ?, ?, 'cloudinary', ?, ?, ?, ?, ?, ?, ?)
			`).bind(assetId, formId, user.id, cRes.public_id, cRes.secure_url, filename, mimeType, file.size, assetType, now).run();

			return secureRes(JSON.stringify({
				success: true,
				assetId,
				url: `/api/assets/${assetId}`,
				secure_url: cRes.secure_url,
			}), { headers: { 'Content-Type': 'application/json' } });
		} catch (err) {
			console.error('Cloudinary creator upload error:', err);
			return secureRes(JSON.stringify({ error: 'Cloudinary upload failed: ' + err.message }), { status: 502, headers: { 'Content-Type': 'application/json' } });
		}
	}

	// 2. Google Drive connected?
	if (user.storage_provider === 'google_drive' && user.drive_refresh_token_encrypted) {
		try {
			const accessToken = await getValidDriveAccessToken(user, env);
			let formName = null;
			if (formId && formId !== 'general') {
				try {
					const fRow = await env.DB.prepare('SELECT name FROM forms WHERE id = ? OR slug = ?').bind(formId, formId).first();
					if (fRow?.name) formName = fRow.name;
				} catch (_) {
					// Fallback to formId folder label
				}
			}
			const { assetsFolderId } = await ensureFormDriveFolders(accessToken, user, formId, formName, env);
			const driveRes = await uploadFileToDrive(accessToken, assetsFolderId, filename, mimeType, fileBytes);

			const assetId = crypto.randomUUID();
			const now = Date.now();

			await env.DB.prepare(`
				INSERT INTO form_assets (
					id, form_id, owner_user_id, storage_provider, drive_file_id,
					filename, mime_type, size_bytes, asset_type, created_at
				) VALUES (?, ?, ?, 'google_drive', ?, ?, ?, ?, ?, ?)
			`).bind(assetId, formId, user.id, driveRes.id, filename, mimeType, file.size, assetType, now).run();

			return secureRes(JSON.stringify({
				success: true,
				assetId,
				storageProvider: 'google_drive',
				url: `/api/assets/${assetId}`,
			}), { headers: { 'Content-Type': 'application/json' } });
		} catch (err) {
			console.error('Google Drive creator upload error:', err);
			const isExpired = err.code === 'DRIVE_PERMISSION_EXPIRED' || err.code === 'DRIVE_RECONNECT_REQUIRED' || err.message?.includes('invalid_grant') || err.message?.includes('expired or revoked');
			return secureRes(JSON.stringify({
				error: isExpired ? 'DRIVE_RECONNECT_REQUIRED' : 'STORAGE_ERROR',
				message: err.message,
			}), { status: isExpired ? 400 : 502, headers: { 'Content-Type': 'application/json' } });
		}
	}

	// 3. Not connected
	return secureRes(
		JSON.stringify({
			error: 'DRIVE_NOT_CONNECTED',
			message: 'Connect Google Drive to use images, file uploads, form banners and response attachments. Files will be stored in your own Drive and will not consume platform storage.',
		}),
		{ status: 400, headers: { 'Content-Type': 'application/json' } },
	);
}

async function handlePublicFormUpload(slug, request, env, secureRes) {
	const ip = request.headers.get('cf-connecting-ip') || 'unknown';
	const isAllowed = await checkKvRateLimit(env.LIMITER, `upload:${ip}:${slug}`, 20, 60);
	if (!isAllowed) {
		return secureRes(JSON.stringify({ success: false, code: 'RATE_LIMIT_EXCEEDED', message: 'Too Many Requests' }), {
			status: 429,
			headers: { 'Content-Type': 'application/json' },
		});
	}

	const form = await env.DB.prepare('SELECT id, name, status, created_by FROM forms WHERE slug = ? OR id = ?').bind(slug, slug).first();
	if (!form) {
		return secureRes(JSON.stringify({ error: 'Form not found' }), { status: 404, headers: { 'Content-Type': 'application/json' } });
	}
	if (form.status !== 'open') {
		return secureRes(JSON.stringify({ error: 'Form is closed' }), { status: 403, headers: { 'Content-Type': 'application/json' } });
	}

	let ownerUser = null;
	let ownerPlan = 'free';
	if (form.created_by && form.created_by !== 'superadmin') {
		ownerUser = await env.DB.prepare(`
			SELECT id, username, role, plan, storage_provider, drive_status, drive_refresh_token_encrypted, drive_root_folder_id
			FROM admin_users WHERE username = ? OR id = ?
		`).bind(form.created_by, form.created_by).first();
		if (ownerUser) ownerPlan = ownerUser.plan || 'free';
	} else if (form.created_by === 'superadmin') {
		ownerPlan = 'admin';
		ownerUser = { id: 'superadmin', username: 'superadmin', role: 'superadmin', plan: 'admin', storage_provider: 'cloudinary' };
	}

	const ownerLimits = await resolveUserLimits(ownerUser?.id, ownerPlan, env);

	let formData;
	try {
		formData = await request.formData();
	} catch (_) {
		return secureRes(JSON.stringify({ error: 'Expected multipart/form-data' }), { status: 400, headers: { 'Content-Type': 'application/json' } });
	}

	const file = formData.get('file');
	if (!file || typeof file === 'string') {
		return secureRes(JSON.stringify({ error: 'No file provided' }), { status: 400, headers: { 'Content-Type': 'application/json' } });
	}

	if (file.size > ownerLimits.max_file_size_bytes) {
		return secureRes(JSON.stringify({
			error: `File size exceeds the limit of ${Math.round(ownerLimits.max_file_size_bytes / (1024 * 1024))}MB.`,
		}), { status: 413, headers: { 'Content-Type': 'application/json' } });
	}

	const mimeType = file.type || 'application/octet-stream';
	const filename = file.name || 'attachment';

	const blockedMimes = ['application/x-msdownload', 'application/x-sh', 'application/x-php', 'text/javascript', 'application/javascript'];
	if (blockedMimes.includes(mimeType.toLowerCase()) || filename.match(/\.(exe|bat|cmd|sh|php|cgi|pl|js|vbs)$/i)) {
		return secureRes(JSON.stringify({ error: 'Executable file types are not permitted.' }), { status: 400, headers: { 'Content-Type': 'application/json' } });
	}

	const fileBytes = await file.arrayBuffer();
	const assetId = crypto.randomUUID();
	const now = Date.now();

	// Owner uses Cloudinary
	if (ownerUser && (ownerUser.role === 'superadmin' || (ownerUser.role === 'admin' && ownerUser.storage_provider === 'cloudinary'))) {
		try {
			const cRes = await uploadToCloudinary(fileBytes, filename, mimeType, `zeon_forms/responses/${form.id}`, env);
			await env.DB.prepare(`
				INSERT INTO form_assets (
					id, form_id, owner_user_id, storage_provider, cloudinary_public_id, cloudinary_url,
					filename, mime_type, size_bytes, asset_type, created_at
				) VALUES (?, ?, ?, 'cloudinary', ?, ?, ?, ?, ?, 'response_attachment', ?)
			`).bind(assetId, form.id, ownerUser.id, cRes.public_id, cRes.secure_url, filename, mimeType, file.size, now).run();

			return secureRes(JSON.stringify({
				success: true,
				assetId,
				url: `/api/assets/${assetId}`,
				filename,
			}), { headers: { 'Content-Type': 'application/json' } });
		} catch (err) {
			console.error('Public upload to Cloudinary failed:', err);
			return secureRes(JSON.stringify({
				error: 'STORAGE_UNAVAILABLE',
				message: 'The form storage is currently unavailable. Please try again later.',
			}), { status: 503, headers: { 'Content-Type': 'application/json' } });
		}
	}

	// Owner uses Google Drive
	if (ownerUser && ownerUser.storage_provider === 'google_drive' && ownerUser.drive_refresh_token_encrypted) {
		try {
			const accessToken = await getValidDriveAccessToken(ownerUser, env);
			const { responsesFolderId } = await ensureFormDriveFolders(accessToken, ownerUser, form.id, form.name, env);
			const driveRes = await uploadFileToDrive(accessToken, responsesFolderId, filename, mimeType, fileBytes);

			await env.DB.prepare(`
				INSERT INTO form_assets (
					id, form_id, owner_user_id, storage_provider, drive_file_id,
					filename, mime_type, size_bytes, asset_type, created_at
				) VALUES (?, ?, ?, 'google_drive', ?, ?, ?, ?, 'response_attachment', ?)
			`).bind(assetId, form.id, ownerUser.id, driveRes.id, filename, mimeType, file.size, now).run();

			return secureRes(JSON.stringify({
				success: true,
				assetId,
				storageProvider: 'google_drive',
				url: `/api/assets/${assetId}`,
				filename,
			}), { headers: { 'Content-Type': 'application/json' } });
		} catch (err) {
			console.error('Public upload to Google Drive failed:', err);
			return secureRes(JSON.stringify({
				error: 'STORAGE_UNAVAILABLE',
				message: 'The form owner\'s storage is temporarily unavailable. Please notify the form owner.',
			}), { status: 503, headers: { 'Content-Type': 'application/json' } });
		}
	}

	// Form owner has no storage configured
	return secureRes(JSON.stringify({
		error: 'STORAGE_UNAVAILABLE',
		message: 'The form owner has not configured file storage. Uploads are disabled for this form.',
	}), { status: 503, headers: { 'Content-Type': 'application/json' } });
}

async function serveAsset(assetId, request, env, secureRes) {
	const asset = await env.DB.prepare('SELECT * FROM form_assets WHERE id = ?').bind(assetId).first();
	if (!asset) {
		return secureRes(JSON.stringify({ error: 'Asset not found' }), { status: 404, headers: { 'Content-Type': 'application/json' } });
	}

	const form = await env.DB.prepare('SELECT id, status, created_by FROM forms WHERE id = ?').bind(asset.form_id).first();

	const isAttachment = asset.asset_type === 'response_attachment';
	const isFormOpen = form && form.status === 'open';

	if (isAttachment || !isFormOpen) {
		const user = await isAuthenticated(request, env);
		if (!user) {
			return secureRes(JSON.stringify({ error: 'Unauthorized' }), { status: 401, headers: { 'Content-Type': 'application/json' } });
		}
		const isOwner = isSuperAdmin(user) || (form && form.created_by === user.username) || asset.owner_user_id === user.id;
		if (!isOwner) {
			return secureRes(JSON.stringify({ error: 'Forbidden' }), { status: 403, headers: { 'Content-Type': 'application/json' } });
		}
	}

	const safeMimes = ['image/png', 'image/jpeg', 'image/jpg', 'image/webp', 'image/gif'];
	const isSafeInline = safeMimes.includes((asset.mime_type || '').toLowerCase());
	const disposition = isSafeInline ? 'inline' : `attachment; filename="${encodeURIComponent(asset.filename || 'download')}"`;

	// 1. Cloudinary Asset
	if (asset.storage_provider === 'cloudinary' || asset.storage_provider === 'legacy_cloudinary') {
		if (asset.cloudinary_url) {
			return Response.redirect(asset.cloudinary_url, 302);
		}
	}

	// 2. Google Drive Asset
	if (asset.storage_provider === 'google_drive' && asset.drive_file_id) {
		let ownerUser = null;
		if (asset.owner_user_id) {
			ownerUser = await env.DB.prepare(`
				SELECT id, username, role, storage_provider, drive_status, drive_refresh_token_encrypted, drive_root_folder_id
				FROM admin_users WHERE id = ?
			`).bind(asset.owner_user_id).first();
		}

		if (!ownerUser && form && form.created_by) {
			ownerUser = await env.DB.prepare(`
				SELECT id, username, role, storage_provider, drive_status, drive_refresh_token_encrypted, drive_root_folder_id
				FROM admin_users WHERE username = ?
			`).bind(form.created_by).first();
		}

		if (!ownerUser || !ownerUser.drive_refresh_token_encrypted) {
			return secureRes(JSON.stringify({ error: 'Asset storage unavailable' }), { status: 503, headers: { 'Content-Type': 'application/json' } });
		}

		try {
			const accessToken = await getValidDriveAccessToken(ownerUser, env);
			const driveFile = await fetchFileFromDrive(accessToken, asset.drive_file_id);

			const headers = new Headers();
			headers.set('Content-Type', asset.mime_type || 'application/octet-stream');
			headers.set('Content-Disposition', disposition);
			headers.set('X-Content-Type-Options', 'nosniff');
			const origin = request.headers.get('Origin');
			if (origin) {
				headers.set('Access-Control-Allow-Origin', origin);
				headers.set('Access-Control-Allow-Credentials', 'true');
			} else {
				headers.set('Access-Control-Allow-Origin', '*');
			}
			headers.set('Vary', 'Origin');

			return new Response(driveFile.stream, { status: 200, headers });
		} catch (err) {
			console.error('serveAsset Google Drive stream error:', err);
			return secureRes(JSON.stringify({ error: 'Failed to retrieve asset from storage' }), { status: 502, headers: { 'Content-Type': 'application/json' } });
		}
	}

	return secureRes(JSON.stringify({ error: 'Asset storage not configured' }), { status: 404, headers: { 'Content-Type': 'application/json' } });
}

async function handleMigrateLegacyAssets(user, request, env, secureRes) {
	if (user.storage_provider !== 'google_drive' || !user.drive_refresh_token_encrypted) {
		return secureRes(JSON.stringify({ error: 'Connect Google Drive first before migrating legacy assets.' }), { status: 400, headers: { 'Content-Type': 'application/json' } });
	}

	const accessToken = await getValidDriveAccessToken(user, env);
	const forms = await env.DB.prepare('SELECT id, name, design, config FROM forms WHERE created_by = ?').bind(user.username).all();

	let migratedCount = 0;

	for (const f of (forms.results || [])) {
		let design = {};
		let config = [];
		let changed = false;

		try { design = JSON.parse(f.design || '{}'); } catch (_) {}
		try { config = JSON.parse(f.config || '[]'); } catch (_) {}

		const { assetsFolderId } = await ensureFormDriveFolders(accessToken, user, f.id, f.name, env);

		async function migrateUrl(url, assetType) {
			if (!url || typeof url !== 'string' || !url.includes('cloudinary.com')) return url;
			try {
				const imgRes = await fetch(url);
				if (!imgRes.ok) return url;
				const bytes = await imgRes.arrayBuffer();
				const mime = imgRes.headers.get('content-type') || 'image/png';
				const filename = `legacy_${assetType}_${crypto.randomUUID().slice(0, 8)}.png`;

				const driveRes = await uploadFileToDrive(accessToken, assetsFolderId, filename, mime, bytes);
				const assetId = crypto.randomUUID();
				const now = Date.now();

				await env.DB.prepare(`
					INSERT INTO form_assets (
						id, form_id, owner_user_id, storage_provider, drive_file_id,
						cloudinary_url, filename, mime_type, size_bytes, asset_type, created_at
					) VALUES (?, ?, ?, 'google_drive', ?, ?, ?, ?, ?, ?, ?)
				`).bind(assetId, f.id, user.id, driveRes.id, url, filename, mime, bytes.byteLength, assetType, now).run();

				migratedCount++;
				changed = true;
				return `/api/assets/${assetId}`;
			} catch (e) {
				console.warn('Migration failed for asset:', url, e.message);
				return url;
			}
		}

		if (design.banner) design.banner = await migrateUrl(design.banner, 'banner');
		if (design.logoLight) design.logoLight = await migrateUrl(design.logoLight, 'logo');
		if (design.logoDark) design.logoDark = await migrateUrl(design.logoDark, 'logo');

		for (const field of config) {
			if (field.mediaUrl) field.mediaUrl = await migrateUrl(field.mediaUrl, 'field_image');
		}

		if (changed) {
			await env.DB.prepare('UPDATE forms SET design = ?, config = ?, updated_at = ? WHERE id = ?')
				.bind(JSON.stringify(design), JSON.stringify(config), Date.now(), f.id)
				.run();
		}
	}

	return secureRes(JSON.stringify({ success: true, migrated_count: migratedCount }), { headers: { 'Content-Type': 'application/json' } });
}

// ==========================================
// SUBMISSIONS & RESPONSE LIMITS
// ==========================================

async function submitResponse(slug, request, env, secureRes) {
	const now = Date.now();

	// 1. Idempotency Check (Header)
	const headerIdempotencyKey =
		request.headers.get('Idempotency-Key') ||
		request.headers.get('X-Idempotency-Key') ||
		null;

	if (headerIdempotencyKey) {
		const cached = await env.DB.prepare(
			'SELECT response_data FROM submission_idempotency WHERE idempotency_key = ?'
		).bind(headerIdempotencyKey).first();

		if (cached && cached.response_data) {
			return secureRes(cached.response_data, {
				headers: { 'Content-Type': 'application/json' },
			});
		}
	}

	const form = await env.DB.prepare('SELECT id, status, design, config, created_by FROM forms WHERE slug = ? OR id = ?').bind(slug, slug).first();

	if (!form) {
		return secureRes(JSON.stringify({ error: 'Form not found' }), {
			status: 404,
			headers: { 'Content-Type': 'application/json' },
		});
	}

	if (form.status !== 'open') {
		return secureRes(JSON.stringify({ error: 'Form is closed' }), {
			status: 403,
			headers: { 'Content-Type': 'application/json' },
		});
	}

	// Resolve form owner's tier limits & storage provider
	let ownerPlan = 'free';
	let ownerId = null;
	let ownerUser = null;
	if (form.created_by && form.created_by !== 'superadmin') {
		ownerUser = await env.DB.prepare(`
			SELECT id, username, role, plan, storage_provider, drive_status, drive_refresh_token_encrypted, drive_root_folder_id
			FROM admin_users WHERE username = ? OR id = ?
		`).bind(form.created_by, form.created_by).first();
		if (ownerUser) {
			ownerPlan = ownerUser.plan || 'free';
			ownerId = ownerUser.id;
		}
	} else if (form.created_by === 'superadmin') {
		ownerPlan = 'admin';
		ownerUser = { id: 'superadmin', username: 'superadmin', role: 'superadmin', plan: 'admin', storage_provider: 'cloudinary' };
	}
	const ownerLimits = await resolveUserLimits(ownerId, ownerPlan, env);

	// Validate JSON body with owner limits max size
	const body = await parseAndValidate(request, null, ownerLimits.max_response_json_bytes);

	// 1b. Idempotency Check (Body)
	const effectiveIdempotencyKey = headerIdempotencyKey || body._idempotency_key || null;
	if (body._idempotency_key !== undefined) delete body._idempotency_key;

	if (effectiveIdempotencyKey && !headerIdempotencyKey) {
		const cached = await env.DB.prepare(
			'SELECT response_data FROM submission_idempotency WHERE idempotency_key = ?'
		).bind(effectiveIdempotencyKey).first();

		if (cached && cached.response_data) {
			return secureRes(cached.response_data, {
				headers: { 'Content-Type': 'application/json' },
			});
		}
	}

	// Form Owner Google Drive validation: If owner requires Drive, ensure it's healthy
	const isDriveOwner = ownerUser && ownerUser.storage_provider === 'google_drive';
	if (isDriveOwner && (!ownerUser.drive_refresh_token_encrypted || ownerUser.drive_status === 'permission_expired')) {
		return secureRes(
			JSON.stringify({
				success: false,
				code: 'STORAGE_UNAVAILABLE',
				error: 'The form owner\'s storage is temporarily unavailable. Please notify the form owner to reconnect Google Drive.',
				message: 'The form owner\'s storage is temporarily unavailable. Please notify the form owner to reconnect Google Drive.',
			}),
			{ status: 503, headers: { 'Content-Type': 'application/json' } }
		);
	}

	// Clean out internal browser identifiers from response data
	const browserIdFromBody = body._browser_identifier || body.browser_identifier;
	if (body._browser_identifier !== undefined) delete body._browser_identifier;
	if (body.browser_identifier !== undefined) delete body.browser_identifier;

	// Validate Form Fields dynamic schema
	try {
		const config = JSON.parse(form.config || '[]');
		const dynamicSchema = createSubmissionSchema(config);
		await validate(dynamicSchema, body);
	} catch (err) {
		return secureRes(JSON.stringify({ error: err.message }), {
			status: 400,
			headers: { 'Content-Type': 'application/json' },
		});
	}

	const design = JSON.parse(form.design || '{}');

	// Closing Date Check
	if (design.closingDate) {
		const closingTime = new Date(design.closingDate).getTime();
		if (now > closingTime) {
			return secureRes(JSON.stringify({ error: 'This form has closed and is no longer accepting responses.' }), {
				status: 403,
				headers: { 'Content-Type': 'application/json' },
			});
		}
	}

	// Form author custom response limit
	if (design.responseLimit && parseInt(design.responseLimit, 10) > 0) {
		const countRow = await env.DB.prepare('SELECT COUNT(*) as count FROM responses WHERE form_slug = ?').bind(slug).first();
		if ((countRow?.count || 0) >= parseInt(design.responseLimit, 10)) {
			return secureRes(
				JSON.stringify({
					success: false,
					code: 'FORM_LIMIT_REACHED',
					error: 'Response limit reached',
					message: 'This form has reached its response limit and is no longer accepting responses.',
					limit: parseInt(design.responseLimit, 10),
					usage: countRow?.count || 0,
					resource: 'responses',
				}),
				{
					status: 403,
					headers: { 'Content-Type': 'application/json' },
				},
			);
		}
	}

	// Server-enforced Responses per Form Quota
	const formRespCountRow = await env.DB.prepare('SELECT COUNT(*) as count FROM responses WHERE form_slug = ?').bind(slug).first();
	const formRespCount = formRespCountRow?.count || 0;
	if (formRespCount >= ownerLimits.max_responses_per_form) {
		return secureRes(
			JSON.stringify({
				success: false,
				code: 'PLAN_LIMIT_REACHED',
				message: `This form has reached its plan limit of ${ownerLimits.max_responses_per_form} responses.`,
				limit: ownerLimits.max_responses_per_form,
				usage: formRespCount,
				resource: 'responses_per_form',
			}),
			{ status: 403, headers: { 'Content-Type': 'application/json' } },
		);
	}

	// Server-enforced Total Responses per Account Quota
	if (form.created_by) {
		const totalRow = await env.DB.prepare(
			'SELECT COUNT(*) as count FROM responses r JOIN forms f ON r.form_slug = f.slug WHERE f.created_by = ?',
		)
			.bind(form.created_by)
			.first();
		const totalRespCount = totalRow?.count || 0;
		if (totalRespCount >= ownerLimits.max_total_responses) {
			return secureRes(
				JSON.stringify({
					success: false,
					code: 'PLAN_LIMIT_REACHED',
					message: `The form creator has reached their plan limit of ${ownerLimits.max_total_responses} total responses.`,
					limit: ownerLimits.max_total_responses,
					usage: totalRespCount,
					resource: 'total_responses',
				}),
				{ status: 403, headers: { 'Content-Type': 'application/json' } },
			);
		}
	}

	// Offload response payload to Form Owner's Google Drive if enabled
	let driveFileId = null;
	let contentHash = null;

	if (isDriveOwner) {
		try {
			const accessToken = await getValidDriveAccessToken(ownerUser, env);
			const contentStr = JSON.stringify(body);
			const enc = new TextEncoder();
			const hashBuf = await crypto.subtle.digest('SHA-256', enc.encode(contentStr));
			contentHash = Array.from(new Uint8Array(hashBuf)).map((b) => b.toString(16).padStart(2, '0')).join('');

			driveFileId = await saveResponsePayloadToDrive(accessToken, ownerUser, form.id, now, body, [], form.name || null, env);
		} catch (driveErr) {
			console.error('[DRIVE_SUBMISSION_ERROR]', driveErr.code || driveErr.message);
			return secureRes(
				JSON.stringify({
					success: false,
					code: 'STORAGE_UNAVAILABLE',
					error: 'The form owner\'s storage is temporarily unavailable. Please notify the form owner.',
					message: 'The form owner\'s storage is temporarily unavailable. Please notify the form owner.',
				}),
				{ status: 503, headers: { 'Content-Type': 'application/json' } },
			);
		}
	}

	// Multiple-Response Protection Enforcement
	const isMultipleAllowed = design.allowMultipleResponses !== false;

	if (!isMultipleAllowed) {
		const protectionMode = design.multipleResponseProtection || 'standard';
		let identifier = '';
		if (protectionMode === 'google') {
			const rToken = request.headers.get('X-Respondent-Google-Token') || body?._google_token || '';
			if (!rToken || !env.JWT_SECRET) {
				return secureRes(JSON.stringify({ error: 'GOOGLE_VERIFICATION_REQUIRED', message: 'Please verify your Google account before submitting this form.' }), {
					status: 401,
					headers: { 'Content-Type': 'application/json' },
				});
			}
			const verified = await verifyToken(rToken, env.JWT_SECRET);
			if (!verified || verified.role !== 'respondent' || !verified.email || (verified.slug !== form.slug && verified.slug !== slug)) {
				return secureRes(JSON.stringify({ error: 'GOOGLE_VERIFICATION_REQUIRED', message: 'Invalid or expired Google verification. Please verify again.' }), {
					status: 401,
					headers: { 'Content-Type': 'application/json' },
				});
			}
			identifier = String(verified.email).trim().toLowerCase();
		} else if (protectionMode === 'unique_field') {
			let parsedFields = [];
			try {
				parsedFields = Array.isArray(form.config) ? form.config : JSON.parse(form.config || '[]');
			} catch (_) {
				parsedFields = [];
			}
			const uniqueFieldId = design.uniqueFieldId;
			const targetField = parsedFields.find((f) => f.id === uniqueFieldId);
			const rawVal = targetField
				? (body?.[targetField.label] ?? body?.[targetField.id] ?? '')
				: (body?.[uniqueFieldId] ?? '');
			identifier = String(rawVal || '').trim().toLowerCase();
			if (!identifier) {
				const fieldName = targetField?.label || 'required unique field';
				return secureRes(JSON.stringify({ error: `Please fill in "${fieldName}" to verify uniqueness.` }), {
					status: 400,
					headers: { 'Content-Type': 'application/json' },
				});
			}
		} else {
			// Standard browser-based check (does NOT block shared campus/office Wi-Fi IPs)
			const rawBid = request.headers.get('X-Browser-Identifier') || request.headers.get('X-Device-Fingerprint') || browserIdFromBody || '';
			identifier = (typeof rawBid === 'string' ? rawBid : '').trim();
			if (!identifier) {
				return secureRes(JSON.stringify({ error: 'Browser identifier is required for standard protection.' }), {
					status: 400,
					headers: { 'Content-Type': 'application/json' },
				});
			}
		}

		const secret = env.RESPONSE_IDENTITY_SECRET || env.JWT_SECRET;
		if (!secret) {
			throw new Error('Server misconfiguration: RESPONSE_IDENTITY_SECRET or JWT_SECRET is required.');
		}
		const identityHash = await computeIdentityHash(secret, form.id, protectionMode, identifier);

		const existingIdentity = await env.DB.prepare(
			'SELECT id FROM response_identities WHERE form_id = ? AND protection_mode = ? AND identity_hash = ?',
		)
			.bind(form.id, protectionMode, identityHash)
			.first();

		if (existingIdentity) {
			const dupMsg = protectionMode === 'google'
				? 'A response has already been submitted with this Google account.'
				: protectionMode === 'unique_field'
					? 'A response has already been submitted with this value.'
					: 'A response has already been submitted using this browser.';
			return secureRes(
				JSON.stringify({
					error: 'ALREADY_SUBMITTED',
					message: dupMsg,
				}),
				{
					status: 409,
					headers: { 'Content-Type': 'application/json' },
				},
			);
		}

		// Atomic insert of response and identity
		const statements = [
			env.DB.prepare(`
				INSERT INTO responses (
					form_slug, form_id, data, submitted_at, storage_provider, drive_file_id, content_hash
				) VALUES (?, ?, ?, ?, ?, ?, ?)
			`).bind(slug, form.id, JSON.stringify(body), now, isDriveOwner ? 'google_drive' : 'd1', driveFileId, contentHash),

			env.DB.prepare(`
				INSERT INTO response_identities (
					form_id, response_id, protection_mode, identity_hash, created_at
				) VALUES (?, last_insert_rowid(), ?, ?, ?)
			`).bind(form.id, protectionMode, identityHash, now),
		];

		try {
			await env.DB.batch(statements);
		} catch (dbErr) {
			const errMsg = dbErr?.message || String(dbErr);
			const isUniqueViolation = errMsg.includes('UNIQUE constraint failed') || errMsg.includes('SQLITE_CONSTRAINT_UNIQUE');
			const isIdentityConstraint = errMsg.includes('response_identities') || errMsg.includes('identity_hash');

			if (isUniqueViolation && isIdentityConstraint) {
				return secureRes(
					JSON.stringify({
						error: 'ALREADY_SUBMITTED',
						message: 'A response has already been submitted using this browser or network.',
					}),
					{
						status: 409,
						headers: { 'Content-Type': 'application/json' },
					},
				);
			}

			console.error('[SUBMISSION_DB_ERROR]', { errorName: dbErr?.name, message: errMsg });
			return secureRes(JSON.stringify({ error: 'Internal server error' }), {
				status: 500,
				headers: { 'Content-Type': 'application/json' },
			});
		}

		if (env.LIMITER) {
			const ip = request.headers.get('cf-connecting-ip') || 'unknown';
			const fingerprint = request.headers.get('X-Device-Fingerprint');
			await env.LIMITER.put(`submitted:${slug}:${ip}`, 'true', { expirationTtl: 2592000 });
			if (fingerprint) {
				await env.LIMITER.put(`submitted:${slug}:fp:${fingerprint}`, 'true', { expirationTtl: 2592000 });
			}
		}
	} else {
		// Multiple responses allowed: Insert response directly
		try {
			await env.DB.prepare(`
				INSERT INTO responses (
					form_slug, form_id, data, submitted_at, storage_provider, drive_file_id, content_hash
				) VALUES (?, ?, ?, ?, ?, ?, ?)
			`).bind(slug, form.id, JSON.stringify(body), now, isDriveOwner ? 'google_drive' : 'd1', driveFileId, contentHash).run();
		} catch (dbErr) {
			console.error('[SUBMISSION_DB_ERROR]', dbErr);
			return secureRes(JSON.stringify({ error: 'Internal server error' }), {
				status: 500,
				headers: { 'Content-Type': 'application/json' },
			});
		}
	}

	const responseJson = JSON.stringify({ status: 'success' });

	// Store Idempotency Record
	if (effectiveIdempotencyKey) {
		try {
			await env.DB.prepare(
				'INSERT OR REPLACE INTO submission_idempotency (idempotency_key, form_id, response_data, created_at) VALUES (?, ?, ?, ?)'
			).bind(effectiveIdempotencyKey, form.id, responseJson, now).run();
		} catch (idemErr) {
			console.warn('Failed to cache idempotency key:', idemErr.message);
		}
	}

	return secureRes(responseJson, {
		headers: { 'Content-Type': 'application/json' },
	});
}

async function getResponses(slug, env, secureRes, user) {
	if (!(await isFormOwner(slug, env, user))) {
		return secureRes(JSON.stringify({ error: 'Forbidden' }), { status: 403, headers: { 'Content-Type': 'application/json' } });
	}

	const { results } = await env.DB.prepare('SELECT * FROM responses WHERE form_slug = ? ORDER BY submitted_at DESC').bind(slug).all();

	// If owner has Drive storage, get access token to fetch Drive payloads if offloaded
	let accessToken = null;
	if (user.storage_provider === 'google_drive' && user.drive_refresh_token_encrypted) {
		try {
			accessToken = await getValidDriveAccessToken(user, env);
		} catch (_) {}
	}

	const out = [];
	for (const r of (results || [])) {
		let responseData = {};
		if (r.drive_file_id && accessToken) {
			try {
				const driveFile = await fetchFileFromDrive(accessToken, r.drive_file_id);
				const driveJson = JSON.parse(await driveFile.text());
				responseData = driveJson.data || {};
			} catch (_) {
				responseData = JSON.parse(r.data || '{}');
			}
		} else {
			responseData = JSON.parse(r.data || '{}');
		}
		out.push({ ...r, data: responseData });
	}

	return secureRes(JSON.stringify(out), { headers: { 'Content-Type': 'application/json' } });
}

async function clearResponses(slug, env, secureRes, user) {
	if (!(await isFormOwner(slug, env, user))) {
		return secureRes(JSON.stringify({ error: 'Forbidden' }), { status: 403, headers: { 'Content-Type': 'application/json' } });
	}
	await env.DB.prepare('DELETE FROM responses WHERE form_slug = ?').bind(slug).run();
	return secureRes(JSON.stringify({ success: true }), { headers: { 'Content-Type': 'application/json' } });
}

async function bulkDeleteResponses(slug, ids, env, secureRes, user) {
	if (!(await isFormOwner(slug, env, user))) {
		return secureRes(JSON.stringify({ error: 'Forbidden' }), { status: 403, headers: { 'Content-Type': 'application/json' } });
	}
	const validIds = ids.map((id) => parseInt(id, 10)).filter((id) => !isNaN(id) && id > 0);
	if (validIds.length === 0) {
		return secureRes(JSON.stringify({ error: 'No valid response IDs provided' }), {
			status: 400,
			headers: { 'Content-Type': 'application/json' },
		});
	}

	const statements = [];
	for (const id of validIds) {
		statements.push(env.DB.prepare('DELETE FROM responses WHERE id = ? AND form_slug = ?').bind(id, slug));
		statements.push(env.DB.prepare('DELETE FROM response_identities WHERE response_id = ?').bind(id));
	}

	if (statements.length > 0) {
		await env.DB.batch(statements);
	}

	return secureRes(JSON.stringify({ success: true, count: validIds.length }), { headers: { 'Content-Type': 'application/json' } });
}

async function deleteResponse(id, env, secureRes, user) {
	if (!(await isResponseOwner(id, env, user))) {
		return secureRes(JSON.stringify({ error: 'Forbidden' }), { status: 403, headers: { 'Content-Type': 'application/json' } });
	}
	await env.DB.prepare('DELETE FROM responses WHERE id = ?').bind(id).run();
	return secureRes(JSON.stringify({ success: true }), { headers: { 'Content-Type': 'application/json' } });
}

async function updateResponseData(id, requestData, env, secureRes, user) {
	if (!(await isResponseOwner(id, env, user))) {
		return secureRes(JSON.stringify({ error: 'Forbidden' }), { status: 403, headers: { 'Content-Type': 'application/json' } });
	}
	if (!requestData || !requestData.data) {
		return secureRes(JSON.stringify({ error: 'Invalid data format' }), { status: 400, headers: { 'Content-Type': 'application/json' } });
	}
	await env.DB.prepare('UPDATE responses SET data = ? WHERE id = ?').bind(JSON.stringify(requestData.data), id).run();
	return secureRes(JSON.stringify({ success: true }), { headers: { 'Content-Type': 'application/json' } });
}

async function getFormStats(id, env, secureRes) {
	const countRow = await env.DB.prepare('SELECT COUNT(*) as count FROM responses WHERE form_slug = ?').bind(id).first();
	return secureRes(JSON.stringify({ count: countRow?.count || 0 }), {
		headers: { 'Content-Type': 'application/json' },
	});
}
