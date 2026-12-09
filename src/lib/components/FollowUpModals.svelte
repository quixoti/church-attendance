<script lang="ts">
	import Icon from './Icon.svelte';
	import SheetDialog from './SheetDialog.svelte';

	export interface ContactModalTarget {
		memberId: string;
		fullName: string;
		kind: 'absentee_streak' | 'first_timer_welcome';
		streakKey: string;
		anchorServiceId: string;
	}

	export interface SnoozeModalTarget {
		memberId: string;
		fullName: string;
		eventTypeId: string | null;
		eventTypeName: string;
	}

	let {
		contactModal,
		contactNotes = $bindable(''),
		snoozeModal,
		snoozeUntil = $bindable(''),
		snoozeScope = $bindable<'all' | 'event'>('all'),
		snoozeReason = $bindable(''),
		savingAction,
		modalError,
		onCloseContact,
		onSubmitContact,
		onCloseSnooze,
		onSubmitSnooze
	}: {
		contactModal: ContactModalTarget | null;
		contactNotes: string;
		snoozeModal: SnoozeModalTarget | null;
		snoozeUntil: string;
		snoozeScope: 'all' | 'event';
		snoozeReason: string;
		savingAction: boolean;
		modalError: string | null;
		onCloseContact: () => void;
		onSubmitContact: (event: SubmitEvent) => void;
		onCloseSnooze: () => void;
		onSubmitSnooze: (event: SubmitEvent) => void;
	} = $props();
</script>

<SheetDialog
	open={Boolean(contactModal)}
	labelledBy="contact-modal-title"
	autofocusForm={true}
	onClose={onCloseContact}
>
	{#if contactModal}
		<div class="flex items-start justify-between gap-2">
			<h2 id="contact-modal-title" class="text-xl font-extrabold">
				{contactModal.kind === 'first_timer_welcome' ? 'Mark Welcomed' : 'Mark Contacted'}
			</h2>
			<button
				type="button"
				aria-label="Close follow-up dialog"
				onclick={onCloseContact}
				class="nb-btn min-h-11 min-w-11 shrink-0 bg-[var(--surface-subtle)]"
			>
				<Icon name="x" size={16} />
			</button>
		</div>
		<p class="mt-1 text-sm font-semibold">{contactModal.fullName}</p>
		<p class="mt-1 text-xs text-[var(--ink-muted)]">
			{contactModal.kind === 'first_timer_welcome'
				? 'Removes them from the Welcome list.'
				: 'Clears this streak alert; it will re-appear automatically if they miss again.'}
		</p>

		<form class="mt-4 flex flex-col gap-3" onsubmit={onSubmitContact}>
			<label for="followup-contact-notes" class="sr-only">Optional private pastoral note</label>
			<textarea
				id="followup-contact-notes"
				rows="3"
				bind:value={contactNotes}
				placeholder="Optional private pastoral note (never synced to Google Sheets)"
				class="nb-input p-3 text-base sm:text-sm"
			></textarea>

			{#if modalError}
				<p
					role="alert"
					class="rounded-xl border-2 border-[var(--surface-border)] bg-[var(--danger-fill)] p-3 text-xs font-bold text-[var(--danger-ink)]"
				>
					{modalError}
				</p>
			{/if}

			<div class="grid grid-cols-2 gap-3">
				<button
					type="button"
					onclick={onCloseContact}
					class="nb-btn min-h-12 bg-[var(--surface-subtle)] font-bold"
				>
					Cancel
				</button>
				<button
					type="submit"
					disabled={savingAction}
					class="nb-btn-primary min-h-12 font-extrabold disabled:opacity-60"
				>
					{savingAction ? 'Saving...' : 'Save'}
				</button>
			</div>
		</form>
	{/if}
</SheetDialog>

<SheetDialog
	open={Boolean(snoozeModal)}
	labelledBy="snooze-modal-title"
	autofocusForm={true}
	onClose={onCloseSnooze}
>
	{#if snoozeModal}
		<div class="flex items-start justify-between gap-2">
			<h2 id="snooze-modal-title" class="text-xl font-extrabold">Snooze / Excuse Alerts</h2>
			<button
				type="button"
				aria-label="Close snooze dialog"
				onclick={onCloseSnooze}
				class="nb-btn min-h-11 min-w-11 shrink-0 bg-[var(--surface-subtle)]"
			>
				<Icon name="x" size={16} />
			</button>
		</div>
		<p class="mt-1 text-sm text-[var(--ink-muted)]">
			<strong>{snoozeModal.fullName}</strong> will be marked <strong>Excused</strong> on Close
			Service until this date.
		</p>

		<form class="mt-4 flex flex-col gap-3" onsubmit={onSubmitSnooze}>
			<label class="flex flex-col gap-1 text-xs font-bold">
				<span>Excuse / Pause Until</span>
				<input
					type="date"
					required
					bind:value={snoozeUntil}
					class="nb-input tnum min-h-12 px-3 text-base sm:text-sm"
				/>
			</label>

			{#if snoozeModal.eventTypeId}
				<div class="grid grid-cols-2 gap-2">
					<button
						type="button"
						aria-pressed={snoozeScope === 'all'}
						onclick={() => (snoozeScope = 'all')}
						class="nb-btn min-h-11 text-xs font-extrabold {snoozeScope === 'all'
							? 'bg-[var(--accent-main)] text-[var(--on-accent)]'
							: 'bg-[var(--surface-subtle)]'}"
					>
						All Events
					</button>
					<button
						type="button"
						aria-pressed={snoozeScope === 'event'}
						onclick={() => (snoozeScope = 'event')}
						class="nb-btn min-h-11 text-xs font-extrabold {snoozeScope === 'event'
							? 'bg-[var(--accent-main)] text-[var(--on-accent)]'
							: 'bg-[var(--surface-subtle)]'}"
					>
						{snoozeModal.eventTypeName} Only
					</button>
				</div>
			{/if}

			<label for="snooze-reason-input" class="sr-only">Reason (private)</label>
			<input
				id="snooze-reason-input"
				type="text"
				bind:value={snoozeReason}
				placeholder="Reason (e.g. Traveling, Sick — private)"
				class="nb-input min-h-12 px-3 text-base sm:text-sm"
			/>

			{#if modalError}
				<p
					role="alert"
					class="rounded-xl border-2 border-[var(--surface-border)] bg-[var(--danger-fill)] p-3 text-xs font-bold text-[var(--danger-ink)]"
				>
					{modalError}
				</p>
			{/if}

			<div class="mt-1 grid grid-cols-2 gap-3">
				<button
					type="button"
					onclick={onCloseSnooze}
					class="nb-btn min-h-12 bg-[var(--surface-subtle)] font-bold"
				>
					Cancel
				</button>
				<button
					type="submit"
					disabled={savingAction}
					class="nb-btn-primary min-h-12 font-extrabold disabled:opacity-60"
				>
					{savingAction ? 'Saving...' : 'Save Snooze'}
				</button>
			</div>
		</form>
	{/if}
</SheetDialog>
