<script lang="ts">
	import { getEventColorHex } from '$lib/shared/event-colors';
	import type { EventTypeItem, ServiceItem } from '$lib/shared/types';
	import Icon from './Icon.svelte';
	import SheetDialog from './SheetDialog.svelte';

	let {
		open = false,
		services,
		eventTypes,
		activeService,
		presentCount = 0,
		predictedAbsentOnClose = 0,
		todayDate,
		online = true,
		onSelect,
		onCreate,
		onCloseService,
		onReopenService,
		onClose
	}: {
		open: boolean;
		services: Array<ServiceItem>;
		eventTypes: Array<EventTypeItem>;
		activeService: ServiceItem | null;
		presentCount?: number;
		predictedAbsentOnClose?: number;
		todayDate: string;
		online: boolean;
		onSelect: (serviceId: string) => void;
		onCreate: (eventTypeId: string, serviceDate: string) => Promise<void>;
		onCloseService: (serviceId: string) => Promise<void>;
		onReopenService: (serviceId: string) => Promise<void>;
		onClose: () => void;
	} = $props();

	let newEventTypeId = $state('');
	let newDate = $state('');
	let creating = $state(false);
	let closingBusy = $state(false);
	let confirmCloseExpanded = $state(false);
	let errorMsg = $state('');

	let effectiveEventTypeId = $derived(newEventTypeId || eventTypes[0]?.id || '');
	let effectiveDate = $derived(newDate || todayDate);

	function dismiss() {
		confirmCloseExpanded = false;
		errorMsg = '';
		onClose();
	}

	async function handleCreate(event: SubmitEvent) {
		event.preventDefault();
		if (!effectiveEventTypeId) {return;}
		errorMsg = '';
		creating = true;
		try {
			await onCreate(effectiveEventTypeId, effectiveDate);
			dismiss();
		} catch (error) {
			errorMsg = error instanceof Error ? error.message : 'Unable to open service';
		} finally {
			creating = false;
		}
	}

	async function runServiceAction(action: (serviceId: string) => Promise<void>, fallbackError: string) {
		if (!activeService) {return;}
		errorMsg = '';
		closingBusy = true;
		try {
			await action(activeService.id);
			dismiss();
		} catch (error) {
			errorMsg = error instanceof Error ? error.message : fallbackError;
		} finally {
			closingBusy = false;
		}
	}

	const handleConfirmClose = () => runServiceAction(onCloseService, 'Unable to close service');
	const handleReopen = () => runServiceAction(onReopenService, 'Unable to reopen service');
</script>

<SheetDialog {open} labelledBy="service-picker-title" onClose={dismiss}>
	<div class="flex items-center justify-between gap-3 border-b-2 border-[var(--surface-border)] pb-3">
		<h2 id="service-picker-title" class="text-xl font-extrabold">Service &amp; End-of-Service</h2>
		<button
			type="button"
			onclick={dismiss}
			class="nb-btn min-h-11 gap-1.5 bg-[var(--surface-subtle)] px-3 text-xs font-bold"
		>
			<Icon name="x" size={16} />
			<span>Close</span>
		</button>
	</div>

			{#if errorMsg}
				<div
					role="alert"
					class="mt-3 rounded-xl border-2 border-[var(--surface-border)] bg-[var(--danger-fill)] px-3.5 py-2.5 text-xs font-bold text-[var(--danger-ink)]"
				>
					{errorMsg}
				</div>
			{/if}

			<!-- End-of-Service Confirmation Drawer Section -->
			{#if activeService}
				<div
					class="mt-4 rounded-xl border-2 border-[var(--surface-border)] p-4 {confirmCloseExpanded
						? 'bg-[var(--gold-fill)] text-[var(--gold-ink)]'
						: activeService.status === 'open'
							? 'bg-[var(--accent-soft)] text-[var(--ink-primary)]'
							: 'bg-[var(--surface-subtle)] text-[var(--ink-primary)]'}"
				>
					<div class="flex items-start justify-between gap-2">
						<div class="min-w-0">
							<h3 class="flex items-center gap-2 text-base font-extrabold text-[var(--ink-primary)]">
								<span
									class="h-3 w-3 shrink-0 rounded-full border border-[var(--surface-border)]"
									style:background-color={getEventColorHex(activeService.eventColor)}
								></span>
								<span class="truncate">
									{activeService.eventTypeName} · <span class="tnum">{activeService.serviceDate}</span>
								</span>
							</h3>
							<p class="mt-0.5 text-xs font-semibold text-[var(--ink-primary)]">
								<span class="tnum">{presentCount}</span> present · Status:{' '}
								<span class="uppercase">{activeService.status}</span>
							</p>
						</div>
					</div>

					{#if !online}
						<p class="mt-2.5 rounded-lg border border-[var(--surface-border)] bg-[var(--surface-card)] px-3 py-2 text-xs font-semibold text-[var(--ink-primary)]">
							Offline: reconnect to Wi-Fi/data before closing or reopening a service. Saved check-ins stay queued safely.
						</p>
					{:else if activeService.status === 'open'}
						{#if !confirmCloseExpanded}
							<button
								type="button"
								onclick={() => (confirmCloseExpanded = true)}
								class="nb-btn mt-3 flex min-h-11 w-full items-center justify-center gap-2 bg-[var(--surface-card)] px-4 text-xs font-extrabold text-[var(--ink-primary)]"
							>
								<Icon name="lock" size={15} />
								<span>Wrap Up &amp; Close Service</span>
							</button>
						{:else}
							<div class="mt-3 rounded-xl border-2 border-[var(--surface-border)] bg-[var(--surface-card)] p-3 text-[var(--ink-primary)]">
								<p class="text-xs leading-relaxed">
									{#if activeService.closeBehavior === 'present_only'}
										<strong class="tnum">{presentCount} present</strong> will be locked. This event is
										<strong>Present-Only</strong>, so nobody is marked absent.
									{:else}
										<strong class="tnum">{presentCount} present</strong> logged.{' '}
										<strong class="tnum">{predictedAbsentOnClose}</strong> unchecked active members will
										be marked <strong>Absent</strong> (snoozed members become Excused). Latecomers can
										still be checked in afterwards.
									{/if}
								</p>
								<div class="mt-3 grid grid-cols-2 gap-2">
									<button
										type="button"
										onclick={() => (confirmCloseExpanded = false)}
										class="nb-btn min-h-11 bg-[var(--surface-subtle)] text-xs font-bold"
									>
										Keep Open
									</button>
									<button
										type="button"
										disabled={closingBusy}
										onclick={handleConfirmClose}
										class="nb-btn-primary min-h-11 text-xs font-extrabold disabled:opacity-60"
									>
										{closingBusy ? 'Closing...' : 'Confirm Close'}
									</button>
								</div>
							</div>
						{/if}
					{:else}
						<button
							type="button"
							disabled={closingBusy}
							onclick={handleReopen}
							class="nb-btn mt-3 flex min-h-11 w-full items-center justify-center gap-2 bg-[var(--surface-card)] px-4 text-xs font-extrabold text-[var(--ink-primary)] disabled:opacity-60"
						>
							<Icon name="unlock" size={15} />
							<span>{closingBusy ? 'Reopening...' : 'Reopen Service for Edits'}</span>
						</button>
					{/if}
				</div>
			{/if}

			<!-- Open / Switch Date -->
			<form
				class="mt-4 rounded-xl border-2 border-[var(--surface-border)] bg-[var(--surface-subtle)] p-4"
				onsubmit={handleCreate}
			>
				<h3 class="text-sm font-extrabold">Open Another Event or Date</h3>
				<div class="mt-2.5 flex flex-col gap-2.5">
					<label for="service-event-select" class="sr-only">Event type</label>
					<select
						id="service-event-select"
						value={effectiveEventTypeId}
						onchange={(e) => (newEventTypeId = e.currentTarget.value)}
						class="nb-input min-h-12 px-3 text-base font-semibold sm:text-sm"
					>
						{#each eventTypes as et (et.id)}
							<option value={et.id}>
								{et.name} ({et.closeBehavior === 'present_only' ? 'Present-only' : 'Tracks absences'})
							</option>
						{/each}
					</select>

					<label for="service-date-input" class="sr-only">Service date</label>
					<input
						id="service-date-input"
						type="date"
						value={effectiveDate}
						oninput={(e) => (newDate = e.currentTarget.value)}
						class="nb-input tnum min-h-12 px-3 text-base sm:text-sm"
					/>

					<button
						type="submit"
						disabled={creating || !online || !effectiveEventTypeId}
						class="nb-btn-primary min-h-12 px-4 text-sm font-extrabold disabled:opacity-50"
					>
						{!online
							? 'Connect online to open a new service'
							: creating
								? 'Opening...'
								: 'Open Service'}
					</button>
				</div>
			</form>

			<!-- Recent Services -->
			<div class="mt-5">
				<h3 class="mb-2 text-sm font-extrabold">Recent Services</h3>
				{#if services.length === 0}
					<p class="nb-card-flat bg-[var(--surface-subtle)] p-3 text-xs font-medium text-[var(--ink-muted)]">
						No services recorded yet. Open one above to begin checking in.
					</p>
				{:else}
					<div class="flex flex-col gap-2">
						{#each services as svc (svc.id)}
							<button
								type="button"
								onclick={() => {
									onSelect(svc.id);
									dismiss();
								}}
								class="nb-btn flex min-h-14 items-center justify-between gap-3 px-4 py-2.5 text-left {svc.id ===
								activeService?.id
									? 'bg-[var(--accent-soft)]'
									: 'bg-[var(--surface-card)]'}"
							>
								<div class="flex min-w-0 items-center gap-2.5">
									<span
										class="h-3 w-3 shrink-0 rounded-full border border-[var(--surface-border)]"
										style:background-color={getEventColorHex(svc.eventColor)}
									></span>
									<div class="min-w-0">
										<p class="truncate text-sm font-bold">{svc.eventTypeName}</p>
										<p class="tnum text-xs font-medium text-[var(--ink-muted)]">{svc.serviceDate}</p>
									</div>
								</div>
								<span
									class="shrink-0 rounded-lg border-2 border-[var(--surface-border)] px-2.5 py-0.5 text-[11px] font-extrabold uppercase {svc.status ===
									'open'
										? 'bg-[var(--accent-main)] text-[var(--on-accent)]'
										: 'bg-[var(--surface-subtle)] text-[var(--ink-muted)]'}"
								>
									{svc.status}
								</span>
							</button>
						{/each}
					</div>
				{/if}
			</div>
</SheetDialog>
