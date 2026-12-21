import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/index.js';
import { signToken } from '../src/auth.js';
import { encryptToken } from '../src/crypto.js';

// --- IN-MEMORY D1 MOCK ---
function createMockD1() {
	const tables = {
		admin_users: [],
		forms: [],
		responses: [],
		form_assets: [],
		submission_idempotency: []
	};

	return {
		_tables: tables,
		prepare(sql) {
			let boundParams = [];
			const statement = {
				bind(...params) {
					boundParams = params;
					return statement;
				},
				async first(col) {
					const res = await statement.all();
					if (!res.results || res.results.length === 0) return null;
					return col ? res.results[0][col] : res.results[0];
				},
				async all() {
					const trimmed = sql.trim().toUpperCase();
					if (trimmed.startsWith('SELECT')) {
						if (sql.includes('FROM admin_users')) {
							if (sql.includes('WHERE username = ? OR id = ?')) {
								const param = boundParams[0];
								const row = tables.admin_users.find(u => u.username === param || String(u.id) === String(param));
								return { results: row ? [row] : [] };
							}
							if (sql.includes('WHERE id = ?')) {
								const id = boundParams[0];
								const row = tables.admin_users.find(u => String(u.id) === String(id));
								return { results: row ? [row] : [] };
							}
							if (sql.includes('WHERE username = ?')) {
								const uName = boundParams[0];
								const row = tables.admin_users.find(u => u.username === uName);
								return { results: row ? [row] : [] };
							}
							if (sql.includes('COUNT(*)')) {
								return { results: [{ count: tables.admin_users.length }] };
							}
							return { results: tables.admin_users };
						}
						if (sql.includes('FROM forms')) {
							if (sql.includes('WHERE slug = ? OR id = ?') || sql.includes('WHERE public_slug = ? OR id = ?')) {
								const s = boundParams[0];
								const row = tables.forms.find(f => f.slug === s || f.public_slug === s || String(f.id) === String(s));
								return { results: row ? [row] : [] };
							}
							if (sql.includes('WHERE id = ?')) {
								const id = boundParams[0];
								const row = tables.forms.find(f => String(f.id) === String(id));
								return { results: row ? [row] : [] };
							}
							if (sql.includes('WHERE slug = ?') || sql.includes('WHERE public_slug = ?')) {
								const slug = boundParams[0];
								const row = tables.forms.find(f => f.slug === slug || f.public_slug === slug);
								return { results: row ? [row] : [] };
							}
							return { results: tables.forms };
						}
						if (sql.includes('FROM form_assets')) {
							if (sql.includes('WHERE id = ?')) {
								const id = boundParams[0];
								const row = tables.form_assets.find(a => String(a.id) === String(id));
								return { results: row ? [row] : [] };
							}
							return { results: tables.form_assets };
						}
						if (sql.includes('FROM submission_idempotency')) {
							if (sql.includes('WHERE idempotency_key = ?')) {
								const ikey = boundParams[0];
								const row = tables.submission_idempotency.find(i => i.idempotency_key === ikey);
								return { results: row ? [row] : [] };
							}
							if (sql.includes('WHERE form_id = ? AND idempotency_key = ?')) {
								const fId = boundParams[0];
								const ikey = boundParams[1];
								const row = tables.submission_idempotency.find(i => String(i.form_id) === String(fId) && i.idempotency_key === ikey);
								return { results: row ? [row] : [] };
							}
						}
						if (sql.includes('FROM responses')) {
							if (sql.includes('WHERE id = ?')) {
								const id = boundParams[0];
								const row = tables.responses.find(r => String(r.id) === String(id));
								return { results: row ? [row] : [] };
							}
							if (sql.includes('COUNT(*)')) {
								return { results: [{ count: tables.responses.length }] };
							}
							return { results: tables.responses };
						}
					}
					return { results: [] };
				},
				async run() {
					const upper = sql.trim().toUpperCase();
					if (upper.includes('INSERT INTO FORM_ASSETS')) {
						if (upper.includes('CLOUDINARY_PUBLIC_ID')) {
							const [id, form_id, owner_user_id, cloudinary_public_id, cloudinary_url, filename, mime_type, size_bytes, asset_type, created_at] = boundParams;
							tables.form_assets.push({ id, form_id, owner_user_id, storage_provider: 'cloudinary', cloudinary_public_id, cloudinary_url, filename, mime_type, size_bytes, asset_type, created_at });
						} else {
							const [id, form_id, owner_user_id, drive_file_id, filename, mime_type, size_bytes, asset_type, created_at] = boundParams;
							tables.form_assets.push({ id, form_id, owner_user_id, storage_provider: 'google_drive', drive_file_id, filename, mime_type, size_bytes, asset_type, created_at });
						}
						return { success: true };
					}
					if (upper.includes('SUBMISSION_IDEMPOTENCY')) {
						const [idempotency_key, form_id, response_data, created_at] = boundParams;
						tables.submission_idempotency.push({ idempotency_key, form_id, response_data, created_at });
						return { success: true };
					}
					if (upper.includes('INSERT INTO RESPONSES')) {
						const [form_slug, form_id, data, submitted_at, storage_provider, drive_file_id, content_hash] = boundParams;
						tables.responses.push({ form_slug, form_id, data, submitted_at, storage_provider, drive_file_id, content_hash });
						return { success: true };
					}
					if (upper.includes('UPDATE ADMIN_USERS SET STORAGE_PROVIDER = ?')) {
						const [provider, id] = boundParams;
						const user = tables.admin_users.find(u => String(u.id) === String(id));
						if (user) user.storage_provider = provider;
						return { success: true };
					}
					if (upper.includes('UPDATE ADMIN_USERS SET DRIVE_STATUS = ?')) {
						const [status, id] = boundParams;
						const user = tables.admin_users.find(u => String(u.id) === String(id));
						if (user) user.drive_status = status;
						return { success: true };
					}
					return { success: true };
				}
			};
			return statement;
		},
		async batch(statements) {
			for (const s of statements) {
				await s.run();
			}
			return { success: true };
		}
	};
}

function createMockKV() {
	const store = new Map();
	return {
		async get(key) {
			return store.get(key) || null;
		},
		async put(key, val) {
			store.set(key, val);
		},
		async delete(key) {
			store.delete(key);
		}
	};
}

// Test Suite Setup
describe('Role-Based Storage Policy for Zeon Forms', () => {
	const ADMIN_PASSWORD = 'super-secret-admin-pass-key-32chars!';
	const JWT_SECRET = 'super-secret-jwt-signing-key-32chars!';
	const DRIVE_ENCRYPTION_KEY = 'master-drive-encrypt-secret-32ch';
	const CLOUDINARY_API_SECRET = 'cloudinary-secret-12345';
	const CLOUDINARY_API_KEY = 'cloudinary-key-67890';
	const CLOUDINARY_CLOUD_NAME = 'zeon-forms-cloud';

	let env;
	let db;

	let superadminToken;
	let assignedAdminToken;
	let unassignedAdminToken;
	let freeUserToken;
	let freeUserWithDriveToken;
	let userBToken;

	before(async () => {
		db = createMockD1();

		// Seed users
		// 1. Superadmin (id: 1)
		db._tables.admin_users.push({
			id: 1,
			name: 'Super Administrator',
			username: 'superadmin',
			role: 'superadmin',
			plan: 'admin',
			status: 'active',
			storage_provider: 'cloudinary',
			drive_status: 'not_connected',
			token_version: 0
		});

		// 2. Assigned Admin (id: 2) -> explicitly assigned Cloudinary by superadmin
		db._tables.admin_users.push({
			id: 2,
			name: 'Assigned Admin',
			username: 'assigned_admin',
			role: 'admin',
			plan: 'admin',
			status: 'active',
			storage_provider: 'cloudinary',
			drive_status: 'not_connected',
			token_version: 0
		});

		// 3. Unassigned Admin (id: 3) -> storage_provider = 'none'
		db._tables.admin_users.push({
			id: 3,
			name: 'Unassigned Admin',
			username: 'unassigned_admin',
			role: 'admin',
			plan: 'admin',
			status: 'active',
			storage_provider: 'none',
			drive_status: 'not_connected',
			token_version: 0
		});

		// 4. Free User without Drive (id: 4)
		db._tables.admin_users.push({
			id: 4,
			name: 'Free User No Drive',
			username: 'free_no_drive',
			role: 'user',
			plan: 'free',
			status: 'active',
			storage_provider: 'google_drive',
			drive_status: 'not_connected',
			token_version: 0
		});

		// 5. Free User with Connected Drive (id: 5)
		const encRefreshToken = await encryptToken('mock-google-refresh-token', DRIVE_ENCRYPTION_KEY);
		db._tables.admin_users.push({
			id: 5,
			name: 'Free User With Drive',
			username: 'free_with_drive',
			role: 'user',
			plan: 'free',
			status: 'active',
			storage_provider: 'google_drive',
			drive_status: 'connected',
			drive_email: 'user5@gmail.com',
			drive_refresh_token_encrypted: encRefreshToken,
			drive_root_folder_id: 'folder-root-user-5',
			token_version: 0
		});

		// 6. User B (id: 6) for isolation checks
		db._tables.admin_users.push({
			id: 6,
			name: 'User B',
			username: 'user_b',
			role: 'user',
			plan: 'free',
			status: 'active',
			storage_provider: 'google_drive',
			drive_status: 'connected',
			drive_email: 'userB@gmail.com',
			token_version: 0
		});

		// Seed Forms
		// Form 101: Owned by User 5 (published public form)
		db._tables.forms.push({
			id: '101',
			slug: 'contact-user-5',
			public_slug: 'contact-user-5',
			title: 'Contact Form',
			name: 'Contact Form',
			status: 'open',
			created_by: 'free_with_drive',
			storage_provider: 'google_drive',
			design: JSON.stringify({ allowMultipleResponses: true }),
			config: JSON.stringify([]),
			created_at: Date.now(),
			updated_at: Date.now(),
			response_count: 0
		});

		// Form 102: Private Draft Form Owned by User 5
		db._tables.forms.push({
			id: '102',
			slug: 'private-draft-5',
			public_slug: 'private-draft-5',
			title: 'Private Draft Form',
			name: 'Private Draft Form',
			status: 'draft',
			created_by: 'free_with_drive',
			storage_provider: 'google_drive',
			design: JSON.stringify({ allowMultipleResponses: true }),
			config: JSON.stringify([]),
			created_at: Date.now(),
			updated_at: Date.now(),
			response_count: 0
		});

		// Seed legacy Cloudinary asset (id: 888)
		db._tables.form_assets.push({
			id: 888,
			form_id: '101',
			owner_user_id: 5,
			storage_provider: 'legacy_cloudinary',
			cloudinary_url: 'https://res.cloudinary.com/zeon-forms-cloud/image/upload/v12345/legacy-banner.png',
			original_filename: 'legacy-banner.png',
			mime_type: 'image/png',
			file_size_bytes: 1024,
			is_response_asset: 0,
			created_at: '2025-01-01T00:00:00.000Z'
		});

		// Seed private response attachment (id: 999) belonging to User B's form (form_id: 202, owner: 6)
		db._tables.form_assets.push({
			id: 999,
			form_id: '202',
			owner_user_id: 6,
			storage_provider: 'google_drive',
			drive_file_id: 'drive-file-user-b-secret',
			original_filename: 'resume-secret.pdf',
			mime_type: 'application/pdf',
			file_size_bytes: 2048,
			is_response_asset: 1,
			created_at: '2026-01-01T00:00:00.000Z'
		});

		// Mint JWT tokens
		superadminToken = await signToken({ role: 'superadmin', username: 'superadmin' }, JWT_SECRET);
		assignedAdminToken = await signToken({ role: 'admin', uid: 2, username: 'assigned_admin' }, JWT_SECRET);
		unassignedAdminToken = await signToken({ role: 'admin', uid: 3, username: 'unassigned_admin' }, JWT_SECRET);
		freeUserToken = await signToken({ role: 'user', uid: 4, username: 'free_no_drive' }, JWT_SECRET);
		freeUserWithDriveToken = await signToken({ role: 'user', uid: 5, username: 'free_with_drive' }, JWT_SECRET);
		userBToken = await signToken({ role: 'user', uid: 6, username: 'user_b' }, JWT_SECRET);

		env = {
			DB: db,
			LIMITER: createMockKV(),
			ADMIN_PASSWORD,
			JWT_SECRET,
			DRIVE_ENCRYPTION_KEY,
			CLOUDINARY_API_SECRET,
			CLOUDINARY_API_KEY,
			CLOUDINARY_CLOUD_NAME,
			GOOGLE_CLIENT_ID: 'mock-google-client-id',
			GOOGLE_CLIENT_SECRET: 'mock-google-client-secret',
			R2_STORAGE_ENABLED: 'false',
			ENVIRONMENT: 'test'
		};
	});

	// Test 1: Free user cannot obtain Cloudinary upload authorization
	it('1. Free user cannot obtain Cloudinary upload authorization (403 STORAGE_PROVIDER_NOT_ALLOWED)', async () => {
		const req = new Request('https://api.zeonforms.com/api/storage/cloudinary/sign', {
			method: 'POST',
			headers: {
				Authorization: `Bearer ${freeUserToken}`,
				'Content-Type': 'application/json'
			}
		});

		const res = await worker.fetch(req, env);
		assert.equal(res.status, 403);
		const data = await res.json();
		assert.equal(data.error, 'STORAGE_PROVIDER_NOT_ALLOWED');
		assert.equal(data.message, 'Cloudinary storage is not available for this account.');
	});

	// Test 2: Free user cannot change their provider through a forged request
	it('2. Free user cannot change their provider through a forged request (403 Forbidden)', async () => {
		const req = new Request('https://api.zeonforms.com/api/admin/users/4/storage', {
			method: 'PUT',
			headers: {
				Authorization: `Bearer ${freeUserToken}`,
				'Content-Type': 'application/json'
			},
			body: JSON.stringify({ storage_provider: 'cloudinary' })
		});

		const res = await worker.fetch(req, env);
		assert.equal(res.status, 403);
	});

	// Test 3: Free user with no Drive connection cannot upload an image
	it('3. Free user with no Drive connection cannot upload an image (400 DRIVE_NOT_CONNECTED)', async () => {
		const form = new FormData();
		form.append('file', new Blob(['test image content'], { type: 'image/png' }), 'banner.png');

		const req = new Request('https://api.zeonforms.com/api/storage/upload', {
			method: 'POST',
			headers: {
				Authorization: `Bearer ${freeUserToken}`
			},
			body: form
		});

		const res = await worker.fetch(req, env);
		assert.equal(res.status, 400);
		const data = await res.json();
		assert.equal(data.error, 'DRIVE_NOT_CONNECTED');
		assert.match(data.message, /Connect Google Drive to use images/);
	});

	// Test 4: Free user with Drive connected can upload and retrieve an asset
	it('4. Free user with Drive connected can upload asset and get assetId', async () => {
		const originalFetch = globalThis.fetch;
		globalThis.fetch = async (url, opts) => {
			const u = String(url);
			if (u.includes('oauth2.googleapis.com/token')) {
				return new Response(JSON.stringify({ access_token: 'mock-access-token', expires_in: 3600 }), {
					status: 200,
					headers: { 'Content-Type': 'application/json' }
				});
			}
			if (u.includes('googleapis.com/upload/drive/v3/files')) {
				return new Response(JSON.stringify({ id: 'mock-drive-file-id-12345', name: 'logo.png' }), {
					status: 200,
					headers: { 'Content-Type': 'application/json' }
				});
			}
			if (u.includes('googleapis.com/drive/v3/files')) {
				if (opts?.method === 'POST') {
					return new Response(JSON.stringify({ id: 'mock-drive-folder-id', name: 'mock' }), {
						status: 200,
						headers: { 'Content-Type': 'application/json' }
					});
				}
				if (u.includes('alt=media')) {
					return new Response(new Uint8Array([137, 80, 78, 71]), {
						status: 200,
						headers: { 'Content-Type': 'image/png' }
					});
				}
				if (u.includes('/files/')) {
					return new Response(JSON.stringify({ id: 'mock-drive-file-id-12345', name: 'logo.png', mimeType: 'image/png' }), {
						status: 200,
						headers: { 'Content-Type': 'application/json' }
					});
				}
				return new Response(JSON.stringify({ files: [{ id: 'mock-drive-folder-id', name: 'mock' }] }), {
					status: 200,
					headers: { 'Content-Type': 'application/json' }
				});
			}
			return originalFetch(url, opts);
		};

		try {
			const form = new FormData();
			form.append('file', new Blob(['image content bytes'], { type: 'image/png' }), 'logo.png');

			const req = new Request('https://api.zeonforms.com/api/storage/upload', {
				method: 'POST',
				headers: {
					Authorization: `Bearer ${freeUserWithDriveToken}`
				},
				body: form
			});

			const res = await worker.fetch(req, env);
			assert.equal(res.status, 200);
			const data = await res.json();
			assert.equal(data.success, true);
			assert.equal(data.storageProvider, 'google_drive');
			assert.ok(data.assetId);

			// Test retrieval of the uploaded asset via GET /api/assets/:assetId
			const assetReq = new Request(`https://api.zeonforms.com/api/assets/${data.assetId}`, {
				headers: {
					Authorization: `Bearer ${freeUserWithDriveToken}`
				}
			});
			const assetRes = await worker.fetch(assetReq, env);
			assert.equal(assetRes.status, 200);
			assert.equal(assetRes.headers.get('Content-Type'), 'image/png');
		} finally {
			globalThis.fetch = originalFetch;
		}
	});

	// Test 5: Public respondent can upload to the form owner’s Drive without Google login
	it('5. Public respondent can upload to form owner’s Drive without Google login', async () => {
		const originalFetch = globalThis.fetch;
		globalThis.fetch = async (url, opts) => {
			const u = String(url);
			if (u.includes('oauth2.googleapis.com/token')) {
				return new Response(JSON.stringify({ access_token: 'mock-access-token', expires_in: 3600 }), {
					status: 200,
					headers: { 'Content-Type': 'application/json' }
				});
			}
			if (u.includes('googleapis.com/upload/drive/v3/files')) {
				return new Response(JSON.stringify({ id: 'mock-respondent-file-id-999', name: 'submission_doc.pdf' }), {
					status: 200,
					headers: { 'Content-Type': 'application/json' }
				});
			}
			if (u.includes('googleapis.com/drive/v3/files')) {
				if (opts?.method === 'POST') {
					return new Response(JSON.stringify({ id: 'mock-drive-folder-id', name: 'mock' }), {
						status: 200,
						headers: { 'Content-Type': 'application/json' }
					});
				}
				return new Response(JSON.stringify({ files: [{ id: 'mock-drive-folder-id', name: 'mock' }] }), {
					status: 200,
					headers: { 'Content-Type': 'application/json' }
				});
			}
			return originalFetch(url, opts);
		};

		try {
			const form = new FormData();
			form.append('file', new Blob(['resume pdf bytes'], { type: 'application/pdf' }), 'resume.pdf');
			form.append('field_id', 'f_file_1');

			// Notice: NO Authorization header! Respondent is anonymous public user
			const req = new Request('https://api.zeonforms.com/api/forms/contact-user-5/upload', {
				method: 'POST',
				body: form
			});

			const res = await worker.fetch(req, env);
			assert.equal(res.status, 200);
			const data = await res.json();
			assert.equal(data.success, true);
			assert.equal(data.storageProvider, 'google_drive');
			assert.ok(data.assetId);
		} finally {
			globalThis.fetch = originalFetch;
		}
	});

	// Test 6: Superadmin can use Cloudinary
	it('6. Superadmin can use Cloudinary', async () => {
		const req = new Request('https://api.zeonforms.com/api/storage/cloudinary/sign', {
			method: 'POST',
			headers: {
				Authorization: `Bearer ${superadminToken}`,
				'Content-Type': 'application/json'
			}
		});

		const res = await worker.fetch(req, env);
		assert.equal(res.status, 200);
		const data = await res.json();
		assert.equal(data.success, true);
		assert.ok(data.signature);
		assert.ok(data.timestamp);
		assert.equal(data.cloudName, CLOUDINARY_CLOUD_NAME);
	});

	// Test 7: Assigned admin can use Cloudinary
	it('7. Assigned admin can use Cloudinary', async () => {
		const req = new Request('https://api.zeonforms.com/api/storage/cloudinary/sign', {
			method: 'POST',
			headers: {
				Authorization: `Bearer ${assignedAdminToken}`,
				'Content-Type': 'application/json'
			}
		});

		const res = await worker.fetch(req, env);
		assert.equal(res.status, 200);
		const data = await res.json();
		assert.equal(data.success, true);
		assert.ok(data.signature);
	});

	// Test 8: Unassigned admin cannot use Cloudinary
	it('8. Unassigned admin cannot use Cloudinary (403 Forbidden)', async () => {
		const req = new Request('https://api.zeonforms.com/api/storage/cloudinary/sign', {
			method: 'POST',
			headers: {
				Authorization: `Bearer ${unassignedAdminToken}`,
				'Content-Type': 'application/json'
			}
		});

		const res = await worker.fetch(req, env);
		assert.equal(res.status, 403);
		const data = await res.json();
		assert.equal(data.error, 'STORAGE_PROVIDER_NOT_ALLOWED');
	});

	// Test 9: Revoked Drive authorization produces reconnect message
	it('9. Revoked Drive authorization produces reconnect message', async () => {
		const originalFetch = globalThis.fetch;
		globalThis.fetch = async (url, opts) => {
			const u = String(url);
			if (u.includes('oauth2.googleapis.com/token')) {
				// Simulate Google rejecting revoked refresh token
				return new Response(JSON.stringify({ error: 'invalid_grant', error_description: 'Token has been expired or revoked.' }), {
					status: 400,
					headers: { 'Content-Type': 'application/json' }
				});
			}
			return originalFetch(url, opts);
		};

		try {
			await env.LIMITER.delete('drive_access_token:5');
			const form = new FormData();
			form.append('file', new Blob(['image data'], { type: 'image/png' }), 'img.png');

			const req = new Request('https://api.zeonforms.com/api/storage/upload', {
				method: 'POST',
				headers: {
					Authorization: `Bearer ${freeUserWithDriveToken}`
				},
				body: form
			});

			const res = await worker.fetch(req, env);
			assert.equal(res.status, 400);
			const data = await res.json();
			assert.equal(data.error, 'DRIVE_RECONNECT_REQUIRED');
			assert.match(data.message, /reconnect/i);
		} finally {
			globalThis.fetch = originalFetch;
		}
	});

	// Test 10: Existing legacy Cloudinary images remain visible
	it('10. Existing legacy Cloudinary images remain visible', async () => {
		const req = new Request('https://api.zeonforms.com/api/assets/888', {
			headers: {
				Authorization: `Bearer ${freeUserWithDriveToken}`
			}
		});

		const res = await worker.fetch(req, env);
		assert.ok(res.status === 302 || res.status === 200);
		if (res.status === 302) {
			assert.match(res.headers.get('Location'), /res\.cloudinary\.com/);
		}
	});

	// Test 11: One user cannot access another user’s Drive files
	it('11. User A cannot access User B’s private response attachment', async () => {
		// Free user (id: 5) requests User B's attachment (asset id: 999, owner: 6)
		const req = new Request('https://api.zeonforms.com/api/assets/999', {
			headers: {
				Authorization: `Bearer ${freeUserWithDriveToken}`
			}
		});

		const res = await worker.fetch(req, env);
		assert.equal(res.status, 403);
	});

	// Test 12: Secrets and OAuth tokens never appear in frontend responses
	it('12. Secrets and OAuth tokens never appear in frontend responses', async () => {
		const req = new Request('https://api.zeonforms.com/api/storage/status', {
			headers: {
				Authorization: `Bearer ${freeUserWithDriveToken}`
			}
		});

		const res = await worker.fetch(req, env);
		const text = await res.text();

		// Verify zero exposure of sensitive fields
		assert.equal(text.includes('drive_refresh_token'), false);
		assert.equal(text.includes('mock-google-refresh-token'), false);
		assert.equal(text.includes(CLOUDINARY_API_SECRET), false);
		assert.equal(text.includes(DRIVE_ENCRYPTION_KEY), false);
		assert.equal(text.includes(ADMIN_PASSWORD), false);
		assert.equal(text.includes(JWT_SECRET), false);
	});

	// Test 13: A failed retry does not create duplicate responses (Idempotency)
	it('13. Idempotent submission retry does not duplicate responses', async () => {
		const originalFetch = globalThis.fetch;
		globalThis.fetch = async (url, opts) => {
			const u = String(url);
			if (u.includes('oauth2.googleapis.com/token')) {
				return new Response(JSON.stringify({ access_token: 'mock-token', expires_in: 3600 }), {
					status: 200,
					headers: { 'Content-Type': 'application/json' }
				});
			}
			if (u.includes('googleapis.com/upload/drive/v3/files')) {
				return new Response(JSON.stringify({ id: 'mock-response-file-id-101' }), {
					status: 200,
					headers: { 'Content-Type': 'application/json' }
				});
			}
			if (u.includes('googleapis.com/drive/v3/files')) {
				if (opts?.method === 'POST') {
					return new Response(JSON.stringify({ id: 'mock-drive-folder-id', name: 'mock' }), {
						status: 200,
						headers: { 'Content-Type': 'application/json' }
					});
				}
				return new Response(JSON.stringify({ files: [{ id: 'mock-drive-folder-id', name: 'mock' }] }), {
					status: 200,
					headers: { 'Content-Type': 'application/json' }
				});
			}
			return originalFetch(url, opts);
		};

		try {
			const idempotencyKey = 'idem-test-key-12345';
			const payload = {
				name: 'Alice',
				email: 'alice@example.com',
				_idempotency_key: idempotencyKey
			};

			const initialCount = db._tables.responses.length;

			// First submission
			const req1 = new Request('https://api.zeonforms.com/api/forms/contact-user-5/submit', {
				method: 'POST',
				headers: {
					'Content-Type': 'application/json',
					'Idempotency-Key': idempotencyKey
				},
				body: JSON.stringify(payload)
			});

			const res1 = await worker.fetch(req1, env);
			const res1Text = await res1.clone().text();
			assert.equal(res1.status, 200, `Expected 200 but got ${res1.status}: ${res1Text}`);

			// Count should have incremented by 1
			assert.equal(db._tables.responses.length, initialCount + 1);

			// Retry submission with SAME idempotency key
			const req2 = new Request('https://api.zeonforms.com/api/forms/contact-user-5/submit', {
				method: 'POST',
				headers: {
					'Content-Type': 'application/json',
					'Idempotency-Key': idempotencyKey
				},
				body: JSON.stringify(payload)
			});

			const res2 = await worker.fetch(req2, env);
			assert.equal(res2.status, 200);

			// Response count in DB must NOT duplicate
			assert.equal(db._tables.responses.length, initialCount + 1);
		} finally {
			globalThis.fetch = originalFetch;
		}
	});

	// Test 14: Private forms do not expose their Drive assets publicly
	it('14. Private forms do not expose their Drive assets publicly (401 or 403)', async () => {
		// Asset 777 attached to private draft Form 102
		db._tables.form_assets.push({
			id: 777,
			form_id: '102',
			owner_user_id: 5,
			storage_provider: 'google_drive',
			drive_file_id: 'drive-draft-asset-777',
			original_filename: 'draft-banner.png',
			mime_type: 'image/png',
			file_size_bytes: 1024,
			is_response_asset: 0,
			created_at: '2026-01-01T00:00:00.000Z'
		});

		// Anonymous request to private form asset
		const req = new Request('https://api.zeonforms.com/api/assets/777');
		const res = await worker.fetch(req, env);
		assert.ok(res.status === 401 || res.status === 403);
	});

	// Test 15: Form and response indexes remain valid when Drive operations fail
	it('15. Failure in Drive write returns 503 without storing corrupt response', async () => {
		const originalFetch = globalThis.fetch;
		globalThis.fetch = async (url, opts) => {
			const u = String(url);
			if (u.includes('oauth2.googleapis.com/token')) {
				return new Response(JSON.stringify({ access_token: 'mock-token', expires_in: 3600 }), {
					status: 200,
					headers: { 'Content-Type': 'application/json' }
				});
			}
			if (u.includes('googleapis.com/upload/drive/v3/files')) {
				// Google Drive storage error (e.g. quota exceeded)
				return new Response(JSON.stringify({ error: { message: 'The user has exceeded their Google Drive storage quota.' } }), {
					status: 403,
					headers: { 'Content-Type': 'application/json' }
				});
			}
			if (u.includes('googleapis.com/drive/v3/files')) {
				if (opts?.method === 'POST') {
					return new Response(JSON.stringify({ id: 'mock-drive-folder-id', name: 'mock' }), {
						status: 200,
						headers: { 'Content-Type': 'application/json' }
					});
				}
				return new Response(JSON.stringify({ files: [{ id: 'mock-drive-folder-id', name: 'mock' }] }), {
					status: 200,
					headers: { 'Content-Type': 'application/json' }
				});
			}
			return originalFetch(url, opts);
		};

		try {
			const initialCount = db._tables.responses.length;

			const req = new Request('https://api.zeonforms.com/api/forms/contact-user-5/submit', {
				method: 'POST',
				headers: {
					'Content-Type': 'application/json'
				},
				body: JSON.stringify({
					name: 'Bob',
					message: 'Testing drive error handling'
				})
			});

			const res = await worker.fetch(req, env);
			assert.equal(res.status, 503);
			const data = await res.json();
			assert.equal(data.code, 'STORAGE_UNAVAILABLE');

			// Ensure no corrupt orphan response was recorded in D1
			assert.equal(db._tables.responses.length, initialCount);
		} finally {
			globalThis.fetch = originalFetch;
		}
	});
});
