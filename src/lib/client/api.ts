let unauthorizedHandler: (() => void) | null = null;

export function setUnauthorizedHandler(handler: (() => void) | null): void {
	unauthorizedHandler = handler;
}

export async function readResponseError(res: Response, fallback: string): Promise<string> {
	const raw: unknown = await res.json().catch(() => null);
	if (typeof raw === 'object' && raw !== null && 'error' in raw && typeof raw.error === 'string') {
		return raw.error;
	}
	return fallback;
}

export async function apiJson<T>(
	url: string,
	init: RequestInit = {},
	fallbackError = 'Request failed'
): Promise<T> {
	const headers = new Headers(init.headers);
	if (init.body !== undefined && !headers.has('Content-Type')) {
		headers.set('Content-Type', 'application/json');
	}
	const res = await fetch(url, { ...init, headers });
	if (!res.ok) {
		if (res.status === 401) {
			unauthorizedHandler?.();
		}
		throw new Error(await readResponseError(res, fallbackError));
	}
	return res.json<T>();
}
