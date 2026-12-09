<script lang="ts">
	import EventTypesPanel from './EventTypesPanel.svelte';
	import Icon from './Icon.svelte';
	import ImportPanel from './ImportPanel.svelte';
	import SheetDialog from './SheetDialog.svelte';
	import TeamPanel from './TeamPanel.svelte';

	export type SetupSection = 'events' | 'team' | 'import';

	let {
		open = false,
		section = 'events',
		googleEnabled = true,
		onDataChanged,
		onClose
	}: {
		open: boolean;
		section?: SetupSection;
		googleEnabled?: boolean;
		onDataChanged?: () => void;
		onClose: () => void;
	} = $props();

	let activeSection = $state<SetupSection>('events');
	let wasOpen = $state(false);

	$effect(() => {
		if (open && !wasOpen) {
			wasOpen = true;
			activeSection = section;
		} else if (!open && wasOpen) {
			wasOpen = false;
		}
	});
</script>

<SheetDialog {open} labelledBy="church-setup-title" maxWidth="max-w-lg" {onClose}>
	<div class="flex items-start justify-between gap-3 border-b-2 border-[var(--surface-border)] pb-3">
		<div>
			<h2 id="church-setup-title" class="text-xl font-extrabold">Church Setup</h2>
			<p class="text-xs font-medium text-[var(--ink-muted)]">
				Weekly events, volunteer access &amp; CSV bulk import
			</p>
		</div>
		<button
			type="button"
			onclick={onClose}
			class="nb-btn min-h-11 shrink-0 gap-1 bg-[var(--surface-subtle)] px-3 text-xs font-bold"
		>
			<Icon name="x" size={16} />
			<span>Done</span>
		</button>
	</div>

	<div class="mt-4 grid grid-cols-3 gap-1.5 rounded-xl border-2 border-[var(--surface-border)] bg-[var(--surface-subtle)] p-1">
		{#each [
			{ id: 'events', label: 'Events' },
			{ id: 'team', label: 'Team' },
			{ id: 'import', label: 'CSV Import' }
		] as Array<{ id: SetupSection; label: string }> as item (item.id)}
			<button
				type="button"
				aria-pressed={activeSection === item.id}
				onclick={() => (activeSection = item.id)}
				class="min-h-11 rounded-lg border-2 text-xs font-extrabold transition {activeSection === item.id
					? 'border-[var(--surface-border)] bg-[var(--accent-main)] text-[var(--on-accent)] shadow-[var(--shadow-sm)]'
					: 'border-transparent text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'}"
			>
				{item.label}
			</button>
		{/each}
	</div>

	<div class="mt-4">
		<div class={activeSection === 'events' ? 'block' : 'hidden'}>
			<EventTypesPanel />
		</div>
		<div class={activeSection === 'team' ? 'block' : 'hidden'}>
			<TeamPanel {googleEnabled} />
		</div>
		<div class={activeSection === 'import' ? 'block' : 'hidden'}>
			<ImportPanel onImported={onDataChanged} />
		</div>
	</div>
</SheetDialog>
