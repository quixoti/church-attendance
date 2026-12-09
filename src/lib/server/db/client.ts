/**
 * Minimal async SQLite/D1 adapter interface so server repositories and domain services
 * run identically against Cloudflare D1 in production and `node:sqlite` in Vitest.
 */
export interface SqlStatementResult {
	changes?: number;
}

export interface SqlPrepared {
	bind(...params: Array<unknown>): SqlPrepared;
	all<T>(): Promise<{ results: Array<T> }>;
	first<T>(): Promise<T | null>;
	run(): Promise<SqlStatementResult>;
}

export interface SqlDb {
	prepare(query: string): SqlPrepared;
	batch<T = unknown>(statements: Array<SqlPrepared>): Promise<Array<T>>;
}

export function asSqlDb(d1: D1Database): SqlDb {
	// Cloudflare D1Database structurally matches SqlDb at runtime; adapter interface swaps in node:sqlite for tests.
	// oxlint-disable-next-line quality/no-chained-type-assertions, typescript/no-unsafe-type-assertion
	return d1 as unknown as SqlDb;
}
