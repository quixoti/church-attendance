<script lang="ts">
	import type { AttendanceLogItem, MemberItem } from '$lib/shared/types';
	import Icon from './Icon.svelte';

	let {
		member,
		log,
		subtitle = null,
		minHeightClass = 'min-h-12 px-3.5',
		onTap
	}: {
		member: MemberItem;
		log: AttendanceLogItem | undefined;
		subtitle?: string | null;
		minHeightClass?: string;
		onTap: (member: MemberItem) => void;
	} = $props();

	let badge = $derived(
		member.role === 'first_timer'
			? '1st Timer'
			: member.role === 'regular_visitor'
				? 'Visitor'
				: null
	);

	let surfaceClass = $derived(
		log?.status === 'present'
			? 'bg-[var(--accent-soft)]'
			: log?.status === 'absent'
				? 'bg-[var(--gold-fill)]'
				: log?.status === 'excused'
					? 'bg-[var(--surface-subtle)]'
					: 'bg-[var(--surface-card)]'
	);
</script>

<button
	type="button"
	data-row="checkin"
	aria-pressed={log?.status === 'present'}
	onclick={() => onTap(member)}
	class="nb-btn flex w-full items-center justify-between gap-3 text-left {minHeightClass} {surfaceClass}"
>
	<div class="min-w-0">
		<div class="flex items-center gap-2">
			<span class="truncate text-sm font-bold {log?.status === 'excused' ? 'text-[var(--ink-muted)]' : ''}">{member.fullName}</span>
			{#if badge}
				<span
					class="shrink-0 rounded-md border border-[var(--card-border)] bg-[var(--info-fill)] px-2 py-0.5 text-[11px] font-extrabold text-[var(--info-ink)]"
				>
					{badge}
				</span>
			{/if}
		</div>
		{#if subtitle}
			<p class="truncate text-xs font-medium text-[var(--ink-muted)]">{subtitle}</p>
		{/if}
	</div>

	<span class="shrink-0">
		{#if log?.status === 'present'}
			<span
				class="inline-flex items-center gap-1 rounded-md border-2 border-[var(--card-border)] bg-[var(--accent-main)] px-2 py-0.5 text-[11px] font-extrabold text-[var(--on-accent)]"
			>
				<Icon name="check" size={13} />
				<span>{log.isLate ? 'LATE' : 'PRESENT'}</span>
			</span>
		{:else if log?.status === 'absent'}
			<span
				class="rounded-md border border-[var(--surface-border)] bg-[var(--surface-card)] px-2 py-0.5 text-[11px] font-extrabold text-[var(--gold-ink)]"
			>
				ABSENT
			</span>
		{:else if log?.status === 'excused'}
			<span class="text-xs font-bold text-[var(--ink-muted)]">Excused</span>
		{:else}
			<span class="text-xs font-bold text-[var(--ink-muted)]">Check in</span>
		{/if}
	</span>
</button>
