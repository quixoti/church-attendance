#!/usr/bin/env node
import { spawn, spawnSync } from 'node:child_process';
import { closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const WRANGLER_BIN = resolve('node_modules/wrangler/bin/wrangler.js');
const VITE_BIN = resolve('node_modules/vite/bin/vite.js');
const WORKER_ENTRY = resolve('.svelte-kit/cloudflare/_worker.js');
const SEED_FILE = resolve('seed/dev-seed.sql');
const LATEST_POINTER = join(tmpdir(), 'church-attendance-verify-latest.txt');

function parseArgs(argv) {
	const [subcommand = '', ...rest] = argv;
	const flags = {};
	for (let i = 0; i < rest.length; i += 1) {
		const token = rest[i];
		if (!token.startsWith('--')) {continue;}
		const eqIdx = token.indexOf('=');
		if (eqIdx !== -1) {
			flags[token.slice(2, eqIdx)] = token.slice(eqIdx + 1);
		} else {
			const next = rest[i + 1];
			if (next && !next.startsWith('--')) {
				flags[token.slice(2)] = next;
				i += 1;
			} else {
				flags[token.slice(2)] = true;
			}
		}
	}
	return { subcommand, flags };
}

function runDirFor(runId) {
	return join(tmpdir(), `church-attendance-verify-${runId}`);
}

function stateFileFor(runId) {
	return join(runDirFor(runId), 'state.json');
}

function resolveRunId(flags) {
	if (typeof flags['run-id'] === 'string' && flags['run-id'].trim()) {
		return flags['run-id'].trim();
	}
	if (existsSync(LATEST_POINTER)) {
		const latest = readFileSync(LATEST_POINTER, 'utf8').trim();
		if (latest) {return latest;}
	}
	throw new Error('No --run-id provided and no active verification run found.');
}

function loadState(runId) {
	const file = stateFileFor(runId);
	if (!existsSync(file)) {
		throw new Error(`Verification state file missing: ${file}`);
	}
	return JSON.parse(readFileSync(file, 'utf8'));
}

function isPidAlive(pid) {
	try {
		process.kill(pid, 0);
		return true;
	} catch {
		return false;
	}
}

async function probeEndpoint(url, unseeded = false) {
	try {
		const pagePath = unseeded ? '/setup' : '/login';
		const pageRes = await fetch(`${url}${pagePath}`, { redirect: 'manual' });
		const pageHtml = pageRes.status === 200 ? await pageRes.text() : '';
		const meRes = await fetch(`${url}/api/auth/me`, { redirect: 'manual' });
		const meJson = meRes.status === 200 ? await meRes.json().catch(() => null) : null;
		return {
			reachable: true,
			loginStatus: pageRes.status,
			probedPath: pagePath,
			hasAppTitle: pageHtml.includes('Church Attendance'),
			meStatus: meRes.status,
			meUser: meJson && 'user' in meJson ? meJson.user : 'missing',
			needsBootstrap: meJson?.needsBootstrap ?? null
		};
	} catch {
		return { reachable: false };
	}
}

function runSyncOrThrow(cmd, args, env, label) {
	const res = spawnSync(cmd, args, {
		encoding: 'utf8',
		env,
		stdio: ['ignore', 'pipe', 'pipe']
	});
	if (res.status !== 0) {
		throw new Error(`${label} failed (exit ${res.status}):\n${res.stdout}\n${res.stderr}`);
	}
	return res;
}

async function waitForReady(url, childPid, expectedNeedsBootstrap, timeoutMs = 45_000) {
	const deadline = Date.now() + timeoutMs;
	while (Date.now() < deadline) {
		if (!isPidAlive(childPid)) {
			throw new Error(`wrangler dev exited prematurely (pid ${childPid}). Check wrangler.log.`);
		}
		const probe = await probeEndpoint(url, expectedNeedsBootstrap);
		if (
			probe.reachable &&
			probe.loginStatus === 200 &&
			probe.hasAppTitle &&
			probe.meStatus === 200 &&
			probe.needsBootstrap === expectedNeedsBootstrap
		) {
			return probe;
		}
		await new Promise((r) => setTimeout(r, 400));
	}
	throw new Error(`Timed out waiting for ${url} to pass login + D1 health check (needsBootstrap=${expectedNeedsBootstrap}).`);
}

async function cmdLaunch(flags) {
	const port = Number(flags.port ?? 8799);
	if (!Number.isInteger(port) || port <= 0) {
		throw new Error(`Invalid port: ${flags.port}`);
	}

	const runId =
		typeof flags['run-id'] === 'string' && flags['run-id'].trim()
			? flags['run-id'].trim()
			: `${Date.now()}`;
	const runDir = runDirFor(runId);
	const persistDir = join(runDir, 'persist');
	const evidenceDir =
		typeof flags['evidence-dir'] === 'string' && flags['evidence-dir'].trim()
			? resolve(flags['evidence-dir'])
			: join(tmpdir(), `church-attendance-proof-${runId}`);
	const xdgDir = join(runDir, 'xdg');
	const logFile = join(runDir, 'wrangler.log');
	const url = `http://127.0.0.1:${port}`;
	const sessionName = `ca-${runId}`;

	const preProbe = await probeEndpoint(url);
	if (preProbe.reachable) {
		throw new Error(`Port ${port} is already in use (${url}). Pick an unused --port or run cleanup.`);
	}

	mkdirSync(persistDir, { recursive: true });
	mkdirSync(evidenceDir, { recursive: true });
	mkdirSync(xdgDir, { recursive: true });

	const env = { ...process.env, XDG_CONFIG_HOME: xdgDir };

	if (flags.rebuild || !existsSync(WORKER_ENTRY)) {
		runSyncOrThrow(process.execPath, [VITE_BIN, 'build'], env, 'vite build');
	}

	runSyncOrThrow(
		process.execPath,
		[WRANGLER_BIN, 'd1', 'migrations', 'apply', 'DB', '--local', '--persist-to', persistDir, '-y'],
		env,
		'wrangler d1 migrations apply'
	);

	const unseeded = Boolean(flags.unseeded);
	if (!unseeded) {
		runSyncOrThrow(
			process.execPath,
			[WRANGLER_BIN, 'd1', 'execute', 'DB', '--local', '--persist-to', persistDir, '--file', SEED_FILE],
			env,
			'wrangler d1 seed'
		);
	}

	const logFd = openSync(logFile, 'w');
	const wranglerArgs = [WRANGLER_BIN, 'dev', '--port', String(port), '--ip', '127.0.0.1', '--persist-to', persistDir];
	if (unseeded) {
		wranglerArgs.push('--var', 'BOOTSTRAP_SECRET:verify-only-bootstrap-secret');
	}
	const child = spawn(process.execPath, wranglerArgs, {
		detached: true,
		env,
		stdio: ['ignore', logFd, logFd]
	});
	closeSync(logFd);
	child.unref();

	const state = {
		runId,
		pid: child.pid,
		port,
		url,
		unseeded,
		persistDir,
		evidenceDir,
		xdgDir,
		logFile,
		sessionName
	};
	writeFileSync(stateFileFor(runId), JSON.stringify(state, null, 2));
	writeFileSync(LATEST_POINTER, runId);

	try {
		await waitForReady(url, child.pid, unseeded);
	} catch (error) {
		await cmdCleanup({ 'run-id': runId });
		throw error;
	}

	console.log(JSON.stringify(state, null, 2));
}

async function cmdDoctor(flags) {
	const runId = resolveRunId(flags);
	const state = loadState(runId);
	const pidAlive = isPidAlive(state.pid);
	const persistExists = existsSync(state.persistDir);
	const workerExists = existsSync(WORKER_ENTRY);
	const expectedBootstrap = Boolean(state.unseeded);
	const probe = await probeEndpoint(state.url, expectedBootstrap);

	const healthy =
		pidAlive &&
		persistExists &&
		workerExists &&
		probe.reachable &&
		probe.loginStatus === 200 &&
		probe.hasAppTitle &&
		probe.meStatus === 200 &&
		probe.needsBootstrap === expectedBootstrap;

	const report = {
		healthy,
		runId: state.runId,
		url: state.url,
		pid: state.pid,
		pidAlive,
		persistExists,
		workerExists,
		sessionName: state.sessionName,
		evidenceDir: state.evidenceDir,
		probe
	};
	console.log(JSON.stringify(report, null, 2));
	if (!healthy) {
		process.exitCode = 1;
	}
}

function cmdQueryDb(flags) {
	const sql = typeof flags.sql === 'string' ? flags.sql.trim() : '';
	if (!sql) {
		throw new Error('Missing --sql "<query>" argument.');
	}
	const runId = resolveRunId(flags);
	const state = loadState(runId);
	const env = { ...process.env, XDG_CONFIG_HOME: state.xdgDir };
	const res = runSyncOrThrow(
		process.execPath,
		[WRANGLER_BIN, 'd1', 'execute', 'DB', '--local', '--persist-to', state.persistDir, '--json', '--command', sql],
		env,
		'wrangler d1 query-db'
	);
	console.log(res.stdout.trim());
}

async function cmdCleanup(flags) {
	const runId = resolveRunId(flags);
	const runDir = runDirFor(runId);
	const state = loadState(runId);

	// Close only this run's Playwright CLI browser session.
	if (process.platform === 'win32') {
		spawnSync('cmd.exe', ['/c', 'playwright-cli', `-s=${state.sessionName}`, 'close'], {
			stdio: 'ignore'
		});
	} else {
		spawnSync('playwright-cli', [`-s=${state.sessionName}`, 'close'], {
			stdio: 'ignore'
		});
	}

	if (isPidAlive(state.pid)) {
		if (process.platform === 'win32') {
			spawnSync('taskkill', ['/PID', String(state.pid), '/T', '/F'], { stdio: 'ignore' });
			await new Promise((r) => setTimeout(r, 450));
		} else {
			try {
				process.kill(-state.pid, 'SIGTERM');
			} catch {
				try {
					process.kill(state.pid, 'SIGTERM');
				} catch {
					// Already exited.
				}
			}
		}
	}

	let scratchRemoved = false;
	try {
		rmSync(runDir, { recursive: true, force: true, maxRetries: 6, retryDelay: 250 });
		scratchRemoved = true;
	} catch {
		scratchRemoved = !existsSync(runDir);
	}
	if (existsSync(LATEST_POINTER) && readFileSync(LATEST_POINTER, 'utf8').trim() === runId) {
		rmSync(LATEST_POINTER, { force: true });
	}

	const preservedFiles = existsSync(state.evidenceDir) ? readdirSync(state.evidenceDir) : [];
	console.log(
		JSON.stringify(
			{
				cleanedRunId: runId,
				stoppedPid: state.pid,
				scratchRemoved,
				removedScratchDir: runDir,
				evidenceDir: state.evidenceDir,
				preservedFiles
			},
			null,
			2
		)
	);
}

const { subcommand, flags } = parseArgs(process.argv.slice(2));

if (subcommand === 'launch') {
	await cmdLaunch(flags);
} else if (subcommand === 'doctor') {
	await cmdDoctor(flags);
} else if (subcommand === 'query-db') {
	cmdQueryDb(flags);
} else if (subcommand === 'cleanup') {
	await cmdCleanup(flags);
} else {
	console.error(
		'Usage: verify-app.mjs <launch|doctor|query-db|cleanup> [--port 8799] [--run-id <id>] [--unseeded] [--rebuild] [--sql "<query>"]'
	);
	process.exit(1);
}
