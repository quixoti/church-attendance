<script lang="ts">
	import { syncStore } from '$lib/client/sync-store.svelte';
	import { normalizeMessengerHandle } from '$lib/shared/contact';
	import { getEventColorHex } from '$lib/shared/event-colors';
	import { formatMemberRole } from '$lib/shared/types';
	import Icon from './Icon.svelte';
	import SheetDialog from './SheetDialog.svelte';

	interface ProfilePayload {
		member: {
			id: string;
			householdId: string | null;
			familyName: string | null;
			fullName: string;
			role: 'member' | 'regular_visitor' | 'first_timer';
			contactNumber: string | null;
			messengerHandle: string | null;
			isActive: number;
		};
		stats: {
			presentCount: number | null;
			absentCount: number | null;
			attendanceRate: number | null;
			lastAttendedDate: string | null;
		};
		history: Array<{
			serviceId: string;
			serviceDate: string;
			title: string | null;
			eventTypeId: string;
			eventTypeName: string;
			eventColor: string;
			status: 'present' | 'absent' | 'excused';
			isLate: number;
		}>;
		followUps: Array<{
			id: string;
			kind: string;
			streakKey: string;
			resolvedAt: string;
			notes: string | null;
			resolvedByName: string;
		}>;
		snoozes: Array<{
			id: string;
			eventTypeName: string | null;
			snoozedUntil: string;
			reason: string | null;
		}>;
	}

	let {
		memberId = null,
		onClose
	}: {
		memberId: string | null;
		onClose: () => void;
	} = $props();

	let loading = $state(false);
	let errorMsg = $state<string | null>(null);
	let offlineLimited = $state(false);
	let profile = $state<ProfilePayload | null>(null);
	let reloadTick = $state(0);

	function buildOfflineProfile(id: string): ProfilePayload | null {
		const m = syncStore.projected.members.find((row) => row.id === id);
		if (!m) {return null;}
		const fam = m.householdId
			? (syncStore.projected.households.find((h) => h.id === m.householdId)?.familyName ?? null)
			: null;
		return {
			member: {
				id: m.id,
				householdId: m.householdId,
				familyName: fam,
				fullName: m.fullName,
				role: m.role,
				contactNumber: m.contactNumber,
				messengerHandle: m.messengerHandle,
				isActive: 1
			},
			stats: { attendanceRate: null, presentCount: null, absentCount: null, lastAttendedDate: null },
			history: [],
			followUps: [],
			snoozes: []
		};
	}

	$effect(() => {
		const _tick = reloadTick;
		if (!memberId) {
			profile = null;
			offlineLimited = false;
			errorMsg = null;
			return;
		}
		const id = memberId;
		let cancelled = false;
		errorMsg = null;
		offlineLimited = false;

		if (!syncStore.online) {
			profile = buildOfflineProfile(id);
			offlineLimited = true;
			loading = false;
			if (!profile) {
				errorMsg = 'Offline — reconnect to load this profile.';
			}
			return;
		}

		loading = true;
		fetch(`/api/members/${encodeURIComponent(id)}/profile`)
			.then(async (res) => {
				if (!res.ok) {throw new Error('Unable to load member profile');}
				return (await res.json()) as ProfilePayload;
			})
			.then((data) => {
				if (!cancelled) {profile = data;}
			})
			.catch((error) => {
				if (cancelled) {return;}
				if (!syncStore.online || (typeof navigator !== 'undefined' && !navigator.onLine)) {
					profile = buildOfflineProfile(id);
					offlineLimited = true;
					if (!profile) {errorMsg = 'Offline — reconnect to load this profile.';}
				} else {
					errorMsg = error instanceof Error ? error.message : 'Unable to load member profile';
				}
			})
			.finally(() => {
				if (!cancelled) {loading = false;}
			});

		return () => {
			cancelled = true;
		};
	});
</script>

<SheetDialog open={Boolean(memberId)} labelledBy="profile-title" {onClose}>
	<div class="flex items-start justify-between gap-3 border-b-2 border-[var(--surface-border)] pb-3">
		<div class="min-w-0">
			<h2 id="profile-title" class="truncate text-xl font-extrabold">
				{profile?.member.fullName ?? 'Member Profile'}
			</h2>
			{#if profile}
				<p class="text-xs font-semibold text-[var(--ink-muted)]">
					{profile.member.familyName ?? 'Individual'} · {formatMemberRole(profile.member.role)}
					{profile.member.isActive ? '' : ' · Archived'}
				</p>
			{/if}
		</div>
		<button
			type="button"
			onclick={onClose}
			class="nb-btn min-h-11 shrink-0 gap-1 bg-[var(--surface-subtle)] px-3 text-xs font-bold"
		>
			<Icon name="x" size={16} />
			<span>Close</span>
		</button>
	</div>

			{#if loading}
				<p class="py-8 text-center text-sm font-semibold text-[var(--ink-muted)]">
					Loading profile...
				</p>
			{:else if errorMsg}
				<div class="mt-4 flex flex-col gap-3 rounded-xl border-2 border-[var(--surface-border)] bg-[var(--danger-fill)] p-3.5 text-xs font-bold text-[var(--danger-ink)]">
					<p>{errorMsg}</p>
					<button
						type="button"
						onclick={() => (reloadTick += 1)}
						class="nb-btn min-h-11 self-start bg-[var(--surface-card)] px-3 text-xs font-extrabold text-[var(--ink-primary)]"
					>
						Retry
					</button>
				</div>
			{:else if profile}
				{@const handle = normalizeMessengerHandle(profile.member.messengerHandle)}
				{#if offlineLimited}
					<div class="mt-4 flex items-center justify-between gap-2 rounded-xl border-2 border-[var(--surface-border)] bg-[var(--gold-fill)] p-3 text-xs text-[var(--gold-ink)]">
						<span class="font-bold">
							Offline — contact info available; attendance history requires connection.
						</span>
						<button
							type="button"
							onclick={() => (reloadTick += 1)}
							class="nb-btn min-h-11 shrink-0 bg-[var(--surface-card)] px-3 text-xs font-bold text-[var(--ink-primary)]"
						>
							Retry
						</button>
					</div>
				{/if}
				<div class="mt-4 grid grid-cols-3 gap-1.5 sm:gap-2">
					<div class="rounded-xl border-2 border-[var(--surface-border)] bg-[var(--accent-soft)] p-2.5 text-center sm:p-3">
						<p class="tnum text-xl font-extrabold">
							{profile.stats.attendanceRate !== null ? `${profile.stats.attendanceRate}%` : '—'}
						</p>
						<p class="text-[11px] font-bold text-[var(--ink-muted)]">Rate</p>
					</div>
					<div class="rounded-xl border-2 border-[var(--surface-border)] bg-[var(--surface-subtle)] p-2.5 text-center sm:p-3">
						<p class="tnum text-xl font-extrabold">{profile.stats.presentCount ?? '—'}</p>
						<p class="text-[11px] font-bold text-[var(--ink-muted)]">Present</p>
					</div>
					<div class="rounded-xl border-2 border-[var(--surface-border)] bg-[var(--gold-fill)] p-2.5 text-center text-[var(--gold-ink)] sm:p-3">
						<p class="tnum text-xl font-extrabold">{profile.stats.absentCount ?? '—'}</p>
						<p class="text-[11px] font-bold">Absent</p>
					</div>
				</div>

				{#if profile.member.contactNumber || handle}
					<div class="mt-3 flex flex-wrap gap-2">
						{#if profile.member.contactNumber}
							<a
								href={`tel:${profile.member.contactNumber}`}
								class="nb-btn flex min-h-11 flex-1 items-center justify-center gap-1.5 bg-[var(--surface-subtle)] px-3 text-xs font-bold"
							>
								<Icon name="phone" size={14} />
								<span>Call</span>
							</a>
							<a
								href={`sms:${profile.member.contactNumber}`}
								class="nb-btn flex min-h-11 flex-1 items-center justify-center gap-1.5 bg-[var(--surface-subtle)] px-3 text-xs font-bold"
							>
								<Icon name="sms" size={14} />
								<span>SMS</span>
							</a>
						{/if}
						{#if handle}
							<a
								href={`https://m.me/${encodeURIComponent(handle)}`}
								target="_blank"
								rel="noopener noreferrer"
								class="nb-btn flex min-h-11 flex-1 items-center justify-center gap-1.5 bg-[var(--info-fill)] px-3 text-xs font-extrabold text-[var(--info-ink)]"
							>
								<Icon name="message" size={14} />
								<span>Messenger</span>
							</a>
						{/if}
					</div>
				{/if}

				<div class="mt-5">
					<h3 class="mb-2 text-sm font-extrabold">Attendance History</h3>
					{#if profile.history.length === 0}
						<p class="text-xs font-medium text-[var(--ink-muted)]">No attendance records yet.</p>
					{:else}
						<div class="flex flex-col gap-2">
							{#each profile.history as row (`${row.serviceId}:${row.serviceDate}`)}
								<div
									class="flex items-center justify-between gap-2 rounded-xl border-2 border-[var(--surface-border)] bg-[var(--surface-subtle)] px-3 py-2 text-xs"
								>
									<div class="flex min-w-0 items-center gap-2">
										<span
											class="h-2.5 w-2.5 shrink-0 rounded-full border border-[var(--surface-border)]"
											style:background-color={getEventColorHex(row.eventColor)}
										></span>
										<div class="min-w-0">
											<p class="truncate font-bold">{row.eventTypeName}</p>
											<p class="tnum text-[var(--ink-muted)]">{row.serviceDate}</p>
										</div>
									</div>
									<span
										class="rounded-md border border-[var(--surface-border)] px-2 py-0.5 font-extrabold uppercase {row.status ===
										'present'
											? 'bg-[var(--accent-main)] text-[var(--on-accent)]'
											: row.status === 'absent'
												? 'bg-[var(--gold-fill)] text-[var(--gold-ink)]'
												: 'bg-[var(--surface-card)] text-[var(--ink-muted)]'}"
									>
										{row.status === 'present' && row.isLate ? 'Present (Late)' : row.status}
									</span>
								</div>
							{/each}
						</div>
					{/if}
				</div>

				{#if profile.followUps.length > 0 || profile.snoozes.length > 0}
					<div class="mt-5">
						<h3 class="mb-2 text-sm font-extrabold">Pastoral Notes &amp; Snoozes (Private)</h3>
						<div class="flex flex-col gap-2">
							{#each profile.snoozes as snz (snz.id)}
								<div class="rounded-xl border-2 border-[var(--surface-border)] bg-[var(--gold-fill)] p-2.5 text-xs text-[var(--gold-ink)]">
									<p class="tnum font-extrabold">
										Snoozed until {snz.snoozedUntil}
										{snz.eventTypeName ? ` (${snz.eventTypeName})` : ' (All events)'}
									</p>
									{#if snz.reason}
										<p class="mt-0.5 font-medium">{snz.reason}</p>
									{/if}
								</div>
							{/each}
							{#each profile.followUps as fu (fu.id)}
								<div class="rounded-xl border-2 border-[var(--surface-border)] bg-[var(--surface-subtle)] p-2.5 text-xs">
									<p class="tnum font-extrabold">
										{fu.kind === 'first_timer_welcome' ? 'Welcomed' : 'Contacted'} ·{' '}
										{fu.resolvedAt.slice(0, 10)}
									</p>
									{#if fu.notes}
										<p class="mt-0.5 font-medium">{fu.notes}</p>
									{/if}
									<p class="mt-0.5 text-[11px] font-medium text-[var(--ink-muted)]">
										By {fu.resolvedByName}
									</p>
								</div>
							{/each}
						</div>
					</div>
				{/if}
			{/if}
</SheetDialog>
