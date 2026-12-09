import type { AttendanceRoom } from '../worker/attendance-room';
import type { AuthUser } from '$lib/server/auth/sessions';
import type { SqlDb } from '$lib/server/db/client';

// Generated Cloudflare binding types live in ../worker-configuration.d.ts (`npm run cf-typegen`).
declare global {
	namespace App {
		interface Locals {
			user: AuthUser | null;
			db: SqlDb | null;
		}
		interface Platform {
			env: Omit<Env, 'ATTENDANCE_ROOM'> & {
				ATTENDANCE_ROOM: DurableObjectNamespace<AttendanceRoom>;
			};
			ctx: ExecutionContext;
			cf?: IncomingRequestCfProperties;
		}
	}
}

export {};
