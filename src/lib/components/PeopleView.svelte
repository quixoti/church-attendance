<script lang="ts">
	import { onMount } from 'svelte';
	import { apiJson } from '$lib/client/api';
	import { syncStore } from '$lib/client/sync-store.svelte';
	import { formatMemberRole } from '$lib/shared/types';
	import Icon from './Icon.svelte';
	import MemberEditorSheet from './MemberEditorSheet.svelte';
	import MemberProfileSheet from './MemberProfileSheet.svelte';
	import StatusToast from './StatusToast.svelte';

	let { onOpenSetup, refreshKey = 0 }: { onOpenSetup?: () => void; refreshKey?: number } = $props();

	interface AdminMemberRow {
		id: string;
		householdId: string | null;
		familyName: string | null;
		fullName: string;
		role: 'member' | 'regular_visitor' | 'first_timer';
		contactNumber: string | null;
		messengerHandle: string | null;
		isActive: number;
	}

	interface AdminHouseholdRow {
		id: string;
		familyName: string;
	}

	let search = $state('');
	let roleFilter = $state<'all' | 'member' | 'regular_visitor' | 'first_timer'>('all');
	let includeArchived = $state(false);
	let loading = $state(true);
	let errorMsg = $state<string | null>(null);
	let statusToast = $state<string | null>(null);
	let members = $state<Array<AdminMemberRow>>([]);
	let households = $state<Array<AdminHouseholdRow>>([]);

	let pendingPromoteId = $state<string | null>(null);
	let promoting = $state(false);
	let profileMemberId = $state<string | null>(null);

	let modalError = $state<string | null>(null);
	let offlineFallback = $state(false);
	let memberEditorOpen = $state(false);
	let editingMemberId = $state<string | null>(null);
	let fullName = $state('');
	let householdId = $state<string>('');
	let newFamilyName = $state('');
	let role = $state<'member' | 'regular_visitor' | 'first_timer'>('member');
	let contactNumber = $state('');
	let messengerHandle = $state('');
	let isActive = $state(true);
	let saving = $state(false);

	let filteredMembers = $derived.by(() => {
		const q = search.trim().toLowerCase();
		return members.filter((m) => {
			if (roleFilter !== 'all' && m.role !== roleFilter) {return false;}
			if (!q) {return true;}
			return (
				m.fullName.toLowerCase().includes(q) ||
				(m.familyName ?? '').toLowerCase().includes(q)
			);
		});
	});

	async function loadRoster() {
		loading = true;
		errorMsg = null;
		offlineFallback = false;
		if (!syncStore.online) {
			const householdNames = new Map(
				syncStore.projected.households.map((h) => [h.id, h.familyName])
			);
			members = syncStore.projected.members.map((m) => ({
				id: m.id,
				householdId: m.householdId,
				familyName: m.householdId ? (householdNames.get(m.householdId) ?? null) : null,
				fullName: m.fullName,
				role: m.role,
				contactNumber: m.contactNumber,
				messengerHandle: m.messengerHandle,
				isActive: 1
			}));
			households = syncStore.projected.households.map((h) => ({
				id: h.id,
				familyName: h.familyName
			}));
			offlineFallback = true;
			loading = false;
			return;
		}
		try {
			const [mRes, hRes] = await Promise.all([
				fetch(`/api/members?includeInactive=${includeArchived ? '1' : '0'}`, {
					cache: 'no-store'
				}),
				fetch('/api/households', { cache: 'no-store' })
			]);
			if (!mRes.ok || !hRes.ok) {throw new Error('Unable to load roster');}
			const mBody = (await mRes.json()) as { members: Array<AdminMemberRow> };
			const hBody = (await hRes.json()) as { households: Array<AdminHouseholdRow> };
			members = mBody.members;
			households = hBody.households;
		} catch (error) {
			if (!syncStore.online || (typeof navigator !== 'undefined' && !navigator.onLine)) {
				const householdNames = new Map(
					syncStore.projected.households.map((h) => [h.id, h.familyName])
				);
				members = syncStore.projected.members.map((m) => ({
					id: m.id,
					householdId: m.householdId,
					familyName: m.householdId ? (householdNames.get(m.householdId) ?? null) : null,
					fullName: m.fullName,
					role: m.role,
					contactNumber: m.contactNumber,
					messengerHandle: m.messengerHandle,
					isActive: 1
				}));
				households = syncStore.projected.households.map((h) => ({
					id: h.id,
					familyName: h.familyName
				}));
				offlineFallback = true;
			} else {
				errorMsg = error instanceof Error ? error.message : 'Load failed';
			}
		} finally {
			loading = false;
		}
	}

	let prevRefreshKey = 0;
	$effect(() => {
		if (refreshKey !== prevRefreshKey) {
			prevRefreshKey = refreshKey;
			void loadRoster();
		}
	});

	onMount(() => {
		void loadRoster();
	});

	function openAddMember() {
		editingMemberId = null;
		fullName = '';
		householdId = '';
		newFamilyName = '';
		role = 'member';
		contactNumber = '';
		messengerHandle = '';
		isActive = true;
		modalError = null;
		memberEditorOpen = true;
	}

	function openEditMember(m: AdminMemberRow) {
		editingMemberId = m.id;
		fullName = m.fullName;
		householdId = m.householdId ?? '';
		newFamilyName = '';
		role = m.role;
		contactNumber = m.contactNumber ?? '';
		messengerHandle = m.messengerHandle ?? '';
		isActive = Boolean(m.isActive);
		modalError = null;
		memberEditorOpen = true;
	}

	async function saveMember(event: SubmitEvent) {
		event.preventDefault();
		saving = true;
		modalError = null;
		try {
			const payload = {
				fullName,
				householdId: householdId === '__new__' || householdId === '' ? null : householdId,
				newFamilyName: householdId === '__new__' ? newFamilyName : null,
				role,
				contactNumber: contactNumber || null,
				messengerHandle: messengerHandle || null,
				isActive
			};
			const url = editingMemberId
				? `/api/members/${encodeURIComponent(editingMemberId)}`
				: '/api/members';
			const method = editingMemberId ? 'PATCH' : 'POST';
			await apiJson(url, { method, body: JSON.stringify(payload) }, 'Save failed');
			memberEditorOpen = false;
			await Promise.all([loadRoster(), syncStore.refreshBootstrap()]);
		} catch (error) {
			modalError = error instanceof Error ? error.message : 'Save failed';
		} finally {
			saving = false;
		}
	}

	async function promoteMember(m: AdminMemberRow) {
		errorMsg = null;
		statusToast = null;
		promoting = true;
		const nextRole = m.role === 'first_timer' ? 'regular_visitor' : 'member';
		try {
			await apiJson(
				`/api/members/${encodeURIComponent(m.id)}`,
				{ method: 'PATCH', body: JSON.stringify({ role: nextRole }) },
				'Unable to promote member'
			);
			pendingPromoteId = null;
			statusToast = `${m.fullName} updated to ${formatMemberRole(nextRole)}.`;
			await Promise.all([loadRoster(), syncStore.refreshBootstrap()]);
		} catch (error) {
			errorMsg = error instanceof Error ? error.message : 'Unable to promote member';
		} finally {
			promoting = false;
		}
	}
</script>

<div class="flex flex-col gap-4 pb-[calc(7.5rem+env(safe-area-inset-bottom))]">
	<div class="flex items-start justify-between gap-3">
		<div>
			<h1 class="font-display text-2xl font-extrabold tracking-tight">People &amp; Households</h1>
			<p class="mt-0.5 text-sm text-[var(--ink-muted)]">
				Roster directory, visitor promotion &amp; profiles
				{#if !loading}
					· <span class="tnum font-bold">{filteredMembers.length} shown</span>
				{/if}
			</p>
		</div>
		{#if onOpenSetup}
			<button
				type="button"
				onclick={onOpenSetup}
				class="nb-btn min-h-11 shrink-0 gap-1.5 bg-[var(--surface-card)] px-3 text-xs font-extrabold"
			>
				<Icon name="sliders" size={15} />
				<span>Setup</span>
			</button>
		{/if}
	</div>

	<div class="flex items-center gap-2">
		<div class="relative flex-1">
			<label for="people-search" class="sr-only">Search name or family</label>
			<span class="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-[var(--ink-muted)]">
				<Icon name="search" size={17} />
			</span>
			<input
				id="people-search"
				type="search"
				bind:value={search}
				placeholder="Search name or family"
				class="nb-input min-h-12 w-full {search ? 'pr-12' : 'pr-3'} pl-9 text-base sm:text-sm"
			/>
			{#if search}
				<button
					type="button"
					aria-label="Clear people search"
					onclick={() => (search = '')}
					class="absolute top-1/2 right-1 flex h-11 w-11 -translate-y-1/2 cursor-pointer items-center justify-center rounded-lg text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)]"
				>
					<Icon name="x" size={16} />
				</button>
			{/if}
		</div>
		<button
			type="button"
			disabled={offlineFallback}
			onclick={openAddMember}
			class="nb-btn nb-btn-primary min-h-12 shrink-0 gap-1.5 px-3.5 text-xs font-extrabold disabled:opacity-50"
		>
			<Icon name="plus" size={16} />
			<span>Member</span>
		</button>
	</div>

	{#if offlineFallback}
		<div class="nb-card-flat flex items-center justify-between gap-3 bg-[var(--gold-fill)] p-3 text-xs text-[var(--gold-ink)]">
			<span class="font-bold">
				Offline mode — showing cached roster (read-only). Connect to add or edit people.
			</span>
			<button
				type="button"
				onclick={() => void loadRoster()}
				class="nb-btn min-h-11 shrink-0 bg-[var(--surface-card)] px-3 text-xs font-bold text-[var(--ink-primary)]"
			>
				Retry
			</button>
		</div>
	{/if}

	<div class="flex flex-col gap-2">
		<div class="-mx-4 flex gap-2 overflow-x-auto px-4 pb-0.5 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0">
			{#each [
				{ id: 'all', label: 'All' },
				{ id: 'member', label: 'Members' },
				{ id: 'regular_visitor', label: 'Visitors' },
				{ id: 'first_timer', label: '1st Timers' }
			] as Array<{ id: 'all' | 'member' | 'regular_visitor' | 'first_timer'; label: string }> as chip (chip.id)}
				<button
					type="button"
					aria-pressed={roleFilter === chip.id}
					onclick={() => (roleFilter = chip.id)}
					class="nb-pill min-h-11 shrink-0 px-3.5 text-xs font-extrabold {roleFilter === chip.id
						? 'bg-[var(--accent-main)] text-[var(--on-accent)]'
						: 'bg-[var(--surface-card)]'}"
				>
					{chip.label}
				</button>
			{/each}
		</div>

		{#if !offlineFallback}
			<label class="flex min-h-11 cursor-pointer items-center gap-2.5 text-xs font-bold text-[var(--ink-muted)]">
				<input
					type="checkbox"
					bind:checked={includeArchived}
					onchange={() => loadRoster()}
					class="h-5 w-5 accent-[var(--accent-main)]"
				/>
				<span>Show archived members</span>
			</label>
		{/if}
	</div>

	{#if errorMsg}
		<p
			role="alert"
			class="nb-card-flat bg-[var(--danger-fill)] p-3 text-xs font-bold text-[var(--danger-ink)]"
		>
			{errorMsg}
		</p>
	{/if}

	{#if loading}
		<div class="nb-card-flat py-8 text-center text-sm font-semibold text-[var(--ink-muted)]">
			Loading roster...
		</div>
	{:else if filteredMembers.length === 0}
		<div class="nb-card-flat flex flex-col items-center gap-2 p-6 text-center">
			<p class="font-display text-base font-extrabold">No matching people</p>
			<p class="text-xs text-[var(--ink-muted)]">
				{search.trim()
					? `No roster entry matches "${search.trim()}".`
					: 'Add members individually or run a bulk CSV import in Church Setup.'}
			</p>
		</div>
	{:else}
		<div class="grid grid-cols-1 gap-3 md:grid-cols-2 md:items-start">
			{#each filteredMembers as m (m.id)}
				<div
					class="nb-card flex flex-col gap-2.5 p-3.5 {m.isActive ? '' : 'opacity-65'}"
				>
					<div class="flex items-center justify-between gap-2.5">
						<button
							type="button"
							onclick={() => (profileMemberId = m.id)}
							class="min-w-0 flex-1 cursor-pointer text-left"
						>
							<p class="truncate text-sm font-extrabold">{m.fullName}</p>
							<div class="mt-1 flex flex-wrap items-center gap-1.5">
								<span class="truncate text-xs font-medium text-[var(--ink-muted)]">
									{m.familyName ?? 'Individual'}
								</span>
								<span
									class="nb-pill px-2 py-0.5 text-[11px] font-bold {m.role === 'first_timer'
										? 'bg-[var(--gold-fill)] text-[var(--gold-ink)]'
										: m.role === 'regular_visitor'
											? 'bg-[var(--info-fill)] text-[var(--info-ink)]'
											: 'bg-[var(--surface-subtle)] text-[var(--ink-muted)]'}"
								>
									{formatMemberRole(m.role)}
								</span>
								{#if !m.isActive}
									<span class="nb-pill bg-[var(--surface-subtle)] px-2 py-0.5 text-[11px] font-bold text-[var(--ink-muted)]">
										Archived
									</span>
								{/if}
							</div>
						</button>

						<div class="flex shrink-0 gap-1.5">
							{#if !offlineFallback}
								{#if m.role !== 'member'}
									<button
										type="button"
										onclick={() => (pendingPromoteId = m.id)}
										class="nb-btn min-h-11 bg-[var(--accent-soft)] px-3 text-xs font-extrabold text-[var(--ink-primary)]"
									>
										{m.role === 'first_timer' ? '→ Visitor' : '→ Member'}
									</button>
								{/if}
								<button
									type="button"
									onclick={() => openEditMember(m)}
									class="nb-btn min-h-11 bg-[var(--surface-card)] px-3 text-xs font-bold"
								>
									Edit
								</button>
							{/if}
						</div>
					</div>

					{#if !offlineFallback && pendingPromoteId === m.id}
						<div class="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--card-border)] bg-[var(--accent-soft)] p-2.5 text-xs">
							<span class="font-bold">
								Update {m.fullName} to {m.role === 'first_timer' ? 'Regular Visitor' : 'Member'}?
							</span>
							<div class="flex gap-1.5">
								<button
									type="button"
									disabled={promoting}
									onclick={() => (pendingPromoteId = null)}
									class="nb-btn min-h-11 bg-[var(--surface-card)] px-3 text-xs font-bold"
								>
									Cancel
								</button>
								<button
									type="button"
									disabled={promoting}
									onclick={() => void promoteMember(m)}
									class="nb-btn nb-btn-primary min-h-11 px-3.5 text-xs font-extrabold disabled:opacity-60"
								>
									{promoting ? 'Updating...' : 'Confirm'}
								</button>
							</div>
						</div>
					{/if}
				</div>
			{/each}
		</div>
	{/if}

	{#if statusToast}
		<StatusToast message={statusToast} onDismiss={() => (statusToast = null)} />
	{/if}
</div>

<MemberEditorSheet
	open={memberEditorOpen}
	{editingMemberId}
	{households}
	bind:fullName
	bind:householdId
	bind:newFamilyName
	bind:role
	bind:contactNumber
	bind:messengerHandle
	bind:isActive
	{saving}
	{modalError}
	onSubmit={saveMember}
	onClose={() => (memberEditorOpen = false)}
/>

<MemberProfileSheet memberId={profileMemberId} onClose={() => (profileMemberId = null)} />
