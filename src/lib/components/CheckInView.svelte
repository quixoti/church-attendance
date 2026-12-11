<script lang="ts">
	import { onMount } from 'svelte';
	import { doorwayPrefs } from '$lib/client/preferences.svelte';
	import { syncStore } from '$lib/client/sync-store.svelte';
	import type { CheckInFilterMode, ServiceViewOverride } from '$lib/client/sync-store.svelte';
	import type { AttendanceLogItem, MemberItem, UserRole } from '$lib/shared/types';
	import CheckInRosterList from './CheckInRosterList.svelte';
	import CheckInServiceHeader from './CheckInServiceHeader.svelte';
	import Icon from './Icon.svelte';
	import ServicePickerSheet from './ServicePickerSheet.svelte';
	import SheetDialog from './SheetDialog.svelte';
	import VisitorSheet from './VisitorSheet.svelte';

	let {
		userRole = 'usher',
		stickyOffsetPx = 66,
		onOpenSetup
	}: {
		userRole?: UserRole;
		stickyOffsetPx?: number;
		onOpenSetup?: () => void;
	} = $props();

	function computeTodayParts() {
		const now = new Date();
		return {
			date: `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`,
			weekday: now.getDay()
		};
	}

	let todayParts = $state(computeTodayParts());
	function refreshDate() {
		const next = computeTodayParts();
		if (next.date !== todayParts.date) {todayParts = next;}
	}
	let serviceOverride = $state<ServiceViewOverride>(null);
	let searchQuery = $state('');
	let filterMode = $state<CheckInFilterMode>('all');
	let localViewOverride = $state<'families' | 'az' | null>(null);
	let viewMode = $derived(localViewOverride ?? doorwayPrefs.value.defaultView);

	let servicePickerOpen = $state(false);
	let visitorSheetOpen = $state(false);
	let visitorInitialName = $state('');
	let lateConfirmMember = $state<MemberItem | null>(null);
	let actionBusy = $state(false);
	let actionError = $state<string | null>(null);
	let retryAction = $state<(() => Promise<void>) | null>(null);

	let serviceCardEl = $state<HTMLDivElement | null>(null);
	let serviceCardHidden = $state(false);

	let undoToast = $state<
		| { kind: 'single'; serviceId: string; memberId: string; fullName: string; isLate: boolean }
		| { kind: 'batch'; serviceId: string; memberIds: Array<string>; familyName: string }
		| null
	>(null);
	let undoTimer: ReturnType<typeof setTimeout> | null = null;
	let statusToast = $state<string | null>(null);
	let statusTimer: ReturnType<typeof setTimeout> | null = null;

	$effect(() => {
		const el = serviceCardEl;
		if (!el || typeof IntersectionObserver === 'undefined') {
			serviceCardHidden = false;
			return;
		}
		const offset = Math.max(48, Math.round(stickyOffsetPx));
		const observer = new IntersectionObserver(
			([entry]) => {
				serviceCardHidden = !entry.isIntersecting;
			},
			{ rootMargin: `-${offset}px 0px 0px 0px`, threshold: 0 }
		);
		observer.observe(el);
		return () => observer.disconnect();
	});

	onMount(() => {
		doorwayPrefs.init();
		const interval = setInterval(refreshDate, 60_000);
		window.addEventListener('focus', refreshDate);
		document.addEventListener('visibilitychange', refreshDate);
		return () => {
			clearInterval(interval);
			window.removeEventListener('focus', refreshDate);
			document.removeEventListener('visibilitychange', refreshDate);
			if (undoTimer) {clearTimeout(undoTimer);}
			if (statusTimer) {clearTimeout(statusTimer);}
		};
	});

	let services = $derived(syncStore.snapshot?.services ?? []);
	let eventTypes = $derived(syncStore.snapshot?.eventTypes ?? []);

	let serviceSel = $derived(
		syncStore.selectService(todayParts.date, todayParts.weekday, serviceOverride)
	);
	let displayedService = $derived(serviceSel.displayedService);

	let viewModel = $derived(syncStore.getViewModel(displayedService, searchQuery, filterMode));

	function getLog(memberId: string): AttendanceLogItem | undefined {
		return displayedService
			? syncStore.getAttendanceLog(displayedService.id, memberId)
			: undefined;
	}

	function showStatusToast(msg: string) {
		if (statusTimer) {clearTimeout(statusTimer);}
		statusToast = msg;
		statusTimer = setTimeout(() => {
			statusToast = null;
		}, 6000);
	}

	function setUndoToast(next: NonNullable<typeof undoToast>, ms: number) {
		if (undoTimer) {clearTimeout(undoTimer);}
		undoToast = next;
		undoTimer = setTimeout(() => {
			undoToast = null;
		}, ms);
	}

	async function runActionWithRetry(fn: () => Promise<void>, fallbackMessage: string) {
		actionError = null;
		retryAction = null;
		try {
			await fn();
		} catch (error) {
			actionError = error instanceof Error ? error.message : fallbackMessage;
			retryAction = async () => {
				await runActionWithRetry(fn, fallbackMessage);
			};
		}
	}

	async function handleStartToday() {
		const suggested = serviceSel.defaultPick.suggestedEventType;
		if (!suggested) {return;}
		actionBusy = true;
		try {
			await runActionWithRetry(async () => {
				const id = await syncStore.openService(suggested.id, todayParts.date);
				if (id) {serviceOverride = { kind: 'selected', serviceId: id };}
			}, 'Unable to start today’s service');
		} finally {
			actionBusy = false;
		}
	}

	async function handleUndoAction() {
		if (!undoToast) {return;}
		const item = undoToast;
		undoToast = null;
		if (undoTimer) {clearTimeout(undoTimer);}
		doorwayPrefs.triggerHaptic();
		await runActionWithRetry(async () => {
			if (item.kind === 'single') {
				await syncStore.setPresent(item.serviceId, item.memberId, item.isLate);
			} else {
				for (const memberId of item.memberIds) {
					await syncStore.clearCheckIn(item.serviceId, memberId);
				}
			}
		}, 'Could not undo check-in');
	}

	async function handleMemberTap(member: MemberItem) {
		if (!displayedService) {return;}
		const svcId = displayedService.id;
		const log = getLog(member.id);
		const isPresent = log?.status === 'present';
		const wasLate = Boolean(log?.isLate);

		if (displayedService.status === 'closed' && !isPresent) {
			lateConfirmMember = member;
			return;
		}

		doorwayPrefs.triggerHaptic();
		await runActionWithRetry(async () => {
			if (isPresent) {
				await syncStore.clearCheckIn(svcId, member.id);
				setUndoToast(
					{
						kind: 'single',
						serviceId: svcId,
						memberId: member.id,
						fullName: member.fullName,
						isLate: wasLate
					},
					4000
				);
			} else {
				await syncStore.setPresent(svcId, member.id, false);
			}
		}, 'Could not update check-in');
	}

	async function confirmLateCheckIn() {
		if (!displayedService || !lateConfirmMember) {return;}
		const svcId = displayedService.id;
		const target = lateConfirmMember;
		lateConfirmMember = null;
		doorwayPrefs.triggerHaptic();
		await runActionWithRetry(
			() => syncStore.setPresent(svcId, target.id, true),
			'Could not mark late check-in'
		);
	}

	async function handleCheckInFamily(familyName: string, groupMembers: Array<MemberItem>) {
		if (!displayedService) {return;}
		const svcId = displayedService.id;
		const unchecked: Array<string> = [];
		for (const member of groupMembers) {
			if (getLog(member.id)?.status !== 'present') {
				unchecked.push(member.id);
			}
		}
		if (unchecked.length === 0) {return;}

		doorwayPrefs.triggerHaptic(20);
		await runActionWithRetry(async () => {
			await syncStore.checkInHousehold(svcId, unchecked);
			setUndoToast(
				{ kind: 'batch', serviceId: svcId, memberIds: unchecked, familyName },
				4500
			);
		}, 'Could not check in family');
	}

	function openQuickVisitor(prefill = '') {
		visitorInitialName = prefill;
		visitorSheetOpen = true;
	}
</script>

<div
	class="flex flex-col gap-3 {userRole === 'admin'
		? 'pb-[calc(6.5rem+env(safe-area-inset-bottom))]'
		: 'pb-[calc(3.5rem+env(safe-area-inset-bottom))]'}"
>
	<CheckInServiceHeader
		{displayedService}
		activeService={serviceSel.activeService}
		suggestedEventType={serviceSel.defaultPick.suggestedEventType}
		needsTodayBanner={serviceSel.needsTodayBanner}
		eventTypesCount={eventTypes.length}
		presentCount={viewModel.presentCount}
		todayDate={todayParts.date}
		online={syncStore.online}
		{actionBusy}
		{userRole}
		bind:serviceCardEl
		onOpenPicker={() => (servicePickerOpen = true)}
		onStartToday={handleStartToday}
		onAllowPastFallback={() => (serviceOverride = { kind: 'past_fallback' })}
		{onOpenSetup}
	/>

	{#if displayedService}
		<CheckInRosterList
			{displayedService}
			model={viewModel}
			{getLog}
			bind:searchQuery
			bind:filterMode
			{viewMode}
			{serviceCardHidden}
			online={syncStore.online}
			onChangeViewMode={(mode) => (localViewOverride = mode)}
			onMemberTap={handleMemberTap}
			onCheckInFamily={handleCheckInFamily}
			onOpenQuickVisitor={openQuickVisitor}
			onOpenServicePicker={() => (servicePickerOpen = true)}
		/>
	{/if}
</div>

{#if actionError || statusToast || undoToast}
	<div
		class="pointer-events-none fixed right-4 left-4 z-40 mx-auto flex max-w-md flex-col gap-2 {userRole ===
		'admin'
			? 'bottom-[calc(5.25rem+env(safe-area-inset-bottom))]'
			: 'bottom-[calc(1rem+env(safe-area-inset-bottom))]'}"
	>
		{#if actionError}
			<div
				role="alert"
				class="pointer-events-auto flex items-center justify-between gap-2 rounded-xl border-2 border-[var(--surface-border)] bg-[var(--danger-fill)] px-3.5 py-2.5 text-xs font-bold text-[var(--danger-ink)] shadow-[var(--shadow-md)]"
			>
				<span class="min-w-0 flex-1">{actionError}</span>
				<div class="flex shrink-0 items-center gap-1.5">
					{#if retryAction}
						<button
							type="button"
							onclick={() => {
								const retry = retryAction;
								if (retry) void retry();
							}}
							class="nb-btn min-h-11 bg-[var(--surface-card)] px-3 text-xs font-extrabold text-[var(--ink-primary)]"
						>
							Retry
						</button>
					{/if}
					<button
						type="button"
						aria-label="Dismiss error"
						onclick={() => {
							actionError = null;
							retryAction = null;
						}}
						class="nb-btn min-h-11 min-w-11 shrink-0 bg-[var(--surface-card)] text-[var(--ink-primary)]"
					>
						<Icon name="x" size={14} />
					</button>
				</div>
			</div>
		{/if}

		{#if statusToast && !undoToast}
			<div
				role="status"
				class="pointer-events-auto flex items-center justify-between gap-2 rounded-xl border-2 border-[var(--surface-border)] bg-[var(--accent-soft)] px-4 py-2.5 text-xs font-extrabold text-[var(--ink-primary)] shadow-[var(--shadow-md)]"
			>
				<span class="tnum">{statusToast}</span>
				<button
					type="button"
					aria-label="Dismiss status message"
					onclick={() => (statusToast = null)}
					class="nb-btn min-h-11 min-w-11 shrink-0 bg-[var(--surface-card)]"
				>
					<Icon name="x" size={14} />
				</button>
			</div>
		{/if}

		{#if undoToast}
			<div
				role="status"
				class="pointer-events-auto flex items-center justify-between gap-2 rounded-xl border-2 border-[var(--surface-border)] bg-[var(--surface-card)] px-4 py-2.5 shadow-[var(--shadow-md)]"
			>
				<span class="tnum truncate text-xs font-bold">
					{undoToast.kind === 'single'
						? `Unchecked ${undoToast.fullName}`
						: `Checked in ${undoToast.familyName} (${undoToast.memberIds.length})`}
				</span>
				<div class="flex shrink-0 items-center gap-1.5">
					<button
						type="button"
						onclick={handleUndoAction}
						class="nb-btn-primary inline-flex min-h-11 shrink-0 items-center gap-1.5 px-3 text-xs font-extrabold"
					>
						<Icon name="undo" size={14} />
						<span>Undo</span>
					</button>
					<button
						type="button"
						aria-label="Dismiss undo notice"
						onclick={() => (undoToast = null)}
						class="nb-btn min-h-11 min-w-11 shrink-0 bg-[var(--surface-subtle)]"
					>
						<Icon name="x" size={14} />
					</button>
				</div>
			</div>
		{/if}
	</div>
{/if}

<ServicePickerSheet
	open={servicePickerOpen}
	{services}
	{eventTypes}
	activeService={displayedService}
	presentCount={viewModel.presentCount}
	predictedAbsentOnClose={viewModel.predictedAbsentOnClose}
	todayDate={todayParts.date}
	online={syncStore.online}
	onSelect={(id) => (serviceOverride = { kind: 'selected', serviceId: id })}
	onCreate={async (eventTypeId, serviceDate) => {
		const id = await syncStore.openService(eventTypeId, serviceDate);
		if (id) serviceOverride = { kind: 'selected', serviceId: id };
	}}
	onCloseService={async (id) => {
		const svcName = displayedService?.eventTypeName ?? 'Service';
		const countBefore = viewModel.presentCount;
		const res = await syncStore.closeService(id);
		showStatusToast(
			`Closed ${svcName} — ${countBefore} present, ${res.markedAbsent} absent, ${res.markedExcused} excused`
		);
	}}
	onReopenService={async (id) => {
		await syncStore.reopenService(id);
		showStatusToast('Service reopened for edits');
	}}
	onClose={() => (servicePickerOpen = false)}
/>

<VisitorSheet
	open={visitorSheetOpen}
	initialName={visitorInitialName}
	onSubmit={async (input) => {
		if (!displayedService) return;
		doorwayPrefs.triggerHaptic(20);
		await syncStore.createVisitorHousehold({
			serviceId: displayedService.id,
			familyName: input.familyName,
			members: input.members
		});
		searchQuery = '';
	}}
	onClose={() => {
		visitorSheetOpen = false;
		visitorInitialName = '';
	}}
/>

<SheetDialog
	open={Boolean(lateConfirmMember && displayedService)}
	labelledBy="late-confirm-title"
	onClose={() => (lateConfirmMember = null)}
>
	{#if lateConfirmMember}
		<div class="flex items-center justify-between gap-2">
			<h2 id="late-confirm-title" class="text-xl font-extrabold">Late Check-In</h2>
			<button
				type="button"
				aria-label="Cancel late check-in"
				onclick={() => (lateConfirmMember = null)}
				class="nb-btn min-h-11 min-w-11 shrink-0 bg-[var(--surface-subtle)]"
			>
				<Icon name="x" size={16} />
			</button>
		</div>
		<p class="mt-2 text-sm text-[var(--ink-muted)]">
			This service is closed. Mark <strong>{lateConfirmMember.fullName}</strong> as{' '}
			<strong>Present (Late)</strong>?
		</p>
		<div class="mt-5 grid grid-cols-2 gap-3">
			<button
				type="button"
				onclick={() => (lateConfirmMember = null)}
				class="nb-btn min-h-12 bg-[var(--surface-subtle)] text-sm font-bold"
			>
				Cancel
			</button>
			<button
				type="button"
				onclick={confirmLateCheckIn}
				class="nb-btn-primary min-h-12 text-sm font-extrabold"
			>
				Mark Present
			</button>
		</div>
	{/if}
</SheetDialog>
