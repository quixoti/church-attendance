declare module 'node:sqlite' {
	export class StatementSync {
		all(...params: Array<unknown>): Array<Record<string, unknown>>;
		get(...params: Array<unknown>): Record<string, unknown> | undefined;
		run(...params: Array<unknown>): { changes: number; lastInsertRowid: number | bigint };
	}

	export class DatabaseSync {
		constructor(path: string);
		exec(sql: string): void;
		prepare(sql: string): StatementSync;
		close(): void;
	}
}
