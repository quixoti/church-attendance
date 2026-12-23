import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { requireApiAdmin } from '$lib/server/auth/sessions';
import { getDbOrThrow } from '$lib/server/env';
import { HttpError } from '$lib/server/http-error';
import { createMemberSnooze } from '$lib/server/services/follow-ups';

export const POST: RequestHandler = async (event) => {
	const admin = requireApiAdmin(event);
	if (admin instanceof Response) {return admin;}

	try {
		const db = getDbOrThrow(event);
		const body = await event.request.json<{
			memberId?: string;
			eventTypeId?: string | null;
			snoozedUntil?: string;
			reason?: string | null;
		}>();

		if (!body.memberId || !body.snoozedUntil) {
			return json({ error: 'memberId and snoozedUntil are required' }, { status: 400 });
		}

		const created = await createMemberSnooze(db, admin, {
			memberId: body.memberId,
			eventTypeId: body.eventTypeId ?? null,
			snoozedUntil: body.snoozedUntil,
			reason: body.reason ?? null
		});

		return json(created, { status: 201 });
	} catch (error) {
		if (error instanceof HttpError) {
			return json({ error: error.message }, { status: error.status });
		}
		return json({ error: 'Failed to save snooze' }, { status: 500 });
	}
};
