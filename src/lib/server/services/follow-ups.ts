import type { AuthUser } from '../auth/sessions';
import type { SqlDb } from '../db/client';
import { HttpError } from '../http-error';
import type { AbsenteeStreakRow, FirstTimerWelcomeRow } from '$lib/shared/types';

export type { AbsenteeStreakRow, FirstTimerWelcomeRow };

/**
 * Computes active absentee streaks across both:
 * 1. The shared `main` stream (`event_types.streak_mode = 'main_streak'`)
 * 2. Independent per-event streams (`event_types.streak_mode = 'own_streak'`)
 *
 * `excused` logs are treated as neutral (they neither break nor increment a streak).
 * Members are suppressed while an active `member_snoozes` row covers `todayIso`
 * or when `follow_ups` already resolved the current `latestMissedServiceId`.
 */
export const ABSENTEE_STREAKS_SQL = `
WITH streak_streams AS (
	SELECT
		'main' AS streak_key,
		NULL AS event_type_id,
		COALESCE(
			(SELECT name FROM event_types WHERE streak_mode = 'main_streak' AND is_active = 1 ORDER BY sort_order ASC LIMIT 1),
			'Sunday Worship'
		) AS stream_name,
		COALESCE(
			(SELECT color FROM event_types WHERE streak_mode = 'main_streak' AND is_active = 1 ORDER BY sort_order ASC LIMIT 1),
			'emerald'
		) AS stream_color,
		COALESCE(
			(SELECT MAX(streak_threshold) FROM event_types WHERE streak_mode = 'main_streak' AND is_active = 1),
			2
		) AS streak_threshold
	WHERE EXISTS (SELECT 1 FROM event_types WHERE streak_mode = 'main_streak' AND is_active = 1)

	UNION ALL

	SELECT
		et.id AS streak_key,
		et.id AS event_type_id,
		et.name AS stream_name,
		et.color AS stream_color,
		et.streak_threshold AS streak_threshold
	FROM event_types et
	WHERE et.streak_mode = 'own_streak'
		AND et.is_active = 1
),
stream_logs AS (
	SELECT
		CASE WHEN et.streak_mode = 'main_streak' THEN 'main' ELSE et.id END AS streak_key,
		al.member_id,
		al.service_id,
		al.status,
		s.service_date,
		s.created_at AS service_created_at
	FROM attendance_logs al
	JOIN services s ON s.id = al.service_id
	JOIN event_types et ON et.id = s.event_type_id
	WHERE s.status = 'closed'
		AND et.is_active = 1
		AND et.streak_mode IN ('main_streak', 'own_streak')
		AND al.status IN ('present', 'absent')
),
last_present AS (
	SELECT
		streak_key,
		member_id,
		MAX(service_date) AS last_attended_date
	FROM stream_logs
	WHERE status = 'present'
	GROUP BY streak_key, member_id
),
trailing_absences AS (
	SELECT
		sl.streak_key,
		sl.member_id,
		sl.service_id,
		sl.service_date,
		ROW_NUMBER() OVER (
			PARTITION BY sl.streak_key, sl.member_id
			ORDER BY sl.service_date DESC, sl.service_created_at DESC
		) AS miss_rank
	FROM stream_logs sl
	LEFT JOIN last_present lp
		ON lp.streak_key = sl.streak_key
		AND lp.member_id = sl.member_id
	WHERE sl.status = 'absent'
		AND (lp.last_attended_date IS NULL OR sl.service_date > lp.last_attended_date)
),
streak_summary AS (
	SELECT
		ta.streak_key,
		ta.member_id,
		COUNT(*) AS consecutive_absent,
		MAX(CASE WHEN ta.miss_rank = 1 THEN ta.service_id END) AS latest_missed_service_id,
		MAX(CASE WHEN ta.miss_rank = 1 THEN ta.service_date END) AS latest_missed_date
	FROM trailing_absences ta
	GROUP BY ta.streak_key, ta.member_id
)
SELECT
	m.id AS memberId,
	m.full_name AS fullName,
	m.household_id AS householdId,
	h.family_name AS familyName,
	m.contact_number AS contactNumber,
	m.messenger_handle AS messengerHandle,
	ss.streak_key AS streakKey,
	st.event_type_id AS eventTypeId,
	st.stream_name AS eventTypeName,
	st.stream_color AS eventColor,
	ss.consecutive_absent AS consecutiveAbsent,
	st.streak_threshold AS streakThreshold,
	ss.latest_missed_service_id AS latestMissedServiceId,
	ss.latest_missed_date AS latestMissedDate,
	lp.last_attended_date AS lastAttendedDate
FROM streak_summary ss
JOIN streak_streams st ON st.streak_key = ss.streak_key
JOIN members m ON m.id = ss.member_id
LEFT JOIN households h ON h.id = m.household_id
LEFT JOIN last_present lp
	ON lp.streak_key = ss.streak_key
	AND lp.member_id = ss.member_id
WHERE m.is_active = 1
	AND m.role != 'first_timer'
	AND ss.consecutive_absent >= st.streak_threshold
	AND NOT EXISTS (
		SELECT 1
		FROM follow_ups fu
		WHERE fu.member_id = m.id
			AND fu.kind = 'absentee_streak'
			AND fu.streak_key = ss.streak_key
			AND fu.anchor_service_id = ss.latest_missed_service_id
	)
	AND NOT EXISTS (
		SELECT 1
		FROM member_snoozes ms
		WHERE ms.member_id = m.id
			AND ms.snoozed_until >= ?1
			AND (
				ms.event_type_id IS NULL
				OR (st.event_type_id IS NOT NULL AND ms.event_type_id = st.event_type_id)
				OR (
					st.event_type_id IS NULL
					AND ms.event_type_id IN (
						SELECT id FROM event_types WHERE streak_mode = 'main_streak' AND is_active = 1
					)
				)
			)
	)
ORDER BY ss.consecutive_absent DESC, ss.latest_missed_date DESC, m.full_name ASC
`;

/**
 * Lists recent active `first_timer` guests who checked in `present` on or after `sinceDateIso`
 * and have not yet received a `first_timer_welcome` follow-up entry.
 */
export const FIRST_TIMER_WELCOMES_SQL = `
WITH latest_visit AS (
	SELECT
		al.member_id,
		al.service_id,
		s.service_date,
		et.name AS event_type_name,
		ROW_NUMBER() OVER (
			PARTITION BY al.member_id
			ORDER BY s.service_date DESC, s.created_at DESC
		) AS visit_rank
	FROM attendance_logs al
	JOIN services s ON s.id = al.service_id
	JOIN event_types et ON et.id = s.event_type_id
	WHERE al.status = 'present'
		AND s.service_date >= ?1
)
SELECT
	m.id AS memberId,
	m.full_name AS fullName,
	m.household_id AS householdId,
	h.family_name AS familyName,
	m.contact_number AS contactNumber,
	m.messenger_handle AS messengerHandle,
	lv.service_id AS firstVisitServiceId,
	lv.service_date AS firstVisitDate,
	lv.event_type_name AS eventTypeName
FROM members m
JOIN latest_visit lv ON lv.member_id = m.id AND lv.visit_rank = 1
LEFT JOIN households h ON h.id = m.household_id
WHERE m.is_active = 1
	AND m.role = 'first_timer'
	AND NOT EXISTS (
		SELECT 1
		FROM follow_ups fu
		WHERE fu.member_id = m.id
			AND fu.kind = 'first_timer_welcome'
	)
ORDER BY lv.service_date DESC, m.full_name ASC
`;

export async function getFollowUpQueues(db: SqlDb, todayIso: string, welcomeDays = 14) {
	const cutoffDate = new Date(`${todayIso}T00:00:00.000Z`);
	cutoffDate.setUTCDate(cutoffDate.getUTCDate() - welcomeDays);
	const sinceIso = cutoffDate.toISOString().slice(0, 10);

	const [streaksRes, welcomesRes, snoozesRes] = await Promise.all([
		db.prepare(ABSENTEE_STREAKS_SQL).bind(todayIso).all<AbsenteeStreakRow>(),
		db.prepare(FIRST_TIMER_WELCOMES_SQL).bind(sinceIso).all<FirstTimerWelcomeRow>(),
		db
			.prepare(
				`SELECT ms.id, ms.member_id AS memberId, m.full_name AS fullName,
				        ms.event_type_id AS eventTypeId, et.name AS eventTypeName,
				        ms.snoozed_until AS snoozedUntil, ms.reason
				 FROM member_snoozes ms
				 JOIN members m ON m.id = ms.member_id
				 LEFT JOIN event_types et ON et.id = ms.event_type_id
				 WHERE ms.snoozed_until >= ?1
				 ORDER BY ms.snoozed_until ASC`
			)
			.bind(todayIso)
			.all<{
				id: string;
				memberId: string;
				fullName: string;
				eventTypeId: string | null;
				eventTypeName: string | null;
				snoozedUntil: string;
				reason: string | null;
			}>()
	]);

	return {
		todayIso,
		sinceIso,
		absenteeStreaks: streaksRes.results,
		firstTimerWelcomes: welcomesRes.results,
		activeSnoozes: snoozesRes.results
	};
}

export async function resolveFollowUp(
	db: SqlDb,
	actor: AuthUser,
	input: {
		memberId: string;
		kind: 'absentee_streak' | 'first_timer_welcome';
		streakKey: string;
		anchorServiceId: string;
		notes?: string | null;
	}
) {
	const id = crypto.randomUUID();
	const nowIso = new Date().toISOString();
	await db
		.prepare(
			`INSERT INTO follow_ups (id, member_id, kind, streak_key, anchor_service_id, resolved_at, resolved_by, notes)
			 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
			 ON CONFLICT(member_id, kind, streak_key, anchor_service_id) DO UPDATE SET
				resolved_at = excluded.resolved_at,
				resolved_by = excluded.resolved_by,
				notes = COALESCE(excluded.notes, follow_ups.notes)`
		)
		.bind(
			id,
			input.memberId,
			input.kind,
			input.streakKey,
			input.anchorServiceId,
			nowIso,
			actor.id,
			input.notes?.trim() || null
		)
		.run();
	return { id, resolvedAt: nowIso };
}

export async function createMemberSnooze(
	db: SqlDb,
	actor: AuthUser,
	input: {
		memberId: string;
		eventTypeId?: string | null;
		snoozedUntil: string;
		reason?: string | null;
	}
) {
	if (!/^\d{4}-\d{2}-\d{2}$/.test(input.snoozedUntil)) {
		throw new HttpError('snoozedUntil must be YYYY-MM-DD', 400);
	}
	const id = crypto.randomUUID();
	const nowIso = new Date().toISOString();
	await db
		.prepare(
			`INSERT INTO member_snoozes (id, member_id, event_type_id, snoozed_until, reason, created_by, created_at)
			 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)`
		)
		.bind(
			id,
			input.memberId,
			input.eventTypeId || null,
			input.snoozedUntil,
			input.reason?.trim() || null,
			actor.id,
			nowIso
		)
		.run();
	return { id, snoozedUntil: input.snoozedUntil };
}

export async function deleteMemberSnooze(db: SqlDb, snoozeId: string): Promise<void> {
	await db.prepare('DELETE FROM member_snoozes WHERE id = ?1').bind(snoozeId).run();
}
