<script lang="ts">
	import { formatMemberRole } from '$lib/shared/types';
import type { MemberItem } from '$lib/shared/types';
	import Icon from './Icon.svelte';

	let {
		eventName,
		members,
		householdNameById,
		selectedIds,
		saving,
		formError,
		onToggleMember,
		onSelectAll,
		onClearAll,
		onCancel,
		onSave
	}: {
		eventName: string;
		members: Array<MemberItem>;
		householdNameById: Map<string, string>;
		selectedIds: Set<string>;
		saving: boolean;
		formError: string | null;
		onToggleMember: (memberId: string) => void;
		onSelectAll: () => void;
		onClearAll: () => void;
		onCancel: () => void;
		onSave: () => void;
	} = $props();

	let groupSearch = $state('');

	let filteredMembers = $derived.by(() => {
		const q = groupSearch.trim().toLowerCase();
		if (!q) {return members;}
		return members.filter((m) => {
			const fam = m.householdId ? (householdNameById.get(m.householdId) ?? '') : '';
			return m.fullName.toLowerCase().includes(q) || fam.toLowerCase().includes(q);
		});
	});
</script>

<div class="flex flex-col gap-3">
	<div class="flex items-center justify-between gap-2">
		<button
			type="button"
			onclick={onCancel}
			class="nb-btn min-h-11 gap-1.5 bg-[var(--surface-card)] px-3 text-xs font-extrabold"
		>
			<Icon name="undo" size={14} />
			<span>Back to Events</span>
		</button>
		<h3 class="font-display truncate text-base font-extrabold">{eventName} Roster</h3>
	</div>

	<div class="nb-card flex flex-col gap-3 p-4">
		<p class="text-xs text-[var(--ink-muted)]">
			<span class="tnum font-bold text-[var(--ink-primary)]">{selectedIds.size}</span>
			selected as expected. Others can still check in as guests without being marked absent.
		</p>

		<div class="flex items-center gap-2">
			<label for="group-roster-search" class="sr-only">Filter members</label>
			<input
				id="group-roster-search"
				type="search"
				bind:value={groupSearch}
				placeholder="Filter roster..."
				class="nb-input min-h-11 flex-1 px-3 text-base sm:text-sm"
			/>
			<button
				type="button"
				onclick={onSelectAll}
				class="nb-btn min-h-11 shrink-0 bg-[var(--surface-card)] px-2.5 text-xs font-bold"
			>
				Select All
			</button>
			<button
				type="button"
				onclick={onClearAll}
				class="nb-btn min-h-11 shrink-0 bg-[var(--surface-card)] px-2.5 text-xs font-bold"
			>
				Clear
			</button>
		</div>

		<div class="flex max-h-64 flex-col gap-1.5 overflow-y-auto pr-1">
			{#each filteredMembers as m (m.id)}
				{@const fam = m.householdId ? (householdNameById.get(m.householdId) ?? null) : null}
				<label
					class="nb-card-flat flex min-h-12 cursor-pointer items-center justify-between gap-2 bg-[var(--surface-subtle)] px-3.5 py-2 text-sm font-semibold"
				>
					<div class="min-w-0">
						<p class="truncate font-bold">{m.fullName}</p>
						<p class="truncate text-[11px] font-medium text-[var(--ink-muted)]">
							{fam ?? 'Individual'} · {formatMemberRole(m.role)}
						</p>
					</div>
					<input
						type="checkbox"
						checked={selectedIds.has(m.id)}
						onchange={() => onToggleMember(m.id)}
						class="h-5 w-5 shrink-0 accent-[var(--accent-main)]"
					/>
				</label>
			{/each}
		</div>

		{#if formError}
			<p
				role="alert"
				class="nb-card-flat bg-[var(--danger-fill)] p-3 text-xs font-bold text-[var(--danger-ink)]"
			>
				{formError}
			</p>
		{/if}

		<div class="grid grid-cols-2 gap-3">
			<button
				type="button"
				onclick={onCancel}
				class="nb-btn min-h-12 bg-[var(--surface-card)] text-sm font-bold"
			>
				Cancel
			</button>
			<button
				type="button"
				disabled={saving}
				onclick={onSave}
				class="nb-btn nb-btn-primary min-h-12 text-sm font-extrabold disabled:opacity-60"
			>
				{saving ? 'Saving...' : 'Save Group'}
			</button>
		</div>
	</div>
</div>
