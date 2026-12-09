import { toBase64Url } from '../auth/crypto';

const encoder = new TextEncoder();

export interface SheetTabValues {
	title: string;
	rows: Array<Array<string | number>>;
}

export interface SheetsClient {
	pushTabs(spreadsheetId: string, tabs: Array<SheetTabValues>): Promise<void>;
}

export function createGoogleSheetsClient(
	serviceEmail: string,
	privateKeyPem: string
): SheetsClient {
	return {
		async pushTabs(spreadsheetId: string, tabs: Array<SheetTabValues>): Promise<void> {
			const accessToken = await fetchGoogleAccessToken(serviceEmail, privateKeyPem);
			await pushTabsToGoogleSheet({ spreadsheetId, accessToken, tabs });
		}
	};
}

function pemToArrayBuffer(pem: string): ArrayBuffer {
	const normalized = pem.replaceAll(String.raw`\n`, '\n');
	const base64 = normalized
		.replaceAll(/-----BEGIN [^-]+-----/g, '')
		.replaceAll(/-----END [^-]+-----/g, '')
		.replaceAll(/\s+/g, '');

	if (!base64) {
		throw new Error('Google Service Account private key is empty or malformed');
	}

	const binary = atob(base64);
	const bytes = new Uint8Array(binary.length);
	for (let i = 0; i < binary.length; i += 1) {
		bytes[i] = binary.charCodeAt(i);
	}
	return bytes.buffer;
}

export async function createServiceAccountJwt(input: {
	serviceAccountEmail: string;
	privateKeyPem: string;
	scope?: string;
	nowSeconds?: number;
}): Promise<string> {
	const now = input.nowSeconds ?? Math.floor(Date.now() / 1000);
	const header = toBase64Url(encoder.encode(JSON.stringify({ alg: 'RS256', typ: 'JWT' })));
	const payload = toBase64Url(
		encoder.encode(
			JSON.stringify({
				iss: input.serviceAccountEmail,
				scope: input.scope ?? 'https://www.googleapis.com/auth/spreadsheets',
				aud: 'https://oauth2.googleapis.com/token',
				iat: now,
				exp: now + 3600
			})
		)
	);

	const signingInput = `${header}.${payload}`;
	const keyBuffer = pemToArrayBuffer(input.privateKeyPem);
	const cryptoKey = await crypto.subtle.importKey(
		'pkcs8',
		keyBuffer,
		{ name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
		false,
		['sign']
	);

	const signature = await crypto.subtle.sign(
		'RSASSA-PKCS1-v1_5',
		cryptoKey,
		encoder.encode(signingInput)
	);

	return `${signingInput}.${toBase64Url(new Uint8Array(signature))}`;
}

export async function fetchGoogleAccessToken(
	serviceAccountEmail: string,
	privateKeyPem: string
): Promise<string> {
	const assertion = await createServiceAccountJwt({
		serviceAccountEmail,
		privateKeyPem
	});

	const res = await fetch('https://oauth2.googleapis.com/token', {
		method: 'POST',
		headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
		body: new URLSearchParams({
			grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
			assertion
		})
	});

	if (!res.ok) {
		const detail = await res.text();
		throw new Error(`Google OAuth token error (${res.status}): ${detail.slice(0, 200)}`);
	}

	const data = await res.json<{ access_token?: string }>();
	if (!data.access_token) {
		throw new Error('Google OAuth token response did not include access_token');
	}
	return data.access_token;
}

function quoteSheetName(title: string): string {
	return `'${title.replaceAll('\'', "''")}'`;
}

export async function pushTabsToGoogleSheet(input: {
	spreadsheetId: string;
	accessToken: string;
	tabs: Array<SheetTabValues>;
}): Promise<void> {
	const base = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(input.spreadsheetId)}`;
	const headers = {
		Authorization: `Bearer ${input.accessToken}`,
		'Content-Type': 'application/json'
	};

	// 1. Ensure the 3 mirrored tabs exist without disturbing any extra custom admin tabs.
	const metaRes = await fetch(`${base}?fields=sheets.properties.title`, { headers });
	if (!metaRes.ok) {
		const detail = await metaRes.text();
		throw new Error(`Unable to read Google Sheet (${metaRes.status}): ${detail.slice(0, 200)}`);
	}
	const meta = await metaRes.json<{
		sheets?: Array<{ properties?: { title?: string } }>;
	}>();
	const existingTitles = new Set(
		(meta.sheets ?? []).map((s) => s.properties?.title).filter((t): t is string => Boolean(t))
	);

	const missingRequests = input.tabs
		.filter((tab) => !existingTitles.has(tab.title))
		.map((tab) => ({
			addSheet: {
				properties: {
					title: tab.title,
					gridProperties: { frozenRowCount: tab.title === 'Attendance Matrix' ? 4 : 1 }
				}
			}
		}));

	if (missingRequests.length > 0) {
		const addRes = await fetch(`${base}:batchUpdate`, {
			method: 'POST',
			headers,
			body: JSON.stringify({ requests: missingRequests })
		});
		if (!addRes.ok) {
			const detail = await addRes.text();
			throw new Error(`Failed creating sheet tabs (${addRes.status}): ${detail.slice(0, 200)}`);
		}
	}

	// 2. Clear previous mirrored ranges in one batch call.
	const clearRanges = input.tabs.map((t) => `${quoteSheetName(t.title)}!A1:ZZ5000`);
	const clearRes = await fetch(`${base}/values:batchClear`, {
		method: 'POST',
		headers,
		body: JSON.stringify({ ranges: clearRanges })
	});
	if (!clearRes.ok) {
		const detail = await clearRes.text();
		throw new Error(`Failed clearing sheet ranges (${clearRes.status}): ${detail.slice(0, 200)}`);
	}

	// 3. Write all 3 tabs in a single batchUpdate request.
	const writeRes = await fetch(`${base}/values:batchUpdate`, {
		method: 'POST',
		headers,
		body: JSON.stringify({
			valueInputOption: 'USER_ENTERED',
			data: input.tabs.map((tab) => ({
				range: `${quoteSheetName(tab.title)}!A1`,
				majorDimension: 'ROWS',
				values: tab.rows
			}))
		})
	});
	if (!writeRes.ok) {
		const detail = await writeRes.text();
		throw new Error(`Failed writing Google Sheet (${writeRes.status}): ${detail.slice(0, 200)}`);
	}
}
