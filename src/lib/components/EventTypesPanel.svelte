<script lang="ts">
	import { onMount } from 'svelte';
	import { apiJson } from '$lib/client/api';
	import { syncStore } from '$lib/client/sync-store.svelte';
	import { getEventColorHex } from '$lib/shared/event-colors';
	import type { AudienceScope, CloseBehavior, StreakMode } from '$lib/shared/types';
	import EventGroupChecklist from './EventGroupChecklist.svelte';
	import EventTypeForm from './EventTypeForm.svelte';
	import Icon from './Icon.svelte';

	interface AdminEventType {
		id: string;
		name: string;
		color: string;
		defaultWeekday: number | null;
		closeBehavior: CloseBehavior;
		streakMode: StreakMode;
		streakThreshold: number;
		includeRegularVisitors: number;
		audienceScope: AudienceScope;
		isActive: number;
	}

	let loading = $state(true);
	let errorMsg = $state<string | null>(null);
	let formError = $state<string | null>(null);
	let eventTypes = $state<Array<AdminEventType>>([]);
	let groupMembership = $state<Array<{ eventTypeId: string; memberId: string }>>([]);

	let view = $state<'list' | 'editor' | 'group'>('list');
	let editingId = $state<string | null>(null);
	let name = $state('');
	let color = $state('emerald');
	let defaultWeekday = $state<string>('');
	let closeBehavior = $state<CloseBehavior>('infer_absent');
	let streakMode = $state<StreakMode>('none');
	let streakThreshold = $state(2);
	let includeRegularVisitors = $state(false);
	let audienceScope = $state<AudienceScope>('all_eligible');
	let isActive = $state(true);
	let saving = $state(false);

	let groupEvent = $state<AdminEventType | null>(null);
	let selectedGroupMemberIds = $state<Set<string>>(new Set());

	let activeMembers = $derived(syncStore.projected.members);
	let householdNameById = $derived(
		new Map(syncStore.projected.households.map((h) => [h.id, h.familyName]))
	);

	$effect(() => {
		if (closeBehavior === 'present_only' && streakMode !== 'none') {
			streakMode = 'none';
		}
	});

	async function loadEventTypes() {
		loading = true;
		errorMsg = null;
		try {
			const body = await apiJson<{
				eventTypes: Array<AdminEventType>;
				eventTypeMembers: Array<{ eventTypeId: string; memberId: string }>;
			}>('/api/event-types', { cache: 'no-store' }, 'Failed to load event types');
			eventTypes = body.eventTypes;
			groupMembership = body.eventTypeMembers;
		} catch (error) {
			errorMsg = error instanceof Error ? error.message : 'Unable to load event types';
		} finally {
			loading = false;
		}
	}

	onMount(() => {
		void loadEventTypes();
	});

	function backToList() {
		formError = null;
		groupEvent = null;
		view = 'list';
	}

	function openNewEditor() {
		editingId = null;
		name = '';
		color = 'emerald';
		defaultWeekday = '';
		closeBehavior = 'present_only';
		streakMode = 'none';
		streakThreshold = 2;
		includeRegularVisitors = false;
		audienceScope = 'all_eligible';
		isActive = true;
		formError = null;
		view = 'editor';
	}

	function openEditEditor(et: AdminEventType) {
		editingId = et.id;
		name = et.name;
		color = et.color;
		defaultWeekday = et.defaultWeekday === null ? '' : String(et.defaultWeekday);
		closeBehavior = et.closeBehavior;
		streakMode = et.streakMode;
		streakThreshold = et.streakThreshold;
		includeRegularVisitors = Boolean(et.includeRegularVisitors);
		audienceScope = et.audienceScope;
		isActive = Boolean(et.isActive);
		formError = null;
		view = 'editor';
	}

	async function saveEventType(event: SubmitEvent) {
		event.preventDefault();
		saving = true;
		formError = null;
		try {
			const payload = {
				name,
				color,
				defaultWeekday: defaultWeekday === '' ? null : Number(defaultWeekday),
				closeBehavior,
				streakMode,
				streakThreshold,
				includeRegularVisitors,
				audienceScope,
				isActive
			};
			const url = editingId ? `/api/event-types/${encodeURIComponent(editingId)}` : '/api/event-types';
			await apiJson(
				url,
				{ method: editingId ? 'PATCH' : 'POST', body: JSON.stringify(payload) },
				'Save failed'
			);
			view = 'list';
			await Promise.all([loadEventTypes(), syncStore.refreshBootstrap()]);
		} catch (error) {
			formError = error instanceof Error ? error.message : 'Failed to save event type';
		} finally {
			saving = false;
		}
	}

	function openGroupChecklist(et: AdminEventType) {
		groupEvent = et;
		selectedGroupMemberIds = new Set(
			groupMembership.filter((m) => m.eventTypeId === et.id).map((m) => m.memberId)
		);
		formError = null;
		view = 'group';
	}

	function toggleGroupMember(memberId: string) {
		const next = new Set(selectedGroupMemberIds);
		if (next.has(memberId)) {next.delete(memberId);}
		else {next.add(memberId);}
		selectedGroupMemberIds = next;
	}

	async function saveGroupChecklist() {
		if (!groupEvent) {return;}
		saving = true;
		formError = null;
		try {
			await apiJson(
				`/api/event-types/${encodeURIComponent(groupEvent.id)}/members`,
				{ method: 'PUT', body: JSON.stringify({ memberIds: Array.from(selectedGroupMemberIds) }) },
				'Failed to update group members'
			);
			backToList();
			await Promise.all([loadEventTypes(), syncStore.refreshBootstrap()]);
		} catch (error) {
			formError = error instanceof Error ? error.message : 'Group save failed';
		} finally {
			saving = false;
		}
	}
</script>

{#if view === 'editor'}
	<EventTypeForm
		{editingId}
		bind:name
		bind:color
		bind:defaultWeekday
		bind:closeBehavior
		bind:streakMode
		bind:streakThreshold
		bind:includeRegularVisitors
		bind:audienceScope
		bind:isActive
		{saving}
		{formError}
		onCancel={backToList}
		onSubmit={saveEventType}
	/>
{:else if view === 'group' && groupEvent}
	<EventGroupChecklist
		eventName={groupEvent.name}
		members={activeMembers}
		{householdNameById}
		selectedIds={selectedGroupMemberIds}
		{saving}
		{formError}
		onToggleMember={toggleGroupMember}
		onSelectAll={() => (selectedGroupMemberIds = new Set(activeMembers.map((m) => m.id)))}
		onClearAll={() => (selectedGroupMemberIds = new Set())}
		onCancel={backToList}
		onSave={saveGroupChecklist}
	/>
{:else}
	<div class="flex flex-col gap-3">
		<div class="flex items-center justify-between gap-3">
			<p class="text-xs font-medium text-[var(--ink-muted)]">
				Configure weekly services, headcount rules &amp; absentee streaks
			</p>
			<button
				type="button"
				onclick={openNewEditor}
				class="nb-btn nb-btn-primary min-h-11 shrink-0 gap-1.5 px-3.5 text-xs"
			>
				<Icon name="plus" size={16} />
				<span>Event Type</span>
			</button>
		</div>

		{#if errorMsg}
			<div
				role="alert"
				class="nb-card-flat flex items-center justify-between gap-2 bg-[var(--danger-fill)] p-3 text-xs font-bold text-[var(--danger-ink)]"
			>
				<span>{errorMsg}</span>
				<button
					type="button"
					onclick={() => void loadEventTypes()}
					class="nb-btn min-h-11 shrink-0 bg-[var(--surface-card)] px-3 text-xs font-bold text-[var(--ink-primary)]"
				>
					Retry
				</button>
			</div>
		{/if}

		{#if loading}
			<div class="nb-card-flat py-8 text-center text-sm font-semibold text-[var(--ink-muted)]">
				Loading event types...
			</div>
		{:else}
			{#each eventTypes as et (et.id)}
				{@const groupCount = groupMembership.filter((m) => m.eventTypeId === et.id).length}
				<article class="nb-card p-4 {et.isActive ? '' : 'opacity-65'}">
					<div class="flex items-start justify-between gap-2.5">
						<div class="min-w-0">
							<h3 class="font-display flex items-center gap-2 text-base font-extrabold">
								<span
									class="h-3 w-3 shrink-0 rounded-full border border-[var(--surface-border)]"
									style:background-color={getEventColorHex(et.color)}
								></span>
								<span class="truncate">{et.name}{et.isActive ? '' : ' (Archived)'}</span>
							</h3>
							<div class="mt-2 flex flex-wrap gap-1.5 text-[11px] font-bold">
								<span class="nb-pill bg-[var(--surface-subtle)] px-2.5 py-0.5 text-[var(--ink-primary)]">
									{et.closeBehavior === 'infer_absent' ? 'Mark Unchecked Absent' : 'Present-Only'}
								</span>
								<span class="nb-pill tnum bg-[var(--gold-fill)] px-2.5 py-0.5 text-[var(--gold-ink)]">
									{et.streakMode === 'none'
										? 'No Streak'
										: et.streakMode === 'main_streak'
											? `Main Streak (${et.streakThreshold}+)`
											: `Own Streak (${et.streakThreshold}+)`}
								</span>
								<span class="nb-pill tnum bg-[var(--info-fill)] px-2.5 py-0.5 text-[var(--info-ink)]">
									{et.audienceScope === 'assigned_group' ? `Assigned (${groupCount})` : 'All Eligible'}
								</span>
							</div>
						</div>

						<div class="flex shrink-0 gap-2">
							{#if et.audienceScope === 'assigned_group'}
								<button
									type="button"
									onclick={() => openGroupChecklist(et)}
									class="nb-btn min-h-11 bg-[var(--accent-soft)] px-3 text-xs font-extrabold text-[var(--ink-primary)]"
								>
									Group
								</button>
							{/if}
							<button
								type="button"
								onclick={() => openEditEditor(et)}
								class="nb-btn min-h-11 bg-[var(--surface-card)] px-3 text-xs font-bold"
							>
								Edit
							</button>
						</div>
					</div>
				</article>
			{/each}
		{/if}
	</div>
{/if}
