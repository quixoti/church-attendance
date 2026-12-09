import cloudflare from '@cloudflare/oxlint-config';
import { defineConfig } from 'oxlint';

export default defineConfig({
	extends: [cloudflare],
	env: cloudflare.env,
	ignorePatterns: [
		...(cloudflare.ignorePatterns ?? []),
		'.svelte-kit/**',
		'.wrangler/**',
		'build/**',
		'coverage/**',
		'.agents/**',
		'.claude/**',
		'.impeccable/**',
		'.playwright/**',
		'worker-configuration.d.ts'
	],
	rules: {
		// API routes use `AuthUser | Response` early-return guards (`if (user instanceof Response)`)
		// and `SheetDialog` checks `document.activeElement instanceof HTMLElement` in a single-realm browser DOM.
		'@nkzw/no-instanceof': 'off',
		// Allow structured JSON `console.error` / `console.warn` telemetry in Worker error handlers; keep `console.log` disallowed in app code.
		'no-console': ['error', { allow: ['warn', 'error'] }]
	},
	overrides: [
		{
			files: ['**/*.svelte', '**/*.svelte.ts'],
			globals: {
				$state: 'readonly',
				$derived: 'readonly',
				$effect: 'readonly',
				$props: 'readonly',
				$bindable: 'readonly',
				$inspect: 'readonly',
				$host: 'readonly'
			}
		},
		{
			// Durable Object background alarm emits structured JSON telemetry via `console.log`.
			files: ['worker/**'],
			rules: {
				'no-console': 'off'
			}
		},
		{
			// Vitest suites and `node:sqlite` test helpers inspect untyped SQL rows and JSON fixtures directly.
			files: ['tests/**'],
			rules: {
				'quality/no-chained-type-assertions': 'off',
				'quality/no-unsafe-dictionary-type': 'off',
				'typescript/no-unsafe-type-assertion': 'off'
			}
		}
	]
});
