import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { SqlDb, SqlPrepared } from '../../src/lib/server/db/client';

class NodeSqlitePrepared implements SqlPrepared {
	constructor(
		private readonly db: DatabaseSync,
		private readonly query: string,
		private readonly params: Array<unknown> = []
	) {}

	bind(...params: Array<unknown>): SqlPrepared {
		return new NodeSqlitePrepared(this.db, this.query, params);
	}

	async all<T>(): Promise<{ results: Array<T> }> {
		const stmt = this.db.prepare(this.query);
		const results = stmt.all(...this.params) as unknown as Array<T>;
		return { results };
	}

	async first<T>(): Promise<T | null> {
		const stmt = this.db.prepare(this.query);
		const row = stmt.get(...this.params) as unknown as T | undefined;
		return row ?? null;
	}

	async run() {
		const stmt = this.db.prepare(this.query);
		const res = stmt.run(...this.params);
		return { changes: res.changes };
	}
}

export interface TestDbContext {
	db: SqlDb;
	raw: DatabaseSync;
}

export function createTestDb(withDevSeed = false): TestDbContext {
	const raw = new DatabaseSync(':memory:');
	const migrationSql = readFileSync(resolve('migrations/0001_initial_schema.sql'), 'utf8');
	raw.exec(migrationSql);
	if (withDevSeed) {
		const seedSql = readFileSync(resolve('seed/dev-seed.sql'), 'utf8');
		raw.exec(seedSql);
	}

	const db: SqlDb = {
		prepare(query: string) {
			return new NodeSqlitePrepared(raw, query);
		},
		async batch<T = unknown>(statements: Array<SqlPrepared>): Promise<Array<T>> {
			raw.exec('BEGIN');
			try {
				const out: Array<T> = [];
				for (const stmt of statements) {
					out.push((await stmt.run()) as unknown as T);
				}
				raw.exec('COMMIT');
				return out;
			} catch (error) {
				raw.exec('ROLLBACK');
				throw error;
			}
		}
	};

	return { db, raw };
}
