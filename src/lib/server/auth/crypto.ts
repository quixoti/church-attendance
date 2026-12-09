/**
 * Web Crypto helpers for Cloudflare Workers:
 * - Constant-time comparison
 * - Random token & UUID generation
 * - SHA-256 hashing (for session & invite tokens)
 * - PBKDF2-SHA256 password hashing & verification
 */

const PBKDF2_ITERATIONS = 100_000;
const SALT_BYTES = 16;
const HASH_BITS = 256;

const encoder = new TextEncoder();

export function toBase64Url(bytes: Uint8Array): string {
	let binary = '';
	for (let i = 0; i < bytes.length; i += 1) {
		binary += String.fromCharCode(bytes[i]);
	}
	return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replaceAll(/=+$/g, '');
}

export function fromBase64Url(value: string): Uint8Array {
	const padded = value.replaceAll('-', '+').replaceAll('_', '/') + '==='.slice((value.length + 3) % 4);
	const binary = atob(padded);
	const out = new Uint8Array(binary.length);
	for (let i = 0; i < binary.length; i += 1) {
		out[i] = binary.charCodeAt(i);
	}
	return out;
}

export function generateToken(byteLength = 32): string {
	const bytes = new Uint8Array(byteLength);
	crypto.getRandomValues(bytes);
	return toBase64Url(bytes);
}

export async function sha256Base64Url(input: string): Promise<string> {
	const digest = await crypto.subtle.digest('SHA-256', encoder.encode(input));
	return toBase64Url(new Uint8Array(digest));
}

/**
 * Constant-time string comparison via SHA-256 digests so lengths never leak.
 */
export async function timingSafeEqualStrings(a: string, b: string): Promise<boolean> {
	const [da, db] = await Promise.all([
		crypto.subtle.digest('SHA-256', encoder.encode(a)),
		crypto.subtle.digest('SHA-256', encoder.encode(b))
	]);
	const ba = new Uint8Array(da);
	const bb = new Uint8Array(db);
	let diff = 0;
	for (let i = 0; i < ba.length; i += 1) {
		diff |= ba[i] ^ bb[i];
	}
	return diff === 0;
}

export async function hashPassword(password: string): Promise<string> {
	const salt = new Uint8Array(SALT_BYTES);
	crypto.getRandomValues(salt);
	const derived = await derivePbkdf2(password, salt, PBKDF2_ITERATIONS);
	return `pbkdf2_sha256$${PBKDF2_ITERATIONS}$${toBase64Url(salt)}$${toBase64Url(derived)}`;
}

export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
	const parts = storedHash.split('$');
	if (parts.length !== 4 || parts[0] !== 'pbkdf2_sha256') {
		return false;
	}
	const iterations = Number.parseInt(parts[1], 10);
	if (!Number.isFinite(iterations) || iterations < 10_000 || iterations > 500_000) {
		return false;
	}
	const salt = fromBase64Url(parts[2]);
	const expected = fromBase64Url(parts[3]);
	const actual = await derivePbkdf2(password, salt, iterations);
	if (actual.length !== expected.length) {
		return false;
	}
	let diff = 0;
	for (let i = 0; i < actual.length; i += 1) {
		diff |= actual[i] ^ expected[i];
	}
	return diff === 0;
}

async function derivePbkdf2(
	password: string,
	salt: Uint8Array,
	iterations: number
): Promise<Uint8Array> {
	const keyMaterial = await crypto.subtle.importKey(
		'raw',
		encoder.encode(password),
		{ name: 'PBKDF2' },
		false,
		['deriveBits']
	);
	const bits = await crypto.subtle.deriveBits(
		{
			name: 'PBKDF2',
			salt: new Uint8Array(salt),
			iterations,
			hash: 'SHA-256'
		},
		keyMaterial,
		HASH_BITS
	);
	return new Uint8Array(bits);
}
