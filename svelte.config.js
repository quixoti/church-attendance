import adapter from '@sveltejs/adapter-cloudflare';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';
import { renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const baseAdapter = adapter({
	fallback: 'plaintext'
});

/** @type {import('@sveltejs/kit').Adapter} */
const cloudflareWithDurableObjects = {
	name: 'cloudflare-with-durable-objects',
	async adapt(builder) {
		await baseAdapter.adapt(builder);

		const outDir = builder.getBuildDirectory('cloudflare');
		const workerFile = join(outDir, '_worker.js');
		const svelteWorkerFile = join(outDir, '_sveltekit_worker.js');

		renameSync(workerFile, svelteWorkerFile);
		writeFileSync(
			workerFile,
			[
				"export { default } from './_sveltekit_worker.js';",
				"export { AttendanceRoom } from '../../worker/attendance-room.ts';",
				''
			].join('\n')
		);
	},
	emulate: baseAdapter.emulate,
	supports: baseAdapter.supports
};

/** @type {import('@sveltejs/kit').Config} */
const config = {
	preprocess: vitePreprocess(),

	kit: {
		adapter: cloudflareWithDurableObjects
	}
};

export default config;
