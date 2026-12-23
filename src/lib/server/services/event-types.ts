import type { SqlDb } from '../db/client';
import { HttpError } from '../http-error';
import { emitRosterUpdated, noopRoomNotifier } from './room-notifier';
import type { RoomNotifier } from './room-notifier';

export interface EventTypeAdminRow {
	id: string;
	name: string;
	color: string;
	defaultWeekday: number | null;
	closeBehavior: 'infer_absent' | 'present_only';
	streakMode: 'none' | 'main_streak' | 'own_streak';
	streakThreshold: number;
	includeRegularVisitors: number;
	audienceScope: 'all_eligible' | 'assigned_group';
	sortOrder: number;
	isActive: number;
	createdAt: string;
}

export async function listEventTypes(db: SqlDb) {
	const [typesRes, membersRes] = await Promise.all([
		db
			.prepare(
				`SELECT id, name, color, default_weekday AS defaultWeekday, close_behavior AS closeBehavior,
				        streak_mode AS streakMode, streak_threshold AS streakThreshold,
				        include_regular_visitors AS includeRegularVisitors, audience_scope AS audienceScope,
				        sort_order AS sortOrder, is_active AS isActive, created_at AS createdAt
				 FROM event_types
				 ORDER BY is_active DESC, sort_order ASC, name ASC`
			)
			.all<EventTypeAdminRow>(),
		db
			.prepare('SELECT event_type_id AS eventTypeId, member_id AS memberId FROM event_type_members')
			.all<{ eventTypeId: string; memberId: string }>()
	]);

	return {
		eventTypes: typesRes.results,
		eventTypeMembers: membersRes.results
	};
}

export async function createEventType(
	db: SqlDb,
	input: {
		name?: string;
		color?: string;
		defaultWeekday?: number | null;
		closeBehavior?: 'infer_absent' | 'present_only';
		streakMode?: 'none' | 'main_streak' | 'own_streak';
		streakThreshold?: number;
		includeRegularVisitors?: boolean;
		audienceScope?: 'all_eligible' | 'assigned_group';
	},
	notifier: RoomNotifier = noopRoomNotifier
) {
	const name = String(input.name ?? '').trim();
	if (!name) {
		throw new HttpError('Event type name is required', 400);
	}

	const id = crypto.randomUUID();
	const nowIso = new Date().toISOString();
	const closeBehavior = input.closeBehavior === 'present_only' ? 'present_only' : 'infer_absent';
	const streakMode =
		input.streakMode === 'main_streak' || input.streakMode === 'own_streak'
			? input.streakMode
			: 'none';
	const streakThreshold = Math.max(1, Math.min(12, Number(input.streakThreshold ?? 2) || 2));
	const defaultWeekday =
		input.defaultWeekday === null || input.defaultWeekday === undefined
			? null
			: Math.max(0, Math.min(6, Number(input.defaultWeekday)));
	const audienceScope = input.audienceScope === 'assigned_group' ? 'assigned_group' : 'all_eligible';

	await db
		.prepare(
			`INSERT INTO event_types (
				id, name, color, default_weekday, close_behavior, streak_mode,
				streak_threshold, include_regular_visitors, audience_scope, sort_order, is_active, created_at
			) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 10, 1, ?10)`
		)
		.bind(
			id,
			name,
			input.color?.trim() || 'teal',
			defaultWeekday,
			closeBehavior,
			streakMode,
			streakThreshold,
			input.includeRegularVisitors ? 1 : 0,
			audienceScope,
			nowIso
		)
		.run();

	await emitRosterUpdated(notifier, true);
	return { id, name };
}

export async function updateEventType(
	db: SqlDb,
	eventTypeId: string,
	patch: Partial<{
		name: string;
		color: string;
		defaultWeekday: number | null;
		closeBehavior: 'infer_absent' | 'present_only';
		streakMode: 'none' | 'main_streak' | 'own_streak';
		streakThreshold: number;
		includeRegularVisitors: boolean;
		audienceScope: 'all_eligible' | 'assigned_group';
		isActive: boolean;
	}>,
	notifier: RoomNotifier = noopRoomNotifier
): Promise<void> {
	const existing = await db
		.prepare(
			`SELECT id, name, color, default_weekday AS defaultWeekday, close_behavior AS closeBehavior,
			        streak_mode AS streakMode, streak_threshold AS streakThreshold,
			        include_regular_visitors AS includeRegularVisitors, audience_scope AS audienceScope,
			        is_active AS isActive
			 FROM event_types WHERE id = ?1 LIMIT 1`
		)
		.bind(eventTypeId)
		.first<{
			id: string;
			name: string;
			color: string;
			defaultWeekday: number | null;
			closeBehavior: 'infer_absent' | 'present_only';
			streakMode: 'none' | 'main_streak' | 'own_streak';
			streakThreshold: number;
			includeRegularVisitors: number;
			audienceScope: 'all_eligible' | 'assigned_group';
			isActive: number;
		}>();

	if (!existing) {
		throw new HttpError('Event type not found', 404);
	}

	const name = (patch.name ?? existing.name).trim();
	if (!name) {
		throw new HttpError('name cannot be empty', 400);
	}

	await db
		.prepare(
			`UPDATE event_types
			 SET name = ?2, color = ?3, default_weekday = ?4, close_behavior = ?5,
			     streak_mode = ?6, streak_threshold = ?7, include_regular_visitors = ?8,
			     audience_scope = ?9, is_active = ?10
			 WHERE id = ?1`
		)
		.bind(
			existing.id,
			name,
			(patch.color ?? existing.color).trim() || 'emerald',
			patch.defaultWeekday !== undefined ? patch.defaultWeekday : existing.defaultWeekday,
			patch.closeBehavior ?? existing.closeBehavior,
			patch.streakMode ?? existing.streakMode,
			Math.max(1, Math.min(12, Number(patch.streakThreshold ?? existing.streakThreshold) || 2)),
			patch.includeRegularVisitors !== undefined
				? patch.includeRegularVisitors
					? 1
					: 0
				: existing.includeRegularVisitors,
			patch.audienceScope ?? existing.audienceScope,
			patch.isActive !== undefined ? (patch.isActive ? 1 : 0) : existing.isActive
		)
		.run();

	await emitRosterUpdated(notifier, true);
}

export async function replaceEventTypeMembers(
	db: SqlDb,
	eventTypeId: string,
	rawMemberIds: Array<string>,
	notifier: RoomNotifier = noopRoomNotifier
): Promise<{ count: number }> {
	const memberIds = Array.from(
		new Set((Array.isArray(rawMemberIds) ? rawMemberIds : []).filter(Boolean))
	);

	const statements = [
		db.prepare('DELETE FROM event_type_members WHERE event_type_id = ?1').bind(eventTypeId),
		...memberIds.map((memberId) =>
			db
				.prepare('INSERT OR IGNORE INTO event_type_members (event_type_id, member_id) VALUES (?1, ?2)')
				.bind(eventTypeId, memberId)
		)
	];

	await db.batch(statements);
	await emitRosterUpdated(notifier, false);
	return { count: memberIds.length };
}
