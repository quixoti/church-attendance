import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { requireApiAdmin } from '$lib/server/auth/sessions';
import { getDbOrThrow } from '$lib/server/env';
import { getFollowUpQueues, resolveFollowUp } from '$lib/server/services/follow-ups';

export const GET: RequestHandler = async (event) => {
	const admin = requireApiAdmin(event);
	if (admin instanceof Response) {return admin;}

	const db = getDbOrThrow(event);
	const todayIso =
		event.url.searchParams.get('today') ?? new Date().toISOString().slice(0, 10);
	const data = await getFollowUpQueues(db, todayIso);
	return json(data);
};

export const POST: RequestHandler = async (event) => {
	const admin = requireApiAdmin(event);
	if (admin instanceof Response) {return admin;}

	const db = getDbOrThrow(event);
	const body = await event.request.json<{
		memberId?: string;
		kind?: 'absentee_streak' | 'first_timer_welcome';
		streakKey?: string;
		anchorServiceId?: string;
		notes?: string | null;
	}>();

	if (!body.memberId || !body.kind || !body.streakKey || !body.anchorServiceId) {
		return json(
			{ error: 'memberId, kind, streakKey, and anchorServiceId are required' },
			{ status: 400 }
		);
	}

	const saved = await resolveFollowUp(db, admin, {
		memberId: body.memberId,
		kind: body.kind === 'first_timer_welcome' ? 'first_timer_welcome' : 'absentee_streak',
		streakKey: body.streakKey,
		anchorServiceId: body.anchorServiceId,
		notes: body.notes ?? null
	});

	return json(saved, { status: 201 });
};
