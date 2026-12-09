import { describe, expect, it, vi } from 'vitest';
import { fromBase64Url } from '../src/lib/server/auth/crypto';
import { createServiceAccountJwt } from '../src/lib/server/sheets/google-client';
import type { SheetsClient, SheetTabValues } from '../src/lib/server/sheets/google-client';
import {
	buildCsvMatrixExport,
	buildSheetsMirrorPayload,
	escapeCsvCell,
	getAttendanceReports,
	syncGoogleSheetsMirror
} from '../src/lib/server/sheets/mirror';
import { createTestDb } from './helpers/sqlite-db';

describe('Google Sheets 3-tab mirror & Web Crypto RS256 JWT', () => {
	it('builds Attendance Matrix, Service Summary, and Directory while excluding private pastoral notes', async () => {
		const { db } = createTestDb(true);
		const tabs = await buildSheetsMirrorPayload(db);

		expect(tabs.map((t) => t.title)).toEqual([
			'Attendance Matrix',
			'Service Summary',
			'Directory'
		]);

		const matrix = tabs[0];
		// 4 header rows + 50 active members = 54 rows
		expect(matrix.rows).toHaveLength(54);
		expect(matrix.rows[3].slice(0, 3)).toEqual(['Full Name', 'Household', 'Role']);

		const summary = tabs[1];
		// 1 header + 8 services
		expect(summary.rows).toHaveLength(9);
		expect(summary.rows[0][0]).toBe('Date');

		const directory = tabs[2];
		// 1 header + 50 active members
		expect(directory.rows).toHaveLength(51);

		// Privacy boundary: pastoral follow_ups notes and snooze reasons must never leak
		const serialized = JSON.stringify(tabs);
		expect(serialized).not.toContain('recovering from flu');
		expect(serialized).not.toContain('Out of town visiting family');
	});

	it('signs a valid RS256 Service Account JWT using Web Crypto PKCS8', async () => {
		const pair = await crypto.subtle.generateKey(
			{
				name: 'RSASSA-PKCS1-v1_5',
				modulusLength: 2048,
				publicExponent: new Uint8Array([1, 0, 1]),
				hash: 'SHA-256'
			},
			true,
			['sign', 'verify']
		);

		const pkcs8 = new Uint8Array(await crypto.subtle.exportKey('pkcs8', pair.privateKey));
		const base64 = Buffer.from(pkcs8).toString('base64');
		const pem = `-----BEGIN PRIVATE KEY-----\n${base64}\n-----END PRIVATE KEY-----`;

		const jwt = await createServiceAccountJwt({
			serviceAccountEmail: 'sheets-bot@church-project.iam.gserviceaccount.com',
			privateKeyPem: pem,
			nowSeconds: 1_700_000_000
		});

		const parts = jwt.split('.');
		expect(parts).toHaveLength(3);

		const claims = JSON.parse(Buffer.from(fromBase64Url(parts[1])).toString('utf8')) as {
			iss: string;
			exp: number;
		};
		expect(claims.iss).toBe('sheets-bot@church-project.iam.gserviceaccount.com');
		expect(claims.exp).toBe(1_700_003_600);

		const verified = await crypto.subtle.verify(
			'RSASSA-PKCS1-v1_5',
			pair.publicKey,
			new Uint8Array(fromBase64Url(parts[2])),
			new TextEncoder().encode(`${parts[0]}.${parts[1]}`)
		);
		expect(verified).toBe(true);
	});

	it('builds CSV exports and attendance report summaries with shared matrix and rate logic', async () => {
		const { db } = createTestDb(true);

		expect(escapeCsvCell('Reyes, "Dan"')).toBe('"Reyes, ""Dan"""');

		const csvAll = await buildCsvMatrixExport(db);
		const lines = csvAll.csv.split('\r\n');
		// 1 header + 50 active members
		expect(lines).toHaveLength(51);
		expect(lines[0]).toContain('Full Name,Household,Role,');
		expect(csvAll.csv).not.toContain('recovering from flu');

		const sundayOnly = await buildCsvMatrixExport(db, '00000000-0000-4000-8000-000000000101');
		expect(sundayOnly.csv.split('\r\n')[0]).toContain('Sunday Worship');
		expect(sundayOnly.csv.split('\r\n')[0]).not.toContain('Midweek Meeting');

		const reports = await getAttendanceReports(db, {
			env: {
				GOOGLE_SHEETS_SPREADSHEET_ID: 'sheet-123'
			} as unknown as Env
		});
		expect(reports.trend.length).toBeGreaterThan(0);
		expect(reports.selected).not.toBeNull();
		expect(reports.selected?.attendanceRateText).toBeTruthy();
		expect(reports.spreadsheetUrl).toBe('https://docs.google.com/spreadsheets/d/sheet-123');
	});

	it('transitions sync_state through idle, ok, and error using an injected SheetsClient port', async () => {
		const { db, raw } = createTestDb(true);

		const unconfigured = await syncGoogleSheetsMirror(db, undefined);
		expect(unconfigured.status).toBe('idle');
		expect(unconfigured.spreadsheetUrl).toBeNull();

		const pushedCalls: Array<{ spreadsheetId: string; tabs: Array<SheetTabValues> }> = [];
		const okClient: SheetsClient = {
			pushTabs: vi.fn(async (spreadsheetId, tabs) => {
				pushedCalls.push({ spreadsheetId, tabs });
			})
		};

		const env = {
			GOOGLE_SHEETS_SPREADSHEET_ID: 'sheet-xyz'
		} as unknown as Env;

		const okResult = await syncGoogleSheetsMirror(db, env, okClient);
		expect(okResult.status).toBe('ok');
		expect(okResult.lastSyncedAt).toBeTruthy();
		expect(okResult.spreadsheetUrl).toBe('https://docs.google.com/spreadsheets/d/sheet-xyz');
		expect(pushedCalls).toHaveLength(1);
		expect(pushedCalls[0].tabs).toHaveLength(3);

		const rowAfterOk = raw
			.prepare("SELECT status, last_error FROM sync_state WHERE key = 'google_sheets'")
			.get() as { status: string; last_error: string | null };
		expect(rowAfterOk).toEqual({ status: 'ok', last_error: null });

		const failingClient: SheetsClient = {
			pushTabs: vi.fn(async () => {
				throw new Error('Sheets quota exceeded');
			})
		};
		const errResult = await syncGoogleSheetsMirror(db, env, failingClient);
		expect(errResult.status).toBe('error');
		expect(errResult.message).toContain('Sheets quota exceeded');

		const rowAfterErr = raw
			.prepare("SELECT status, last_error FROM sync_state WHERE key = 'google_sheets'")
			.get() as { status: string; last_error: string | null };
		expect(rowAfterErr).toEqual({ status: 'error', last_error: 'Sheets quota exceeded' });
	});
});
