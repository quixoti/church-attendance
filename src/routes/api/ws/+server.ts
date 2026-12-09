import type { RequestHandler } from './$types';
import { requireApiUser } from '$lib/server/auth/sessions';

export const GET: RequestHandler = async (event) => {
	const user = requireApiUser(event);
	if (user instanceof Response) {return user;}

	const ns = event.platform?.env?.ATTENDANCE_ROOM;
	if (!ns) {
		return new Response('Realtime room unavailable', { status: 503 });
	}

	const headers = new Headers(event.request.headers);
	headers.set('X-User-Id', user.id);
	headers.set('X-User-Name', user.displayName);
	headers.set('X-User-Role', user.role);

	const forwarded = new Request(event.request.url, {
		method: 'GET',
		headers
	});

	return ns.getByName('main-church').fetch(forwarded);
};
