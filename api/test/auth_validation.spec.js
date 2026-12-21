import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
	signToken,
	verifyToken,
	checkPassword,
	hashPassword,
	verifyUserPassword,
} from '../src/auth.js';
import {
	encryptToken,
	decryptToken,
	createOAuthState,
	verifyOAuthState,
} from '../src/crypto.js';
import {
	validate,
	loginSchema,
	signupSchema,
	saveFormSchema,
} from '../src/validation.js';

describe('Auth utilities', () => {
	const SECRET = 'test-jwt-secret-key-at-least-32-chars!';

	it('signs and verifies JWT with the correct secret only', async () => {
		const token = await signToken({ role: 'user', username: 'alice' }, SECRET);
		const payload = await verifyToken(token, SECRET);
		assert.equal(payload.username, 'alice');
		assert.equal(payload.role, 'user');

		const bad = await verifyToken(token, 'wrong-secret-key-at-least-32-chars!!');
		assert.equal(bad, null);
	});

	it('hashes and verifies passwords with PBKDF2', async () => {
		const salt = 'test-salt-uuid';
		const hash = await hashPassword('StrongPass1!', salt);
		assert.ok(hash.startsWith('pbkdf2:100000:'));
		assert.equal(await verifyUserPassword('StrongPass1!', hash, salt), true);
		assert.equal(await verifyUserPassword('WrongPass1!', hash, salt), false);
	});

	it('compares passwords safely', async () => {
		assert.equal(await checkPassword('secret123', 'secret123'), true);
		assert.equal(await checkPassword('secret123', 'secret124'), false);
		assert.equal(await checkPassword('', 'secret123'), false);
		assert.equal(await checkPassword('secret123', undefined), false);
	});
});

describe('Crypto utilities (fail-fast secrets)', () => {
	const KEY = '0123456789abcdef0123456789abcdef';

	it('encrypts and decrypts tokens with AES-256-GCM', async () => {
		const encrypted = await encryptToken('refresh-token-value', KEY);
		assert.ok(encrypted && encrypted.includes(':'));
		assert.equal(await decryptToken(encrypted, KEY), 'refresh-token-value');
		assert.equal(await decryptToken(encrypted, 'different-key'), null);
	});

	it('throws when encryption secret is missing', async () => {
		await assert.rejects(() => encryptToken('secret', ''), /required/i);
		await assert.rejects(() => encryptToken('secret', undefined), /required/i);
	});

	it('signs and verifies OAuth state and rejects missing secret', async () => {
		const state = await createOAuthState('user-42', KEY);
		const verified = await verifyOAuthState(state, KEY);
		assert.equal(verified.userId, 'user-42');
		assert.equal(await verifyOAuthState(state, 'wrong-key'), null);
		assert.equal(await verifyOAuthState(state, ''), null);
		await assert.rejects(() => createOAuthState('user-42', ''), /required/i);
	});
});

describe('Validation schemas', () => {
	it('validates login payloads', async () => {
		const res = await validate(loginSchema, { password: 'abc', identifier: 'alice' });
		assert.equal(res.identifier, 'alice');
		await assert.rejects(() => validate(loginSchema, { password: '' }), /Validation Error/);
	});

	it('rejects weak or mismatched signup passwords', async () => {
		await assert.rejects(
			() =>
				validate(signupSchema, {
					name: 'Alice',
					username: 'alice_1',
					email: 'alice@example.com',
					password: 'short',
					confirmPassword: 'short',
					terms: true,
				}),
			/Validation Error/,
		);

		await assert.rejects(
			() =>
				validate(signupSchema, {
					name: 'Alice',
					username: 'alice_1',
					email: 'alice@example.com',
					password: 'Password1',
					confirmPassword: 'Password2',
					terms: true,
				}),
			/Validation Error/,
		);
	});

	it('accepts valid form definitions', async () => {
		const parsed = await validate(saveFormSchema, {
			title: 'Feedback Form',
			fields: [{ id: 'f1', type: 'text', label: 'Your Name', required: true }],
		});
		assert.equal(parsed.title, 'Feedback Form');
		assert.equal(parsed.fields.length, 1);
	});
});
