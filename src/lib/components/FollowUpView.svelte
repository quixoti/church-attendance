<script lang="ts">
	import { onMount } from 'svelte';
	import { apiJson } from '$lib/client/api';
	import { syncStore } from '$lib/client/sync-store.svelte';
	import { normalizeMessengerHandle } from '$lib/shared/contact';
	import type { AbsenteeStreakRow, FirstTimerWelcomeRow } from '$lib/shared/types';
	import FollowUpModals from './FollowUpModals.svelte';
import type { ContactModalTarget, SnoozeModalTarget } from './FollowUpModals.svelte';
	import Icon from './Icon.svelte';
	import MemberProfileSheet from './MemberProfileSheet.svelte';
	import StatusToast from './StatusToast.svelte';

	interface ActiveSnoozeRow {
		id: string;
		memberId: string;
		fullName: string;
		eventTypeId: string | null;
		eventTypeName: string | null;
		snoozedUntil: string;
		reason: string | null;
	}

	interface FollowUpPayload {
		absenteeStreaks: Array<AbsenteeStreakRow>;
		firstTimerWelcomes: Array<FirstTimerWelcomeRow>;
		activeSnoozes: Array<ActiveSnoozeRow>;
	}

	let {
		onQueueChanged
	}: {
		onQueueChanged?: () => Promise<void> | void;
	} = $props();

	function computeTodayIso(): string {
		const d = new Date();
		return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
	}

	let todayIso = $state(computeTodayIso());

	function defaultSnoozeDate(): string {
		const [y, m, day] = todayIso.split('-').map(Number);
		const d = new Date(y, (m || 1) - 1, (day || 1) + 14);
		return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
	}

	let loading = $state(true);
	let offlineNotice = $state(false);
	let errorMsg = $state<string | null>(null);
	let modalError = $state<string | null>(null);
	let toastMsg = $state<string | null>(null);
	let toastTimer: ReturnType<typeof setTimeout> | null = null;
	let data = $state<FollowUpPayload>({
		absenteeStreaks: [],
		firstTimerWelcomes: [],
		activeSnoozes: []
	});

	let profileMemberId = $state<string | null>(null);

	let contactModal = $state<ContactModalTarget | null>(null);
	let contactNotes = $state('');
	let savingAction = $state(false);

	let snoozeModal = $state<SnoozeModalTarget | null>(null);
	let snoozeUntil = $state(defaultSnoozeDate());
	let snoozeScope = $state<'all' | 'event'>('all');
	let snoozeReason = $state('');

	async function loadQueues() {
		loading = true;
		errorMsg = null;
		offlineNotice = false;
		if (!syncStore.online) {
			offlineNotice = true;
			loading = false;
			return;
		}
		try {
			const res = await fetch(`/api/follow-ups?today=${encodeURIComponent(todayIso)}`, {
				cache: 'no-store'
			});
			if (!res.ok) {throw new Error('Unable to load follow-up queues');}
			data = (await res.json()) as FollowUpPayload;
			await onQueueChanged?.();
		} catch (error) {
			if (!syncStore.online || (typeof navigator !== 'undefined' && !navigator.onLine)) {
				offlineNotice = true;
			} else {
				errorMsg = error instanceof Error ? error.message : 'Failed to load follow-ups';
			}
		} finally {
			loading = false;
		}
	}

	onMount(() => {
		void loadQueues();
		const refreshDate = () => {
			const next = computeTodayIso();
			if (next !== todayIso) {
				todayIso = next;
				void loadQueues();
			}
		};
		const interval = setInterval(refreshDate, 60_000);
		window.addEventListener('focus', refreshDate);
		document.addEventListener('visibilitychange', refreshDate);
		return () => {
			clearInterval(interval);
			window.removeEventListener('focus', refreshDate);
			document.removeEventListener('visibilitychange', refreshDate);
			if (toastTimer) {clearTimeout(toastTimer);}
		};
	});

	function showToast(msg: string) {
		if (toastTimer) {clearTimeout(toastTimer);}
		toastMsg = msg;
		toastTimer = setTimeout(() => {
			toastMsg = null;
		}, 3500);
	}

	async function openMessenger(
		fullName: string,
		rawHandle: string | null,
		contextLabel: string
	) {
		const handle = normalizeMessengerHandle(rawHandle);
		if (handle) {
			window.open(`https://m.me/${encodeURIComponent(handle)}`, '_blank', 'noopener,noreferrer');
			return;
		}
		const firstName = fullName.split(/\s+/)[0] || fullName;
		const draft = `Hi ${firstName}! Thinking of you from church (${contextLabel}) and checking in to see how you are doing.`;
		window.open('https://m.me/', '_blank', 'noopener,noreferrer');
		try {
			await navigator.clipboard?.writeText(draft);
			showToast(`Copied message for ${fullName} — paste in Messenger`);
		} catch {
			showToast(`Opened Messenger for ${fullName}`);
		}
	}

	async function submitContactResolution(event: SubmitEvent) {
		event.preventDefault();
		if (!contactModal) {return;}
		savingAction = true;
		modalError = null;
		try {
			await apiJson(
				'/api/follow-ups',
				{
					method: 'POST',
					body: JSON.stringify({
						memberId: contactModal.memberId,
						kind: contactModal.kind,
						streakKey: contactModal.streakKey,
						anchorServiceId: contactModal.anchorServiceId,
						notes: contactNotes.trim() || null
					})
				},
				'Could not record follow-up'
			);
			contactModal = null;
			contactNotes = '';
			await loadQueues();
			showToast('Follow-up marked complete');
		} catch (error) {
			modalError = error instanceof Error ? error.message : 'Action failed';
		} finally {
			savingAction = false;
		}
	}

	async function submitSnooze(event: SubmitEvent) {
		event.preventDefault();
		if (!snoozeModal) {return;}
		savingAction = true;
		modalError = null;
		try {
			await apiJson(
				'/api/snoozes',
				{
					method: 'POST',
					body: JSON.stringify({
						memberId: snoozeModal.memberId,
						eventTypeId: snoozeScope === 'event' ? snoozeModal.eventTypeId : null,
						snoozedUntil: snoozeUntil,
						reason: snoozeReason.trim() || null
					})
				},
				'Could not save snooze'
			);
			snoozeModal = null;
			snoozeReason = '';
			await loadQueues();
			showToast('Member snoozed / excused');
		} catch (error) {
			modalError = error instanceof Error ? error.message : 'Snooze failed';
		} finally {
			savingAction = false;
		}
	}

	async function removeSnooze(id: string) {
		errorMsg = null;
		try {
			await apiJson(
				`/api/snoozes/${encodeURIComponent(id)}`,
				{ method: 'DELETE' },
				'Unable to end snooze'
			);
			await loadQueues();
			showToast('Snooze ended');
		} catch (error) {
			errorMsg = error instanceof Error ? error.message : 'Unable to end snooze';
		}
	}
</script>

<div class="flex flex-col gap-5 pb-[calc(6.5rem+env(safe-area-inset-bottom))]">
	<div class="flex items-start justify-between gap-3">
		<div class="min-w-0 flex-1">
			<h1 class="text-2xl font-extrabold">Pastoral Follow-Up</h1>
			<p class="text-xs font-medium text-[var(--ink-muted)]">
				Absentee streaks &amp; first-timer welcomes (private to admins)
			</p>
		</div>
		<button
			type="button"
			onclick={loadQueues}
			class="nb-btn flex min-h-11 shrink-0 items-center gap-1.5 bg-[var(--surface-card)] px-3.5 text-xs font-extrabold"
		>
			<Icon name="refresh" size={14} />
			<span>Refresh</span>
		</button>
	</div>

	{#if toastMsg}
		<StatusToast message={toastMsg} onDismiss={() => (toastMsg = null)} />
	{/if}

	{#if offlineNotice}
		<div class="nb-card-flat flex items-center justify-between gap-3 bg-[var(--gold-fill)] p-4 text-xs text-[var(--gold-ink)]">
			<span class="font-bold">
				Offline — reconnect to Wi-Fi/data to load or update pastoral follow-ups.
			</span>
			<button
				type="button"
				onclick={() => void loadQueues()}
				class="nb-btn min-h-11 shrink-0 bg-[var(--surface-card)] px-3 text-xs font-extrabold text-[var(--ink-primary)]"
			>
				Retry
			</button>
		</div>
	{:else if errorMsg}
		<div
			role="alert"
			class="rounded-xl border-2 border-[var(--surface-border)] bg-[var(--danger-fill)] px-4 py-2.5 text-xs font-bold text-[var(--danger-ink)]"
		>
			{errorMsg}
		</div>
	{/if}

	{#if loading}
		<div class="nb-card p-8 text-center text-sm font-semibold text-[var(--ink-muted)]">
			Loading follow-up queues...
		</div>
	{:else}
		<!-- Section 1: Absentee Streaks -->
		<section class="flex flex-col gap-3">
			<h2 class="tnum text-base font-extrabold">
				Absentee Streaks ({data.absenteeStreaks.length})
			</h2>

			{#if data.absenteeStreaks.length === 0}
				<div class="nb-card p-6 text-center text-sm font-medium text-[var(--ink-muted)]">
					Everyone is accounted for — no unresolved absentee streaks.
				</div>
			{:else}
				<div class="grid grid-cols-1 gap-4 md:grid-cols-2 md:items-start">
					{#each data.absenteeStreaks as item (`${item.memberId}:${item.streakKey}`)}
						<article class="nb-card p-4">
							<div class="flex flex-col gap-1.5">
								<div class="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
									<button
										type="button"
										onclick={() => (profileMemberId = item.memberId)}
										class="min-w-0 text-left"
									>
										<p class="font-display truncate text-lg font-extrabold underline decoration-2 underline-offset-2">
											{item.fullName}
										</p>
									</button>

									<span
										class="tnum shrink-0 rounded-lg border-2 border-[var(--surface-border)] bg-[var(--gold-fill)] px-2.5 py-0.5 text-xs font-extrabold text-[var(--gold-ink)]"
									>
										{item.eventTypeName} · {item.consecutiveAbsent} missed
									</span>
								</div>
								<p class="tnum text-xs font-medium text-[var(--ink-muted)]">
									{item.familyName ?? 'Individual'} · Last attended:{' '}
									<span class="whitespace-nowrap">{item.lastAttendedDate ?? 'Not recorded'}</span>
								</p>
							</div>

							<!-- Row 1: Outreach Channels -->
							<div class="mt-3 flex flex-wrap gap-2">
								{#if item.contactNumber}
									<a
										href={`tel:${item.contactNumber}`}
										class="nb-btn inline-flex min-h-11 items-center gap-1.5 bg-[var(--surface-subtle)] px-3.5 text-xs font-bold"
									>
										<Icon name="phone" size={14} />
										<span>Call</span>
									</a>
									<a
										href={`sms:${item.contactNumber}`}
										class="nb-btn inline-flex min-h-11 items-center gap-1.5 bg-[var(--surface-subtle)] px-3.5 text-xs font-bold"
									>
										<Icon name="sms" size={14} />
										<span>SMS</span>
									</a>
								{/if}

								<button
									type="button"
									onclick={() =>
										openMessenger(item.fullName, item.messengerHandle, item.eventTypeName)}
									class="nb-btn inline-flex min-h-11 items-center gap-1.5 bg-[var(--info-fill)] px-3.5 text-xs font-extrabold text-[var(--info-ink)]"
								>
									<Icon name="message" size={14} />
									<span>Messenger</span>
								</button>
							</div>

							<!-- Row 2: Pastoral Resolution -->
							<div class="mt-3 grid grid-cols-1 gap-2 border-t border-[var(--card-border)] pt-3 min-[360px]:grid-cols-3">
								<button
									type="button"
									onclick={() => {
										snoozeScope = 'all';
										snoozeUntil = defaultSnoozeDate();
										snoozeReason = '';
										modalError = null;
										snoozeModal = {
											memberId: item.memberId,
											fullName: item.fullName,
											eventTypeId: item.eventTypeId,
											eventTypeName: item.eventTypeName
										};
									}}
									class="nb-btn min-h-11 bg-[var(--surface-card)] px-3 text-xs font-bold"
								>
									Snooze
								</button>

								<button
									type="button"
									onclick={() => {
										contactNotes = '';
										modalError = null;
										contactModal = {
											memberId: item.memberId,
											fullName: item.fullName,
											kind: 'absentee_streak',
											streakKey: item.streakKey,
											anchorServiceId: item.latestMissedServiceId
										};
									}}
									class="nb-btn-primary min-h-11 px-3.5 text-xs font-extrabold min-[360px]:col-span-2"
								>
									Mark Contacted
								</button>
							</div>
						</article>
					{/each}
				</div>
			{/if}
		</section>

		<!-- Section 2: First-Timer Welcomes -->
		<section class="flex flex-col gap-3">
			<h2 class="tnum text-base font-extrabold">
				First-Timer Welcomes — Last 14 Days ({data.firstTimerWelcomes.length})
			</h2>

			{#if data.firstTimerWelcomes.length === 0}
				<div class="nb-card p-6 text-center text-sm font-medium text-[var(--ink-muted)]">
					No pending first-timer welcomes.
				</div>
			{:else}
				<div class="grid grid-cols-1 gap-4 md:grid-cols-2 md:items-start">
					{#each data.firstTimerWelcomes as guest (guest.memberId)}
						<article class="nb-card p-4">
							<div class="flex flex-col gap-1.5">
								<div class="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
									<button
										type="button"
										onclick={() => (profileMemberId = guest.memberId)}
										class="min-w-0 text-left"
									>
										<p class="font-display truncate text-lg font-extrabold underline decoration-2 underline-offset-2">
											{guest.fullName}
										</p>
									</button>
									<span
										class="shrink-0 rounded-lg border-2 border-[var(--surface-border)] bg-[var(--info-fill)] px-2.5 py-0.5 text-xs font-extrabold text-[var(--info-ink)]"
									>
										1st Timer
									</span>
								</div>
								<p class="tnum text-xs font-medium text-[var(--ink-muted)]">
									{guest.familyName ?? 'Individual'} · Visited{' '}
									<span class="whitespace-nowrap">{guest.firstVisitDate}</span> ({guest.eventTypeName})
								</p>
							</div>

							<!-- Outreach Row -->
							<div class="mt-3 flex flex-wrap gap-2">
								{#if guest.contactNumber}
									<a
										href={`tel:${guest.contactNumber}`}
										class="nb-btn inline-flex min-h-11 items-center gap-1.5 bg-[var(--surface-subtle)] px-3.5 text-xs font-bold"
									>
										<Icon name="phone" size={14} />
										<span>Call</span>
									</a>
									<a
										href={`sms:${guest.contactNumber}`}
										class="nb-btn inline-flex min-h-11 items-center gap-1.5 bg-[var(--surface-subtle)] px-3.5 text-xs font-bold"
									>
										<Icon name="sms" size={14} />
										<span>SMS</span>
									</a>
								{/if}

								<button
									type="button"
									onclick={() =>
										openMessenger(guest.fullName, guest.messengerHandle, guest.eventTypeName)}
									class="nb-btn inline-flex min-h-11 items-center gap-1.5 bg-[var(--info-fill)] px-3.5 text-xs font-extrabold text-[var(--info-ink)]"
								>
									<Icon name="message" size={14} />
									<span>Messenger</span>
								</button>
							</div>

							<!-- Resolution Row -->
							<div class="mt-3 flex border-t border-[var(--card-border)] pt-3">
								<button
									type="button"
									onclick={() => {
										contactNotes = '';
										modalError = null;
										contactModal = {
											memberId: guest.memberId,
											fullName: guest.fullName,
											kind: 'first_timer_welcome',
											streakKey: 'first_timer',
											anchorServiceId: guest.firstVisitServiceId
										};
									}}
									class="nb-btn-primary min-h-11 w-full px-3.5 text-xs font-extrabold"
								>
									Mark Welcomed
								</button>
							</div>
						</article>
					{/each}
				</div>
			{/if}
		</section>

		<!-- Section 3: Active Snoozes -->
		{#if data.activeSnoozes.length > 0}
			<section class="flex flex-col gap-2">
				<h2 class="tnum text-base font-extrabold">
					Snoozed / Excused ({data.activeSnoozes.length})
				</h2>
				{#each data.activeSnoozes as snz (snz.id)}
					<div class="nb-card flex items-center justify-between gap-3 px-4 py-3">
						<div class="min-w-0">
							<p class="truncate text-sm font-extrabold">{snz.fullName}</p>
							<p class="tnum text-xs font-medium text-[var(--ink-muted)]">
								Until {snz.snoozedUntil} · {snz.eventTypeName ?? 'All events'}
								{snz.reason ? ` · "${snz.reason}"` : ''}
							</p>
						</div>
						<button
							type="button"
							onclick={() => removeSnooze(snz.id)}
							class="nb-btn min-h-11 shrink-0 bg-[var(--surface-subtle)] px-3 text-xs font-bold"
						>
							End
						</button>
					</div>
				{/each}
			</section>
		{/if}
	{/if}
</div>

<FollowUpModals
	{contactModal}
	bind:contactNotes
	{snoozeModal}
	bind:snoozeUntil
	bind:snoozeScope
	bind:snoozeReason
	{savingAction}
	{modalError}
	onCloseContact={() => (contactModal = null)}
	onSubmitContact={submitContactResolution}
	onCloseSnooze={() => (snoozeModal = null)}
	onSubmitSnooze={submitSnooze}
/>

<MemberProfileSheet memberId={profileMemberId} onClose={() => (profileMemberId = null)} />
