/**
 * Normalizes a Facebook username, profile URL, or m.me URL into a clean handle for `https://m.me/<handle>`.
 */
export function normalizeMessengerHandle(raw: string | null | undefined): string | null {
	if (!raw) {return null;}
	const trimmed = raw.trim();
	if (!trimmed) {return null;}

	const strippedAt = trimmed.replace(/^@+/, '');
	try {
		if (/^https?:\/\//i.test(strippedAt)) {
			const url = new URL(strippedAt);
			const parts = url.pathname.split('/').filter(Boolean);
			if (url.hostname.includes('facebook.com') && parts[0] === 'profile.php') {
				const id = url.searchParams.get('id');
				return id ? id.trim() : null;
			}
			return parts[0] ? parts[0].trim() : null;
		}
	} catch {
		// Fall through to plain handle cleanup.
	}

	return strippedAt.replace(/^m\.me\//i, '').replace(/\/+$/, '') || null;
}
