<script lang="ts">
	import { getEventColorHex } from '$lib/shared/event-colors';
	import type { EventTypeItem, ServiceItem, UserRole } from '$lib/shared/types';
	import Icon from './Icon.svelte';

	let {
		displayedService,
		activeService,
		suggestedEventType,
		needsTodayBanner,
		eventTypesCount,
		presentCount,
		todayDate,
		online,
		actionBusy,
		userRole,
		serviceCardEl = $bindable(null),
		onOpenPicker,
		onStartToday,
		onAllowPastFallback,
		onOpenSetup
	}: {
		displayedService: ServiceItem | null;
		activeService: ServiceItem | null;
		suggestedEventType: EventTypeItem | null;
		needsTodayBanner: boolean;
		eventTypesCount: number;
		presentCount: number;
		todayDate: string;
		online: boolean;
		actionBusy: boolean;
		userRole: UserRole;
		serviceCardEl?: HTMLDivElement | null;
		onOpenPicker: () => void;
		onStartToday: () => void;
		onAllowPastFallback: () => void;
		onOpenSetup?: () => void;
	} = $props();
</script>

{#if displayedService}
	<div bind:this={serviceCardEl} class="nb-card p-3.5">
		<div class="flex items-center justify-between gap-2.5">
			<button
				type="button"
				onclick={onOpenPicker}
				class="flex min-h-11 min-w-0 flex-1 items-center justify-between gap-2 rounded-lg text-left"
			>
				<div class="min-w-0 flex-1">
					<div class="flex items-center gap-2">
						<span
							class="h-3 w-3 shrink-0 rounded-full border border-[var(--surface-border)]"
							style:background-color={getEventColorHex(displayedService.eventColor)}
						></span>
						<span class="font-display truncate text-lg font-extrabold">
							{displayedService.eventTypeName}
						</span>
						<span
							class="shrink-0 rounded-md border-2 border-[var(--surface-border)] px-2 py-0.5 text-[10px] font-extrabold uppercase {displayedService.status ===
							'open'
								? 'bg-[var(--accent-soft)] text-[var(--ink-primary)]'
								: 'bg-[var(--surface-subtle)] text-[var(--ink-muted)]'}"
						>
							{displayedService.status}
						</span>
					</div>
					<p class="tnum mt-0.5 flex items-center gap-1 text-xs font-semibold text-[var(--ink-muted)]">
						<Icon name="calendar" size={13} />
						<span>{displayedService.serviceDate} · Switch or End Service</span>
					</p>
				</div>
				<span class="shrink-0 text-[var(--ink-muted)]">
					<Icon name="chevron-right" size={16} />
				</span>
			</button>

			<div
				class="shrink-0 rounded-xl border-2 border-[var(--surface-border)] bg-[var(--accent-main)] px-3.5 py-1.5 text-center text-[var(--on-accent)] shadow-[var(--shadow-sm)]"
			>
				<p class="tnum font-display text-xl leading-none font-extrabold">{presentCount}</p>
				<p class="mt-0.5 text-[10px] font-extrabold uppercase">Present</p>
			</div>
		</div>

		{#if needsTodayBanner && suggestedEventType}
			<div
				class="mt-3 flex items-center justify-between gap-2.5 border-t-2 border-[var(--surface-border)] pt-3"
			>
				<div class="min-w-0">
					<p class="tnum text-xs font-bold">
						Today ({todayDate}): Start {suggestedEventType.name}?
					</p>
					{#if !online}
						<p class="text-[11px] font-medium text-[var(--ink-muted)]">
							Offline — connect online to open today&apos;s service.
						</p>
					{/if}
				</div>
				<button
					type="button"
					disabled={actionBusy || !online}
					onclick={onStartToday}
					class="nb-btn-primary min-h-11 shrink-0 px-3 text-xs font-extrabold disabled:opacity-50"
				>
					{actionBusy ? 'Opening...' : 'Open Now'}
				</button>
			</div>
		{/if}
	</div>
{:else}
	<div class="nb-card p-5 text-center">
		<h2 class="text-lg font-extrabold">
			{eventTypesCount === 0
				? 'Church Setup Needed'
				: needsTodayBanner && suggestedEventType
					? `Start ${suggestedEventType.name} Today?`
					: 'No Active Service Selected'}
		</h2>
		<p class="tnum mt-1 text-xs font-medium text-[var(--ink-muted)]">
			{#if eventTypesCount === 0}
				{userRole === 'admin'
					? 'Create your first weekly service (Sunday Worship, Midweek Prayer) or import members.'
					: 'No event types configured yet. Ask your pastor or admin to add a service first.'}
			{:else if !online}
				You are currently offline. Connect to Wi-Fi/data to open today&apos;s service.
			{:else}
				Today is {todayDate}. Start today&apos;s service before checking people in.
			{/if}
		</p>
		{#if eventTypesCount === 0 && userRole === 'admin' && onOpenSetup}
			<div class="mt-4 flex justify-center">
				<button
					type="button"
					onclick={onOpenSetup}
					class="nb-btn-primary min-h-12 gap-2 px-5 text-sm font-extrabold"
				>
					<Icon name="sliders" size={16} />
					<span>Open Church Setup</span>
				</button>
			</div>
		{:else if eventTypesCount > 0}
			<div class="mt-4 flex flex-wrap justify-center gap-2">
				{#if needsTodayBanner && suggestedEventType}
					<button
						type="button"
						disabled={actionBusy || !online}
						onclick={onStartToday}
						class="nb-btn-primary min-h-12 px-5 text-sm font-extrabold disabled:opacity-50"
					>
						{actionBusy ? 'Opening...' : 'Open Today'}
					</button>
				{/if}
				<button
					type="button"
					onclick={onOpenPicker}
					class="nb-btn min-h-12 bg-[var(--surface-subtle)] px-4 text-sm font-bold"
				>
					Choose Event
				</button>
			</div>
			{#if needsTodayBanner && activeService}
				<button
					type="button"
					onclick={onAllowPastFallback}
					class="mt-2 inline-flex min-h-11 items-center px-3 text-xs font-bold text-[var(--ink-muted)] underline underline-offset-2 hover:text-[var(--ink-primary)]"
				>
					Review past service ({activeService.eventTypeName} · {activeService.serviceDate})
				</button>
			{/if}
		{/if}
	</div>
{/if}
