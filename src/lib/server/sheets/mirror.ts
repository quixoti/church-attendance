import type { SqlDb } from '../db/client';
import { getSecrets } from '../env';
import { createGoogleSheetsClient } from './google-client';
import type { SheetsClient, SheetTabValues } from './google-client';

interface ServiceSummarySource {
	id: string;
	serviceDate: string;
	eventTypeName: string;
	status: 'open' | 'closed';
	closeBehavior: 'infer_absent' | 'present_only';
}

interface MemberSource {
	id: string;
	fullName: string;
	familyName: string | null;
	role: string;
	contactNumber: string | null;
	messengerHandle: string | null;
}

interface LogSource {
	serviceId: string;
	memberId: string;
	status: 'present' | 'absent' | 'excused';
	isLate: number;
}

export interface ServiceReportRow {
	serviceId: string;
	serviceDate: string;
	title: string | null;
	status: 'open' | 'closed';
	eventTypeId: string;
	eventTypeName: string;
	eventColor: string;
	totalPresent: number;
	membersPresent: number;
	regularVisitorsPresent: number;
	firstTimersPresent: number;
	totalAbsent: number;
	totalExcused: number;
	attendanceRateText: string;
}

export interface SyncStateSummary {
	lastSyncedAt: string | null;
	status: 'idle' | 'syncing' | 'ok' | 'error';
	lastError: string | null;
}

export interface AttendanceReportsResult {
	selected: ServiceReportRow | null;
	trend: Array<ServiceReportRow>;
	sheetsSync: SyncStateSummary;
	spreadsheetUrl: string | null;
}

export interface SheetsSyncResult {
	status: 'idle' | 'ok' | 'error';
	lastSyncedAt: string | null;
	message?: string;
	spreadsheetUrl: string | null;
}

export function escapeCsvCell(value: string | number | null | undefined): string {
	const str = value === null || value === undefined ? '' : String(value);
	if (/[",\r\n]/.test(str)) {
		return `"${str.replaceAll('"', '""')}"`;
	}
	return str;
}

export function formatAttendanceCode(status: string, isLate: number): string {
	if (status === 'present') {
		return isLate ? 'P (Late)' : 'P';
	}
	if (status === 'absent') {
		return 'A';
	}
	return 'E';
}

export function formatAttendanceRateText(
	status: 'open' | 'closed',
	membersPresent: number,
	totalAbsent: number,
	openLabel = 'In progress'
): string {
	if (status === 'open' && openLabel !== 'rate') {
		return openLabel;
	}
	const denom = membersPresent + totalAbsent;
	if (denom === 0) {
		return 'Present-only';
	}
	return `${Math.round((membersPresent / denom) * 100)}%`;
}

export function buildSpreadsheetUrl(env: Env | undefined): string | null {
	const spreadsheetId = getSecrets(env).GOOGLE_SHEETS_SPREADSHEET_ID?.trim();
	return spreadsheetId
		? `https://docs.google.com/spreadsheets/d/${encodeURIComponent(spreadsheetId)}`
		: null;
}

async function loadAttendanceMatrixData(
	db: SqlDb,
	options: { serviceLimit: number; eventTypeId?: string | null }
): Promise<{
	servicesNewestFirst: Array<ServiceSummarySource>;
	servicesChronological: Array<ServiceSummarySource>;
	members: Array<MemberSource>;
	logs: Array<LogSource>;
	logMap: Map<string, string>;
}> {
	const eventTypeId = options.eventTypeId ?? null;
	const [servicesRes, membersRes, logsRes] = await Promise.all([
		db
			.prepare(
				`SELECT s.id, s.service_date AS serviceDate, et.name AS eventTypeName,
				        s.status, et.close_behavior AS closeBehavior
				 FROM services s
				 JOIN event_types et ON et.id = s.event_type_id
				 WHERE (?1 IS NULL OR s.event_type_id = ?1)
				 ORDER BY s.service_date DESC, s.created_at DESC
				 LIMIT ?2`
			)
			.bind(eventTypeId, options.serviceLimit)
			.all<ServiceSummarySource>(),
		db
			.prepare(
				`SELECT m.id, m.full_name AS fullName, h.family_name AS familyName, m.role,
				        m.contact_number AS contactNumber, m.messenger_handle AS messengerHandle
				 FROM members m
				 LEFT JOIN households h ON h.id = m.household_id
				 WHERE m.is_active = 1
				 ORDER BY COALESCE(h.family_name, '~~~') ASC, m.full_name ASC`
			)
			.all<MemberSource>(),
		db
			.prepare(
				`SELECT al.service_id AS serviceId, al.member_id AS memberId, al.status, al.is_late AS isLate
				 FROM attendance_logs al
				 WHERE al.service_id IN (
					SELECT s.id
					FROM services s
					WHERE (?1 IS NULL OR s.event_type_id = ?1)
					ORDER BY s.service_date DESC, s.created_at DESC
					LIMIT ?2
				 )`
			)
			.bind(eventTypeId, options.serviceLimit)
			.all<LogSource>()
	]);

	const servicesNewestFirst = servicesRes.results;
	const servicesChronological = [...servicesNewestFirst].reverse();
	const logMap = new Map<string, string>();
	for (const log of logsRes.results) {
		logMap.set(`${log.serviceId}:${log.memberId}`, formatAttendanceCode(log.status, log.isLate));
	}

	return {
		servicesNewestFirst,
		servicesChronological,
		members: membersRes.results,
		logs: logsRes.results,
		logMap
	};
}

/**
 * Builds the 3 read-only Google Sheets mirror tabs directly from D1.
 * Private pastoral data (`follow_ups`, `member_snoozes`) is strictly excluded.
 */
export async function buildSheetsMirrorPayload(db: SqlDb): Promise<Array<SheetTabValues>> {
	const { servicesNewestFirst, servicesChronological, members, logs, logMap } =
		await loadAttendanceMatrixData(db, { serviceLimit: 40 });

	const memberRoleById = new Map(members.map((m) => [m.id, m.role]));
	const serviceDateById = new Map(servicesNewestFirst.map((s) => [s.id, s.serviceDate]));
	const lastAttendedByMember = new Map<string, string>();

	const serviceStats = new Map<
		string,
		{
			totalPresent: number;
			membersPresent: number;
			regularVisitorsPresent: number;
			firstTimersPresent: number;
			absent: number;
			excused: number;
		}
	>();

	for (const s of servicesNewestFirst) {
		serviceStats.set(s.id, {
			totalPresent: 0,
			membersPresent: 0,
			regularVisitorsPresent: 0,
			firstTimersPresent: 0,
			absent: 0,
			excused: 0
		});
	}

	for (const log of logs) {
		const stats = serviceStats.get(log.serviceId);
		if (stats) {
			if (log.status === 'present') {
				stats.totalPresent += 1;
				const role = memberRoleById.get(log.memberId);
				if (role === 'member') {stats.membersPresent += 1;}
				else if (role === 'regular_visitor') {stats.regularVisitorsPresent += 1;}
				else if (role === 'first_timer') {stats.firstTimersPresent += 1;}
			} else if (log.status === 'absent') {
				stats.absent += 1;
			} else if (log.status === 'excused') {
				stats.excused += 1;
			}
		}

		if (log.status === 'present') {
			const sDate = serviceDateById.get(log.serviceId);
			if (sDate) {
				const prev = lastAttendedByMember.get(log.memberId);
				if (!prev || sDate > prev) {
					lastAttendedByMember.set(log.memberId, sDate);
				}
			}
		}
	}

	// Tab 1: Attendance Matrix
	const matrixRows: Array<Array<string | number>> = [
		['Event Type', '', '', ...servicesChronological.map((s) => s.eventTypeName)],
		['Service Status', '', '', ...servicesChronological.map((s) => s.status.toUpperCase())],
		[
			'Total Present',
			'',
			'',
			...servicesChronological.map((s) => serviceStats.get(s.id)?.totalPresent ?? 0)
		],
		['Full Name', 'Household', 'Role', ...servicesChronological.map((s) => s.serviceDate)]
	];

	for (const m of members) {
		matrixRows.push([
			m.fullName,
			m.familyName ?? 'Individual',
			m.role,
			...servicesChronological.map((s) => logMap.get(`${s.id}:${m.id}`) ?? '')
		]);
	}

	// Tab 2: Service Summary
	const summaryRows: Array<Array<string | number>> = [
		[
			'Date',
			'Event Type',
			'Status',
			'Total Present',
			'Members Present',
			'Regular Visitors',
			'First-Timers',
			'Absent',
			'Excused',
			'Member Rate %'
		]
	];

	for (const s of servicesNewestFirst) {
		const st = serviceStats.get(s.id);
		if (!st) {continue;}
		const rate = formatAttendanceRateText(s.status, st.membersPresent, st.absent, 'rate');
		summaryRows.push([
			s.serviceDate,
			s.eventTypeName,
			s.status.toUpperCase(),
			st.totalPresent,
			st.membersPresent,
			st.regularVisitorsPresent,
			st.firstTimersPresent,
			st.absent,
			st.excused,
			rate
		]);
	}

	// Tab 3: Directory
	const directoryRows: Array<Array<string | number>> = [
		['Full Name', 'Household', 'Role', 'Contact Number', 'Messenger Handle', 'Last Attended']
	];
	for (const m of members) {
		directoryRows.push([
			m.fullName,
			m.familyName ?? 'Individual',
			m.role,
			m.contactNumber ?? '',
			m.messengerHandle ?? '',
			lastAttendedByMember.get(m.id) ?? ''
		]);
	}

	return [
		{ title: 'Attendance Matrix', rows: matrixRows },
		{ title: 'Service Summary', rows: summaryRows },
		{ title: 'Directory', rows: directoryRows }
	];
}

export async function buildCsvMatrixExport(
	db: SqlDb,
	eventTypeId: string | null = null
): Promise<{ csv: string; filename: string }> {
	const { servicesChronological, members, logMap } = await loadAttendanceMatrixData(db, {
		serviceLimit: 24,
		eventTypeId
	});

	const header = [
		'Full Name',
		'Household',
		'Role',
		...servicesChronological.map((s) => `${s.serviceDate} (${s.eventTypeName})`)
	];
	const lines = [header.map(escapeCsvCell).join(',')];

	for (const m of members) {
		const row = [
			m.fullName,
			m.familyName ?? 'Individual',
			m.role,
			...servicesChronological.map((s) => logMap.get(`${s.id}:${m.id}`) ?? '')
		];
		lines.push(row.map(escapeCsvCell).join(','));
	}

	return {
		csv: lines.join('\r\n'),
		filename: `church-attendance-${new Date().toISOString().slice(0, 10)}.csv`
	};
}

export async function getAttendanceReports(
	db: SqlDb,
	options: {
		eventTypeId?: string | null;
		serviceId?: string | null;
		env?: Env;
	} = {}
): Promise<AttendanceReportsResult> {
	const eventTypeId = options.eventTypeId ?? null;
	const serviceId = options.serviceId ?? null;

	const [trendRes, syncRow] = await Promise.all([
		db
			.prepare(
				`SELECT
					s.id AS serviceId,
					s.service_date AS serviceDate,
					s.title,
					s.status,
					et.id AS eventTypeId,
					et.name AS eventTypeName,
					et.color AS eventColor,
					SUM(CASE WHEN al.status = 'present' THEN 1 ELSE 0 END) AS totalPresent,
					SUM(CASE WHEN al.status = 'present' AND m.role = 'member' THEN 1 ELSE 0 END) AS membersPresent,
					SUM(CASE WHEN al.status = 'present' AND m.role = 'regular_visitor' THEN 1 ELSE 0 END) AS regularVisitorsPresent,
					SUM(CASE WHEN al.status = 'present' AND m.role = 'first_timer' THEN 1 ELSE 0 END) AS firstTimersPresent,
					SUM(CASE WHEN al.status = 'absent' THEN 1 ELSE 0 END) AS totalAbsent,
					SUM(CASE WHEN al.status = 'excused' THEN 1 ELSE 0 END) AS totalExcused
				 FROM services s
				 JOIN event_types et ON et.id = s.event_type_id
				 LEFT JOIN attendance_logs al ON al.service_id = s.id
				 LEFT JOIN members m ON m.id = al.member_id
				 WHERE (?1 IS NULL OR s.event_type_id = ?1)
				 GROUP BY s.id
				 ORDER BY s.service_date DESC, s.created_at DESC
				 LIMIT 8`
			)
			.bind(eventTypeId)
			.all<Omit<ServiceReportRow, 'attendanceRateText'>>(),
		db
			.prepare(
				'SELECT last_synced_at AS lastSyncedAt, status, last_error AS lastError FROM sync_state WHERE key = ?1 LIMIT 1'
			)
			.bind('google_sheets')
			.first<SyncStateSummary>()
	]);

	const enrichedNewestFirst: Array<ServiceReportRow> = trendRes.results.map((row) => ({
		...row,
		attendanceRateText: formatAttendanceRateText(
			row.status,
			row.membersPresent ?? 0,
			row.totalAbsent ?? 0,
			'In progress'
		)
	}));

	const trend = [...enrichedNewestFirst].reverse();
	const selected =
		(serviceId ? enrichedNewestFirst.find((r) => r.serviceId === serviceId) : null) ??
		enrichedNewestFirst[0] ??
		null;

	return {
		selected,
		trend,
		sheetsSync: syncRow ?? { lastSyncedAt: null, status: 'idle', lastError: null },
		spreadsheetUrl: buildSpreadsheetUrl(options.env)
	};
}

export async function syncGoogleSheetsMirror(
	db: SqlDb,
	env: Env | undefined,
	sheetsClient?: SheetsClient
): Promise<SheetsSyncResult> {
	const secrets = getSecrets(env);
	const spreadsheetId = secrets.GOOGLE_SHEETS_SPREADSHEET_ID?.trim();
	const serviceEmail = secrets.GOOGLE_SERVICE_ACCOUNT_EMAIL?.trim();
	const privateKey = secrets.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY?.trim();
	const spreadsheetUrl = buildSpreadsheetUrl(env);

	const hasDefaultCreds = Boolean(serviceEmail && privateKey);
	if (!spreadsheetId || (!sheetsClient && !hasDefaultCreds)) {
		await db
			.prepare(
				`UPDATE sync_state
				 SET status = 'idle', last_error = NULL
				 WHERE key = 'google_sheets'`
			)
			.run();
		return {
			status: 'idle',
			lastSyncedAt: null,
			message: 'Google Sheets secrets not configured yet',
			spreadsheetUrl
		};
	}

	await db
		.prepare(`UPDATE sync_state SET status = 'syncing', last_error = NULL WHERE key = 'google_sheets'`)
		.run();

	try {
		const client =
			sheetsClient ?? createGoogleSheetsClient(serviceEmail ?? '', privateKey ?? '');
		const tabs = await buildSheetsMirrorPayload(db);
		await client.pushTabs(spreadsheetId, tabs);

		const syncedAt = new Date().toISOString();
		await db
			.prepare(
				`UPDATE sync_state
				 SET status = 'ok', last_synced_at = ?1, last_error = NULL
				 WHERE key = 'google_sheets'`
			)
			.bind(syncedAt)
			.run();

		return { status: 'ok', lastSyncedAt: syncedAt, spreadsheetUrl };
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		console.error(JSON.stringify({ message: 'google_sheets_sync_failed', error: message }));
		await db
			.prepare(`UPDATE sync_state SET status = 'error', last_error = ?1 WHERE key = 'google_sheets'`)
			.bind(message.slice(0, 500))
			.run();
		return { status: 'error', lastSyncedAt: null, message, spreadsheetUrl };
	}
}
