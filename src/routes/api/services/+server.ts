import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { requireApiUser } from '$lib/server/auth/sessions';
import { getDbOrThrow } from '$lib/server/env';
import { listServices, openOrGetService, ServiceError } from '$lib/server/services/attendance';
import { createRoomNotifier } from '$lib/server/services/room-notifier';

export const GET: RequestHandler = async (event) => {
	const user = requireApiUser(event);
	if (user instanceof Response) {return user;}

	const db = getDbOrThrow(event);
	const limit = Number(event.url.searchParams.get('limit') ?? 30);
	const services = await listServices(db, limit);
	return json({ services });
};

export const POST: RequestHandler = async (event) => {
	const user = requireApiUser(event);
	if (user instanceof Response) {return user;}

	try {
		const db = getDbOrThrow(event);
		const body = await event.request.json<{
			eventTypeId?: string;
			serviceDate?: string;
			title?: string | null;
		}>();

		const { service, created } = await openOrGetService(
			db,
			{
				eventTypeId: String(body.eventTypeId ?? ''),
				serviceDate: String(body.serviceDate ?? ''),
				title: body.title ?? null
			},
			createRoomNotifier(event.platform?.env, event.platform?.ctx)
		);

		return json({ service, created }, { status: created ? 201 : 200 });
	} catch (error) {
		if (error instanceof ServiceError) {
			return json({ error: error.message }, { status: error.status });
		}
		return json({ error: 'Failed to open service' }, { status: 500 });
	}
};
