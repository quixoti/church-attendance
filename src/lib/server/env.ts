import type { RequestEvent } from '@sveltejs/kit';
import type { SqlDb } from './db/client';

export interface RuntimeSecrets {
	BOOTSTRAP_SECRET?: string;
	GOOGLE_CLIENT_ID?: string;
	GOOGLE_CLIENT_SECRET?: string;
	GOOGLE_SHEETS_SPREADSHEET_ID?: string;
	GOOGLE_SERVICE_ACCOUNT_EMAIL?: string;
	GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY?: string;
}

function readOptionalSecret(entries: Map<string, unknown>, key: keyof RuntimeSecrets): string | undefined {
	const value = entries.get(key);
	return typeof value === 'string' ? value : undefined;
}

export function getSecrets(env: Env | undefined): RuntimeSecrets {
	if (!env) {return {};}
	const entries = new Map<string, unknown>(Object.entries(env));
	return {
		BOOTSTRAP_SECRET: readOptionalSecret(entries, 'BOOTSTRAP_SECRET'),
		GOOGLE_CLIENT_ID: readOptionalSecret(entries, 'GOOGLE_CLIENT_ID'),
		GOOGLE_CLIENT_SECRET: readOptionalSecret(entries, 'GOOGLE_CLIENT_SECRET'),
		GOOGLE_SHEETS_SPREADSHEET_ID: readOptionalSecret(entries, 'GOOGLE_SHEETS_SPREADSHEET_ID'),
		GOOGLE_SERVICE_ACCOUNT_EMAIL: readOptionalSecret(entries, 'GOOGLE_SERVICE_ACCOUNT_EMAIL'),
		GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY: readOptionalSecret(
			entries,
			'GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY'
		)
	};
}

export function getDbOrThrow(event: RequestEvent): SqlDb {
	if (!event.locals.db) {
		throw new Error('D1 database binding (DB) is not available');
	}
	return event.locals.db;
}
