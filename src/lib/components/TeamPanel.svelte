<script lang="ts">
	import { onDestroy, onMount } from 'svelte';
	import { apiJson } from '$lib/client/api';
	import Icon from './Icon.svelte';

	interface TeamUserRow {
		id: string;
		email: string;
		displayName: string;
		role: 'usher' | 'admin';
		hasPassword: number;
		hasGoogleLinked: number;
		isActive: number;
	}

	let { googleEnabled = true }: { googleEnabled?: boolean } = $props();

	let loading = $state(true);
	let errorMsg = $state<string | null>(null);
	let users = $state<Array<TeamUserRow>>([]);

	let inviteRole = $state<'usher' | 'admin'>('usher');
	let inviteEmail = $state('');
	let generatedLink = $state<string | null>(null);
	let generatedForUserId = $state<string | null>(null);
	let resetBusyId = $state<string | null>(null);
	let copied = $state(false);
	let copiedTimer: ReturnType<typeof setTimeout> | null = null;

	onDestroy(() => {
		if (copiedTimer) {clearTimeout(copiedTimer);}
	});

	let googleEmail = $state('');
	let googleName = $state('');
	let googleRole = $state<'usher' | 'admin'>('usher');
	let busy = $state(false);
	let pendingConfirm = $state<{ userId: string; kind: 'role' | 'active' } | null>(null);

	async function loadTeam() {
		loading = true;
		errorMsg = null;
		try {
			const body = await apiJson<{ users: Array<TeamUserRow> }>(
				'/api/team',
				{ cache: 'no-store' },
				'Unable to load team'
			);
			users = body.users;
		} catch (error) {
			errorMsg = error instanceof Error ? error.message : 'Load failed';
		} finally {
			loading = false;
		}
	}

	onMount(() => {
		void loadTeam();
	});

	async function createInvite(event: SubmitEvent) {
		event.preventDefault();
		busy = true;
		errorMsg = null;
		copied = false;
		try {
			const body = await apiJson<{ inviteUrl?: string }>(
				'/api/auth/invites',
				{
					method: 'POST',
					body: JSON.stringify({
						tokenType: 'invite',
						email: inviteEmail.trim() || null,
						role: inviteRole
					})
				},
				'Could not create invite'
			);
			if (!body.inviteUrl) {throw new Error('Could not create invite');}
			generatedLink = body.inviteUrl;
			generatedForUserId = null;
			inviteEmail = '';
		} catch (error) {
			errorMsg = error instanceof Error ? error.message : 'Invite creation failed';
		} finally {
			busy = false;
		}
	}

	async function createPasswordReset(userId: string) {
		busy = true;
		resetBusyId = userId;
		copied = false;
		errorMsg = null;
		try {
			const body = await apiJson<{ inviteUrl?: string }>(
				'/api/auth/invites',
				{
					method: 'POST',
					body: JSON.stringify({ tokenType: 'password_reset', targetUserId: userId })
				},
				'Reset failed'
			);
			if (!body.inviteUrl) {throw new Error('Reset failed');}
			generatedLink = body.inviteUrl;
			generatedForUserId = userId;
		} catch (error) {
			errorMsg = error instanceof Error ? error.message : 'Reset failed';
		} finally {
			busy = false;
			resetBusyId = null;
		}
	}

	async function addGoogleAllowlist(event: SubmitEvent) {
		event.preventDefault();
		busy = true;
		errorMsg = null;
		try {
			await apiJson(
				'/api/team',
				{
					method: 'POST',
					body: JSON.stringify({
						email: googleEmail,
						displayName: googleName,
						role: googleRole
					})
				},
				'Could not add Google email'
			);
			googleEmail = '';
			googleName = '';
			await loadTeam();
		} catch (error) {
			errorMsg = error instanceof Error ? error.message : 'Allowlist update failed';
		} finally {
			busy = false;
		}
	}

	async function patchTeamUser(
		userId: string,
		patch: { isActive?: boolean; role?: 'usher' | 'admin' },
		fallbackError: string
	) {
		busy = true;
		errorMsg = null;
		pendingConfirm = null;
		try {
			await apiJson(
				`/api/team/${encodeURIComponent(userId)}`,
				{ method: 'PATCH', body: JSON.stringify(patch) },
				fallbackError
			);
			await loadTeam();
		} catch (error) {
			errorMsg = error instanceof Error ? error.message : fallbackError;
		} finally {
			busy = false;
		}
	}

	async function copyGeneratedLink() {
		if (!generatedLink) {return;}
		errorMsg = null;
		try {
			await navigator.clipboard?.writeText(generatedLink);
			copied = true;
			if (copiedTimer) {clearTimeout(copiedTimer);}
			copiedTimer = setTimeout(() => {
				copied = false;
			}, 3000);
		} catch {
			errorMsg = 'Could not copy automatically — please select and copy the link manually.';
		}
	}
</script>

<div class="flex flex-col gap-4">
	{#if errorMsg}
		<div
			role="alert"
			class="nb-card-flat flex items-center justify-between gap-2 bg-[var(--danger-fill)] p-3 text-xs font-bold text-[var(--danger-ink)]"
		>
			<span>{errorMsg}</span>
			<button
				type="button"
				onclick={() => void loadTeam()}
				class="nb-btn min-h-11 shrink-0 bg-[var(--surface-card)] px-3 text-xs font-bold text-[var(--ink-primary)]"
			>
				Retry
			</button>
		</div>
	{/if}

	{#if generatedLink && generatedForUserId === null}
		<div class="nb-card bg-[var(--accent-soft)] p-4 text-[var(--ink-primary)]">
			<p class="font-display text-sm font-extrabold">One-time invite link</p>
			<p class="mt-1 break-all font-mono text-xs">{generatedLink}</p>
			<div class="mt-3 flex items-center gap-2">
				<button
					type="button"
					onclick={copyGeneratedLink}
					class="nb-btn nb-btn-primary min-h-11 gap-1.5 px-3.5 text-xs font-extrabold"
				>
					{#if copied}
						<Icon name="check" size={15} />
					{/if}
					<span>{copied ? 'Copied!' : 'Copy Link'}</span>
				</button>
				<button
					type="button"
					onclick={() => {
						generatedLink = null;
						generatedForUserId = null;
					}}
					class="nb-btn min-h-11 bg-[var(--surface-card)] px-3 text-xs font-bold"
				>
					Dismiss
				</button>
			</div>
		</div>
	{/if}

	<!-- Invite Link Generator -->
	<form class="nb-card p-4" onsubmit={createInvite}>
		<h3 class="font-display text-base font-extrabold">Generate 1-Tap Invite Link</h3>
		<p class="mt-0.5 text-xs text-[var(--ink-muted)]">
			Send via Messenger or SMS so a volunteer sets their own password.
		</p>
		<div class="mt-3 flex flex-col gap-2.5">
			<div class="grid grid-cols-1 gap-2 sm:grid-cols-2">
				<select
					aria-label="Invite role"
					bind:value={inviteRole}
					class="nb-input min-h-11 px-3 text-base sm:text-sm"
				>
					<option value="usher">Usher (Check-In only)</option>
					<option value="admin">Admin / Pastor</option>
				</select>
				<input
					type="email"
					aria-label="Invite email (optional)"
					bind:value={inviteEmail}
					placeholder="Email (optional)"
					class="nb-input min-h-11 px-3 text-base sm:text-sm"
				/>
			</div>
			<button
				type="submit"
				disabled={busy}
				class="nb-btn nb-btn-primary min-h-11 gap-1.5 text-xs font-extrabold disabled:opacity-60"
			>
				<Icon name="plus" size={16} />
				<span>Create Invite Link</span>
			</button>
		</div>
	</form>

	{#if googleEnabled}
		<!-- Google Sign-In Allowlist -->
		<form class="nb-card p-4" onsubmit={addGoogleAllowlist}>
			<h3 class="font-display text-base font-extrabold">Allowlist Google Sign-In Email</h3>
			<p class="mt-0.5 text-xs text-[var(--ink-muted)]">
				Pre-approves a volunteer's Gmail for Continue with Google.
			</p>
			<div class="mt-3 flex flex-col gap-2.5">
				<input
					type="text"
					required
					aria-label="Volunteer name"
					bind:value={googleName}
					placeholder="Volunteer name"
					class="nb-input min-h-11 px-3.5 text-base sm:text-sm"
				/>
				<div class="grid grid-cols-1 gap-2 sm:grid-cols-3">
					<input
						type="email"
						required
						aria-label="Volunteer Gmail address"
						bind:value={googleEmail}
						placeholder="volunteer@gmail.com"
						class="nb-input min-h-11 px-3.5 text-base sm:col-span-2 sm:text-sm"
					/>
					<select
						aria-label="Google user role"
						bind:value={googleRole}
						class="nb-input min-h-11 px-2.5 text-base sm:text-sm"
					>
						<option value="usher">Usher</option>
						<option value="admin">Admin</option>
					</select>
				</div>
				<button
					type="submit"
					disabled={busy}
					class="nb-btn min-h-11 gap-2 bg-[var(--surface-subtle)] text-xs font-bold"
				>
					<Icon name="google" size={15} />
					<span>Add to Allowlist</span>
				</button>
			</div>
		</form>
	{/if}

	<!-- Team Directory -->
	{#if loading}
		<div class="nb-card-flat py-8 text-center text-sm font-semibold text-[var(--ink-muted)]">
			Loading team...
		</div>
	{:else}
		<div class="flex flex-col gap-2.5">
			{#each users as u (u.id)}
				<div class="nb-card p-4 {u.isActive ? '' : 'opacity-65'}">
					<div class="flex items-start justify-between gap-2">
						<div class="min-w-0">
							<p class="truncate text-sm font-extrabold">{u.displayName}</p>
							<p class="mt-0.5 truncate text-xs text-[var(--ink-muted)]">
								{u.email} · {u.role === 'admin' ? 'Pastor / Admin' : 'Usher'}
								{u.hasGoogleLinked ? ' · Google' : ''}
								{u.hasPassword ? ' · Password' : ''}
							</p>
						</div>
						<span
							class="nb-pill shrink-0 px-2.5 py-0.5 text-[11px] font-extrabold {u.isActive
								? 'bg-[var(--accent-soft)] text-[var(--ink-primary)]'
								: 'bg-[var(--surface-subtle)] text-[var(--ink-muted)]'}"
						>
							{u.isActive ? 'Active' : 'Disabled'}
						</span>
					</div>

					<div class="mt-3 flex flex-wrap gap-2">
						<button
							type="button"
							disabled={busy}
							onclick={() => createPasswordReset(u.id)}
							class="nb-btn min-h-11 bg-[var(--surface-card)] px-3 text-xs font-bold disabled:opacity-60"
						>
							{resetBusyId === u.id ? 'Creating...' : 'Reset Link'}
						</button>
						<button
							type="button"
							disabled={busy}
							onclick={() => (pendingConfirm = { userId: u.id, kind: 'role' })}
							class="nb-btn min-h-11 bg-[var(--surface-card)] px-3 text-xs font-bold disabled:opacity-60"
						>
							Make {u.role === 'admin' ? 'Usher' : 'Admin'}
						</button>
						<button
							type="button"
							disabled={busy}
							onclick={() => (pendingConfirm = { userId: u.id, kind: 'active' })}
							class="nb-btn min-h-11 px-3 text-xs font-extrabold disabled:opacity-60 {u.isActive
								? 'bg-[var(--gold-fill)] text-[var(--gold-ink)]'
								: 'bg-[var(--accent-soft)] text-[var(--ink-primary)]'}"
						>
							{u.isActive ? 'Deactivate' : 'Reactivate'}
						</button>
					</div>

					{#if generatedLink && generatedForUserId === u.id}
						<div class="mt-3 rounded-xl border-2 border-[var(--surface-border)] bg-[var(--accent-soft)] p-3 text-xs text-[var(--ink-primary)]">
							<p class="font-extrabold">One-time password reset link</p>
							<p class="mt-1 break-all font-mono">{generatedLink}</p>
							<div class="mt-2.5 flex items-center gap-2">
								<button
									type="button"
									onclick={copyGeneratedLink}
									class="nb-btn nb-btn-primary min-h-11 gap-1.5 px-3 text-xs font-extrabold"
								>
									{#if copied}
										<Icon name="check" size={14} />
									{/if}
									<span>{copied ? 'Copied!' : 'Copy Link'}</span>
								</button>
								<button
									type="button"
									onclick={() => {
										generatedLink = null;
										generatedForUserId = null;
									}}
									class="nb-btn min-h-11 bg-[var(--surface-card)] px-3 text-xs font-bold"
								>
									Dismiss
								</button>
							</div>
						</div>
					{/if}

					{#if pendingConfirm?.userId === u.id}
						<div class="mt-3 rounded-xl border-2 border-[var(--surface-border)] bg-[var(--gold-fill)] p-3 text-xs text-[var(--gold-ink)]">
							<p class="font-bold">
								{#if pendingConfirm.kind === 'role'}
									Change {u.displayName}'s role to {u.role === 'admin' ? 'Usher' : 'Pastor / Admin'}?
								{:else}
									{u.isActive ? `Deactivate ${u.displayName}'s access?` : `Reactivate ${u.displayName}'s access?`}
								{/if}
							</p>
							<div class="mt-2 flex gap-2">
								<button
									type="button"
									onclick={() => (pendingConfirm = null)}
									class="nb-btn min-h-11 bg-[var(--surface-card)] px-3 text-xs font-bold text-[var(--ink-primary)]"
								>
									Cancel
								</button>
								<button
									type="button"
									onclick={async () => {
										if (pendingConfirm?.kind === 'role') {
											await patchTeamUser(
												u.id,
												{ role: u.role === 'admin' ? 'usher' : 'admin' },
												'Could not change role'
											);
										} else if (pendingConfirm?.kind === 'active') {
											await patchTeamUser(u.id, { isActive: !u.isActive }, 'Could not update user');
										}
									}}
									class="nb-btn-primary min-h-11 px-3 text-xs font-extrabold"
								>
									Confirm
								</button>
							</div>
						</div>
					{/if}
				</div>
			{/each}
		</div>
	{/if}
</div>
