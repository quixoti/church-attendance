<script lang="ts">
	import { EVENT_COLOR_OPTIONS } from '$lib/shared/event-colors';
	import type { AudienceScope, CloseBehavior, StreakMode } from '$lib/shared/types';
	import Icon from './Icon.svelte';

	const WEEKDAYS = [
		{ value: '', label: 'None (Manual)' },
		{ value: '0', label: 'Sunday' },
		{ value: '1', label: 'Monday' },
		{ value: '2', label: 'Tuesday' },
		{ value: '3', label: 'Wednesday' },
		{ value: '4', label: 'Thursday' },
		{ value: '5', label: 'Friday' },
		{ value: '6', label: 'Saturday' }
	];

	let {
		editingId,
		name = $bindable(''),
		color = $bindable('emerald'),
		defaultWeekday = $bindable(''),
		closeBehavior = $bindable<CloseBehavior>('present_only'),
		streakMode = $bindable<StreakMode>('none'),
		streakThreshold = $bindable(2),
		includeRegularVisitors = $bindable(false),
		audienceScope = $bindable<AudienceScope>('all_eligible'),
		isActive = $bindable(true),
		saving,
		formError,
		onCancel,
		onSubmit
	}: {
		editingId: string | null;
		name: string;
		color: string;
		defaultWeekday: string;
		closeBehavior: CloseBehavior;
		streakMode: StreakMode;
		streakThreshold: number;
		includeRegularVisitors: boolean;
		audienceScope: AudienceScope;
		isActive: boolean;
		saving: boolean;
		formError: string | null;
		onCancel: () => void;
		onSubmit: (event: SubmitEvent) => void;
	} = $props();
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
		<h3 class="font-display text-base font-extrabold">
			{editingId ? 'Edit Event Type' : 'New Event Type'}
		</h3>
	</div>

	<form class="nb-card flex flex-col gap-3 p-4" onsubmit={onSubmit}>
		<label class="flex flex-col gap-1 text-xs font-bold">
			<span>Event Name</span>
			<input
				type="text"
				required
				bind:value={name}
				placeholder="e.g. Prayer Meeting"
				class="nb-input min-h-12 px-3.5 text-base sm:text-sm"
			/>
		</label>

		<div class="flex flex-col gap-1.5 text-xs font-bold">
			<span>Event Color</span>
			<div class="flex flex-wrap gap-2">
				{#each EVENT_COLOR_OPTIONS as opt (opt.id)}
					<button
						type="button"
						aria-pressed={color === opt.id}
						onclick={() => (color = opt.id)}
						class="nb-btn min-h-11 gap-1.5 px-3 text-xs font-bold {color === opt.id
							? 'bg-[var(--accent-soft)] text-[var(--ink-primary)]'
							: 'bg-[var(--surface-card)]'}"
					>
						<span
							class="h-3.5 w-3.5 rounded-full border border-[var(--surface-border)]"
							style:background-color={opt.hex}
						></span>
						<span>{opt.label}</span>
					</button>
				{/each}
			</div>
		</div>

		<label class="flex flex-col gap-1 text-xs font-bold">
			<span>Default Weekday</span>
			<select bind:value={defaultWeekday} class="nb-input min-h-12 px-3 text-base sm:text-sm">
				{#each WEEKDAYS as wd (wd.value)}
					<option value={wd.value}>{wd.label}</option>
				{/each}
			</select>
		</label>

		<label class="flex flex-col gap-1 text-xs font-bold">
			<span>Close Service Behavior</span>
			<select bind:value={closeBehavior} class="nb-input min-h-12 px-3 text-base sm:text-sm">
				<option value="infer_absent">Mark unchecked eligible members Absent</option>
				<option value="present_only">Present-Only (lock headcount, no absences)</option>
			</select>
			<span class="text-[11px] font-medium text-[var(--ink-muted)]">
				Tracks who missed when closing a service, or locks headcount only without marking anyone absent.
			</span>
		</label>

		<div class="grid gap-2 {streakMode === 'none' || closeBehavior === 'present_only' ? 'grid-cols-1' : 'grid-cols-2'}">
			<label class="flex flex-col gap-1 text-xs font-bold">
				<span>Absentee Streak Mode</span>
				<select
					bind:value={streakMode}
					disabled={closeBehavior === 'present_only'}
					class="nb-input min-h-12 px-2.5 text-base disabled:cursor-not-allowed disabled:opacity-55 sm:text-sm"
				>
					<option value="none">No Streak Alerts</option>
					<option value="main_streak">Main Worship Streak</option>
					<option value="own_streak">Own Separate Streak</option>
				</select>
			</label>

			{#if streakMode !== 'none' && closeBehavior !== 'present_only'}
				<label class="flex flex-col gap-1 text-xs font-bold">
					<span>Alert After (weeks)</span>
					<input
						type="number"
						min="1"
						max="12"
						bind:value={streakThreshold}
						class="nb-input tnum min-h-12 px-3.5 text-base sm:text-sm"
					/>
				</label>
			{/if}
		</div>
		{#if closeBehavior === 'present_only'}
			<p class="-mt-1.5 text-[11px] font-medium text-[var(--ink-muted)]">
				Present-Only services never mark anyone absent, so streak alerts are turned off.
			</p>
		{:else if streakMode !== 'none'}
			<p class="-mt-1.5 text-[11px] font-medium text-[var(--ink-muted)]">
				{streakMode === 'main_streak'
					? 'Counts missed services alongside Sunday/Midweek in one main follow-up streak.'
					: 'Tracks consecutive misses for this gathering on its own (e.g. Youth or Cell Group).'}
			</p>
		{/if}

		<label class="flex flex-col gap-1 text-xs font-bold">
			<span>Expected Audience</span>
			<select bind:value={audienceScope} class="nb-input min-h-12 px-3 text-base sm:text-sm">
				<option value="all_eligible">All Active Members</option>
				<option value="assigned_group">Assigned Group Only (e.g. Youth / Choir)</option>
			</select>
		</label>

		<label class="nb-card-flat flex min-h-11 cursor-pointer items-center justify-between bg-[var(--surface-subtle)] px-3.5 text-xs font-bold">
			<span>Also track Regular Visitors as absent</span>
			<input
				type="checkbox"
				bind:checked={includeRegularVisitors}
				class="h-5 w-5 accent-[var(--accent-main)]"
			/>
		</label>

		{#if editingId}
			<label class="nb-card-flat flex min-h-11 cursor-pointer items-center justify-between bg-[var(--surface-subtle)] px-3.5 text-xs font-bold">
				<span>Active</span>
				<input
					type="checkbox"
					bind:checked={isActive}
					class="h-5 w-5 accent-[var(--accent-main)]"
				/>
			</label>
		{/if}

		{#if formError}
			<p
				role="alert"
				class="nb-card-flat bg-[var(--danger-fill)] p-3 text-xs font-bold text-[var(--danger-ink)]"
			>
				{formError}
			</p>
		{/if}

		<div class="mt-2 grid grid-cols-2 gap-3">
			<button
				type="button"
				onclick={onCancel}
				class="nb-btn min-h-12 bg-[var(--surface-card)] text-sm font-bold"
			>
				Cancel
			</button>
			<button
				type="submit"
				disabled={saving}
				class="nb-btn nb-btn-primary min-h-12 text-sm font-extrabold disabled:opacity-60"
			>
				{saving ? 'Saving...' : 'Save Event'}
			</button>
		</div>
	</form>
</div>
