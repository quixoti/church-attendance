<script lang="ts">
	import Icon from './Icon.svelte';
	import SheetDialog from './SheetDialog.svelte';

	interface DraftVisitor {
		uid: number;
		fullName: string;
		role: 'first_timer' | 'regular_visitor';
		contactNumber: string;
		messengerHandle: string;
	}

	let nextUid = 1;

	let {
		open = false,
		initialName = '',
		onSubmit,
		onClose
	}: {
		open: boolean;
		initialName?: string;
		onSubmit: (input: {
			familyName?: string;
			members: Array<{
				fullName: string;
				role: 'first_timer' | 'regular_visitor';
				contactNumber?: string;
				messengerHandle?: string;
			}>;
		}) => Promise<void>;
		onClose: () => void;
	} = $props();

	function makeBlankVisitor(name = ''): DraftVisitor {
		const uid = nextUid;
		nextUid += 1;
		return {
			uid,
			fullName: name,
			role: 'first_timer',
			contactNumber: '',
			messengerHandle: ''
		};
	}

	let familyName = $state('');
	let people = $state<Array<DraftVisitor>>([makeBlankVisitor()]);
	let saving = $state(false);
	let errorMsg = $state('');
	let seededForOpen = $state(false);
	let confirmDiscard = $state(false);

	let hasDraft = $derived(
		familyName.trim().length > 0 ||
			people.length > 1 ||
			people.some(
				(p) =>
					(p.fullName.trim().length > 0 && p.fullName.trim() !== initialName.trim()) ||
					p.contactNumber.trim().length > 0 ||
					p.messengerHandle.trim().length > 0
			)
	);

	$effect(() => {
		if (open && !seededForOpen) {
			seededForOpen = true;
			confirmDiscard = false;
			if (initialName.trim() && !people[0]?.fullName) {
				people = [makeBlankVisitor(initialName.trim())];
			}
		} else if (!open && seededForOpen) {
			seededForOpen = false;
			confirmDiscard = false;
		}
	});

	function addAnotherPerson() {
		people = [...people, makeBlankVisitor()];
	}

	function removePerson(index: number) {
		if (people.length <= 1) {return;}
		people = people.filter((_, i) => i !== index);
	}

	function resetAndClose() {
		familyName = '';
		people = [makeBlankVisitor()];
		errorMsg = '';
		confirmDiscard = false;
		onClose();
	}

	function requestClose() {
		if (saving) {return;}
		if (hasDraft && !confirmDiscard) {
			confirmDiscard = true;
			return;
		}
		resetAndClose();
	}

	async function handleSubmit(event: SubmitEvent) {
		event.preventDefault();
		errorMsg = '';

		const validPeople = people
			.map((p) => ({
				fullName: p.fullName.trim(),
				role: p.role,
				contactNumber: p.contactNumber.trim() || undefined,
				messengerHandle: p.messengerHandle.trim() || undefined
			}))
			.filter((p) => p.fullName.length > 0);

		if (validPeople.length === 0) {
			errorMsg = 'Enter at least one visitor name.';
			return;
		}

		saving = true;
		try {
			await onSubmit({
				familyName: familyName.trim() || undefined,
				members: validPeople
			});
			resetAndClose();
		} catch (error) {
			errorMsg = error instanceof Error ? error.message : 'Could not save visitor';
		} finally {
			saving = false;
		}
	}
</script>

<SheetDialog {open} labelledBy="visitor-sheet-title" autofocusForm={true} onClose={requestClose}>
	<div class="flex items-start justify-between gap-3 border-b-2 border-[var(--surface-border)] pb-3">
		<div>
			<h2 id="visitor-sheet-title" class="text-xl font-extrabold">Quick-Add Visitor</h2>
			<p class="mt-0.5 text-xs font-medium text-[var(--ink-muted)]">
				Saves profile &amp; checks in right away (works offline).
			</p>
		</div>
		<button
			type="button"
			onclick={requestClose}
			class="nb-btn min-h-11 gap-1 bg-[var(--surface-subtle)] px-3 text-xs font-bold"
		>
			<Icon name="x" size={16} />
			<span>Cancel</span>
		</button>
	</div>

	{#if confirmDiscard}
		<div
			role="alert"
			class="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border-2 border-[var(--surface-border)] bg-[var(--gold-fill)] p-3 text-xs text-[var(--gold-ink)]"
		>
			<span class="font-bold">Discard unsaved visitor details?</span>
			<div class="flex gap-1.5">
				<button
					type="button"
					onclick={() => (confirmDiscard = false)}
					class="nb-btn min-h-11 bg-[var(--surface-card)] px-3 text-xs font-bold text-[var(--ink-primary)]"
				>
					Keep Editing
				</button>
				<button
					type="button"
					onclick={resetAndClose}
					class="nb-btn min-h-11 bg-[var(--danger-fill)] px-3 text-xs font-extrabold text-[var(--danger-ink)]"
				>
					Discard
				</button>
			</div>
		</div>
	{/if}

			{#if errorMsg}
				<p
					class="mt-3 rounded-xl border-2 border-[var(--surface-border)] bg-[var(--danger-fill)] px-3 py-2 text-xs font-bold text-[var(--danger-ink)]"
				>
					{errorMsg}
				</p>
			{/if}

			<form class="mt-4 flex flex-col gap-4" onsubmit={handleSubmit}>
				{#if people.length > 1 || familyName.length > 0}
					<label class="flex flex-col gap-1.5 text-sm font-bold">
						<span>Family / Household Name (optional)</span>
						<input
							type="text"
							bind:value={familyName}
							placeholder="e.g. Flores Family"
							class="nb-input min-h-12 px-3.5 text-base"
						/>
					</label>
				{/if}

				{#each people as person, idx (person.uid)}
					<div class="rounded-xl border-2 border-[var(--surface-border)] bg-[var(--surface-subtle)] p-3.5">
						<div class="mb-2.5 flex items-center justify-between">
							<span class="text-xs font-extrabold tracking-wider text-[var(--ink-muted)] uppercase">
								{people.length > 1 ? `Visitor #${idx + 1}` : 'Visitor Details'}
							</span>
							{#if people.length > 1}
								<button
									type="button"
									onclick={() => removePerson(idx)}
									class="nb-btn min-h-11 bg-[var(--danger-fill)] px-3 text-xs font-bold text-[var(--danger-ink)]"
								>
									Remove
								</button>
							{/if}
						</div>

						<div class="flex flex-col gap-3">
							<label for={`visitor-name-${person.uid}`} class="sr-only">Full name</label>
							<input
								id={`visitor-name-${person.uid}`}
								type="text"
								required
								bind:value={person.fullName}
								placeholder="Full name *"
								class="nb-input min-h-12 px-3.5 text-base font-semibold"
							/>

							<div class="grid grid-cols-2 gap-2">
								<button
									type="button"
									aria-pressed={person.role === 'first_timer'}
									onclick={() => (person.role = 'first_timer')}
									class="nb-btn min-h-11 text-xs font-extrabold {person.role === 'first_timer'
										? 'bg-[var(--accent-main)] text-[var(--on-accent)]'
										: 'bg-[var(--surface-card)]'}"
								>
									First-Timer
								</button>
								<button
									type="button"
									aria-pressed={person.role === 'regular_visitor'}
									onclick={() => (person.role = 'regular_visitor')}
									class="nb-btn min-h-11 text-xs font-extrabold {person.role === 'regular_visitor'
										? 'bg-[var(--accent-main)] text-[var(--on-accent)]'
										: 'bg-[var(--surface-card)]'}"
								>
									Regular Visitor
								</button>
							</div>
							<p class="text-[11px] font-medium text-[var(--ink-muted)]">
								{person.role === 'first_timer'
									? 'First-Timers appear in the pastor Welcome queue and are never marked absent.'
									: 'Regular Visitors stay on the roster for fast check-in.'}
							</p>

							<label for={`visitor-phone-${person.uid}`} class="sr-only">Phone number (optional)</label>
							<input
								id={`visitor-phone-${person.uid}`}
								type="tel"
								bind:value={person.contactNumber}
								placeholder="Phone number (optional)"
								class="nb-input min-h-12 px-3.5 text-base"
							/>

							<label for={`visitor-msg-${person.uid}`} class="sr-only">
								Facebook or Messenger username (optional)
							</label>
							<input
								id={`visitor-msg-${person.uid}`}
								type="text"
								bind:value={person.messengerHandle}
								placeholder="Facebook / Messenger username (optional)"
								class="nb-input min-h-12 px-3.5 text-base sm:text-sm"
							/>
						</div>
					</div>
				{/each}

				<button
					type="button"
					onclick={addAnotherPerson}
					class="nb-btn flex min-h-12 items-center justify-center gap-2 bg-[var(--surface-card)] px-4 text-sm font-bold"
				>
					<Icon name="plus" size={16} />
					<span>Add another family member</span>
				</button>

				<button
					type="submit"
					disabled={saving}
					class="nb-btn-primary min-h-12 px-4 text-base font-extrabold disabled:opacity-60"
				>
					{saving
						? 'Checking in...'
						: people.length > 1
							? `Check In ${people.length} Visitors`
							: 'Add & Check In'}
				</button>
			</form>
</SheetDialog>
