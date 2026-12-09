<script lang="ts">
	import { doorwayPrefs } from '$lib/client/preferences.svelte';
	import type { CheckInFilterMode, CheckInViewModel } from '$lib/client/sync-store.svelte';
	import { getEventColorHex } from '$lib/shared/event-colors';
	import type { AttendanceLogItem, MemberItem, ServiceItem } from '$lib/shared/types';
	import CheckInMemberRow from './CheckInMemberRow.svelte';
	import Icon from './Icon.svelte';

	let {
		displayedService,
		model,
		getLog,
		searchQuery = $bindable(''),
		filterMode = $bindable('all'),
		viewMode,
		serviceCardHidden,
		online,
		onChangeViewMode,
		onMemberTap,
		onCheckInFamily,
		onOpenQuickVisitor,
		onOpenServicePicker
	}: {
		displayedService: ServiceItem;
		model: CheckInViewModel;
		getLog: (memberId: string) => AttendanceLogItem | undefined;
		searchQuery: string;
		filterMode: CheckInFilterMode;
		viewMode: 'families' | 'az';
		serviceCardHidden: boolean;
		online: boolean;
		onChangeViewMode: (mode: 'families' | 'az') => void;
		onMemberTap: (member: MemberItem) => void;
		onCheckInFamily: (familyName: string, groupMembers: Array<MemberItem>) => void;
		onOpenQuickVisitor: (prefill?: string) => void;
		onOpenServicePicker: () => void;
	} = $props();
</script>

<!-- Sticky Search, View Switch & Filter Strip -->
<div
	class="sticky top-[calc(3.5rem+max(0.625rem,env(safe-area-inset-top)))] z-20 -mx-4 border-b-2 border-[var(--surface-border)] bg-[var(--surface-bg)] px-4 pt-1 pb-3"
>
	{#if serviceCardHidden}
		<div class="mb-2 flex items-center justify-between gap-2 text-xs">
			<span class="flex min-w-0 items-center gap-1.5 font-extrabold">
				<span
					class="h-2.5 w-2.5 shrink-0 rounded-full border border-[var(--surface-border)]"
					style:background-color={getEventColorHex(displayedService.eventColor)}
				></span>
				<span class="truncate">{displayedService.eventTypeName}</span>
				<span class="tnum shrink-0 font-semibold text-[var(--ink-muted)]">
					({displayedService.serviceDate})
				</span>
			</span>
			<span
				class="tnum shrink-0 rounded-md border border-[var(--surface-border)] bg-[var(--accent-soft)] px-2 py-0.5 font-extrabold"
			>
				{model.presentCount} present
			</span>
		</div>
	{/if}

	<div class="flex items-center gap-2">
		<div class="relative flex-1">
			<label for="checkin-search" class="sr-only">Search name or family</label>
			<span class="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-[var(--ink-muted)]">
				<Icon name="search" size={16} />
			</span>
			<input
				id="checkin-search"
				type="text"
				inputmode="search"
				bind:value={searchQuery}
				placeholder="Search name or family..."
				class="nb-input min-h-12 w-full pr-12 pl-9 text-base font-medium"
			/>
			{#if searchQuery.length > 0}
				<button
					type="button"
					aria-label="Clear search"
					onclick={() => (searchQuery = '')}
					class="absolute top-1/2 right-1 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-lg hover:bg-[var(--surface-subtle)]"
				>
					<Icon name="x" size={16} />
				</button>
			{/if}
		</div>

		<div class="flex shrink-0 rounded-[var(--radius-control)] border-2 border-[var(--surface-border)] bg-[var(--surface-card)] p-0.5">
			<button
				type="button"
				aria-pressed={viewMode === 'families'}
				onclick={() => onChangeViewMode('families')}
				class="min-h-11 rounded-lg px-2.5 text-xs font-extrabold {viewMode === 'families'
					? 'bg-[var(--accent-main)] text-[var(--on-accent)]'
					: 'text-[var(--ink-muted)]'}"
			>
				Families
			</button>
			<button
				type="button"
				aria-pressed={viewMode === 'az'}
				onclick={() => onChangeViewMode('az')}
				class="min-h-11 rounded-lg px-2.5 text-xs font-extrabold {viewMode === 'az'
					? 'bg-[var(--accent-main)] text-[var(--on-accent)]'
					: 'text-[var(--ink-muted)]'}"
			>
				A–Z
			</button>
		</div>
	</div>

	<div class="mt-2.5 flex gap-2 overflow-x-auto pb-0.5">
		{#each [
			{ id: 'all', label: `All (${model.filterCounts.all})` },
			{ id: 'unchecked', label: `Unchecked (${model.filterCounts.unchecked})` },
			{ id: 'present', label: `Present (${model.filterCounts.present})` },
			{ id: 'visitors', label: `Visitors (${model.filterCounts.visitors})` }
		] as Array<{ id: CheckInFilterMode; label: string }> as chip (chip.id)}
			<button
				type="button"
				aria-pressed={filterMode === chip.id}
				onclick={() => (filterMode = chip.id)}
				class="nb-pill tnum min-h-11 shrink-0 px-3.5 text-xs font-extrabold {filterMode === chip.id
					? 'bg-[var(--accent-main)] text-[var(--on-accent)]'
					: 'bg-[var(--surface-card)] text-[var(--ink-primary)]'}"
			>
				{chip.label}
			</button>
		{/each}
	</div>
</div>

{#if displayedService.audienceScope === 'assigned_group'}
	<p class="nb-card-flat bg-[var(--info-fill)] px-3.5 py-2 text-xs font-bold text-[var(--info-ink)]">
		Showing expected {displayedService.eventTypeName} roster. Search by name or use + Visitor to check in guests.
	</p>
{/if}

{#if model.filteredMembers.length === 0}
	<div class="nb-card p-6 text-center">
		<p class="text-sm font-bold">
			{searchQuery.trim()
				? `No match for "${searchQuery.trim()}"`
				: 'No people match this filter.'}
		</p>
		{#if searchQuery.trim()}
			<button
				type="button"
				onclick={() => onOpenQuickVisitor(searchQuery.trim())}
				class="nb-btn-primary mt-3 inline-flex min-h-11 items-center gap-1.5 px-4 text-xs font-extrabold"
			>
				<Icon name="plus" size={15} />
				<span>Add &quot;{searchQuery.trim()}&quot; as Visitor</span>
			</button>
		{:else if filterMode !== 'all'}
			<button
				type="button"
				onclick={() => (filterMode = 'all')}
				class="nb-btn mt-3 min-h-11 bg-[var(--surface-card)] px-4 text-xs font-extrabold"
			>
				Show All People
			</button>
		{/if}
	</div>
{:else if viewMode === 'families'}
	<div class="flex flex-col gap-3.5">
		{#each model.groupedFamilies as group (group.id)}
			{@const fullStats = model.fullHouseholdStats.get(group.id)}
			{@const checkedCount = fullStats ? fullStats.present : group.members.filter((m) => getLog(m.id)?.status === 'present').length}
			{@const totalCount = fullStats ? fullStats.total : group.members.length}
			{@const visibleChecked = group.members.filter((m) => getLog(m.id)?.status === 'present').length}
			{@const allVisibleChecked = visibleChecked === group.members.length}
			<section class="nb-card {doorwayPrefs.value.density === 'compact' ? 'p-3' : 'p-4'}">
				<div class="mb-2.5 flex items-center justify-between gap-2">
					<div class="min-w-0">
						<h2 class="truncate text-base font-extrabold">{group.familyName}</h2>
						<p class="tnum text-xs font-semibold text-[var(--ink-muted)]">
							{checkedCount}/{totalCount} present
						</p>
					</div>

					{#if group.id !== '__individuals__' && group.members.length > 1 && displayedService.status === 'open'}
						<button
							type="button"
							disabled={allVisibleChecked}
							onclick={() => onCheckInFamily(group.familyName, group.members)}
							class="min-h-11 shrink-0 px-3.5 text-xs font-extrabold {allVisibleChecked
								? 'rounded-[var(--radius-control)] border-2 border-[var(--surface-border)] bg-[var(--surface-subtle)] text-[var(--ink-muted)]'
								: 'nb-btn-primary'}"
						>
							{allVisibleChecked ? 'All Checked In' : 'Check In All'}
						</button>
					{/if}
				</div>

				<div class="flex flex-col gap-2">
					{#each group.members as member (member.id)}
						<CheckInMemberRow {member} log={getLog(member.id)} onTap={onMemberTap} />
					{/each}
				</div>
			</section>
		{/each}
	</div>
{:else}
	<div class="flex flex-col gap-2.5">
		{#each model.filteredMembers as member (member.id)}
			{@const fam = member.householdId ? model.householdNameById.get(member.householdId) : null}
			<CheckInMemberRow
				{member}
				log={getLog(member.id)}
				subtitle={fam}
				minHeightClass={doorwayPrefs.value.density === 'compact' ? 'min-h-11 px-3.5' : 'min-h-14 px-4'}
				onTap={onMemberTap}
			/>
		{/each}
	</div>
{/if}

<div class="mt-2 rounded-xl border-2 border-[var(--surface-border)] bg-[var(--surface-subtle)] p-3.5">
	<div class="flex items-center justify-between gap-3">
		<div class="min-w-0">
			<p class="text-xs font-extrabold">
				{displayedService.status === 'open' ? 'Done welcoming people?' : 'Service is closed'}
			</p>
			<p class="text-[11px] font-medium text-[var(--ink-muted)]">
				{!online
					? 'Connect online to open or close this service.'
					: displayedService.status === 'open'
						? 'Open the end-of-service drawer to lock attendance.'
						: 'Reopen if you need to edit or clear check-ins.'}
			</p>
		</div>
		<button
			type="button"
			onclick={onOpenServicePicker}
			class="nb-btn min-h-11 shrink-0 bg-[var(--surface-card)] px-3 text-xs font-extrabold"
		>
			{displayedService.status === 'open' ? 'End Service' : 'Reopen'}
		</button>
	</div>
</div>
