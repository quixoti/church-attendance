<script lang="ts">
	import Icon from './Icon.svelte';

	let {
		message,
		bottomClass = 'bottom-[calc(5.25rem+env(safe-area-inset-bottom))]',
		onDismiss
	}: {
		message: string;
		bottomClass?: string;
		onDismiss: () => void;
	} = $props();
</script>

<div
	role="status"
	class="fixed right-4 {bottomClass} left-4 z-40 mx-auto flex max-w-md items-center justify-between gap-2 rounded-xl border-2 border-[var(--surface-border)] bg-[var(--accent-soft)] px-4 py-2.5 text-xs font-extrabold text-[var(--ink-primary)] shadow-[var(--shadow-md)]"
>
	<span>{message}</span>
	<button
		type="button"
		aria-label="Dismiss notification"
		onclick={onDismiss}
		class="nb-btn min-h-11 min-w-11 shrink-0 bg-[var(--surface-card)]"
	>
		<Icon name="x" size={14} />
	</button>
</div>
