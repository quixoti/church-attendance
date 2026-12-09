/// <reference types="@sveltejs/kit" />
/// <reference no-default-lib="true"/>
/// <reference lib="esnext" />
/// <reference lib="webworker" />

import { build, files, version } from '$service-worker';

// SvelteKit tsconfig shares DOM Window `self` with ServiceWorkerGlobalScope across src/**/*.ts.
// oxlint-disable-next-line quality/no-chained-type-assertions, typescript/no-unsafe-type-assertion
const sw = self as unknown as ServiceWorkerGlobalScope;
const CACHE_NAME = `church-attendance-${version}`;
const PRECACHE_ASSETS = [...build, ...files];

sw.addEventListener('install', (event) => {
	event.waitUntil(
		caches
			.open(CACHE_NAME)
			.then((cache) => cache.addAll(PRECACHE_ASSETS))
			.then(() => sw.skipWaiting())
	);
});

sw.addEventListener('activate', (event) => {
	event.waitUntil(
		caches
			.keys()
			.then((keys) =>
				Promise.all(
					keys
						.filter((key) => key.startsWith('church-attendance-') && key !== CACHE_NAME)
						.map((key) => caches.delete(key))
				)
			)
			.then(() => sw.clients.claim())
	);
});

sw.addEventListener('fetch', (event) => {
	const { request } = event;
	if (request.method !== 'GET') {return;}

	const url = new URL(request.url);
	if (url.origin !== sw.location.origin) {return;}
	if (url.pathname.startsWith('/api/')) {return;}

	// Static immutable assets and files: cache-first
	if (PRECACHE_ASSETS.includes(url.pathname)) {
		event.respondWith(
			caches.match(request).then((cached) => cached ?? fetch(request))
		);
		return;
	}

	// App navigation (or post-login shell warm) requests: network-first, updating cached shell for offline cold-start
	if (request.mode === 'navigate' || (url.pathname === '/' && request.headers.get('x-ca-shell-warm') === '1')) {
		event.respondWith(
			fetch(request)
				.then((response) => {
					const finalPath = response.url ? new URL(response.url).pathname : url.pathname;
					if (response.ok && !response.redirected && url.pathname === '/' && finalPath === '/') {
						const copy = response.clone();
						void caches.open(CACHE_NAME).then((cache) => cache.put('/', copy));
					}
					return response;
				})
				.catch(async () => {
					const exact = await caches.match(request);
					if (exact) {return exact;}
					const shell = await caches.match('/');
					return shell ?? new Response('Offline', { status: 503 });
				})
		);
	}
});
