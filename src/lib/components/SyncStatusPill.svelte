<script lang="ts">
	import { syncStore } from '$lib/client/sync-store.svelte';
	import Icon from './Icon.svelte';

	let queuedCount = $derived(syncStore.outbox.length);
	let status = $derived(syncStore.status);
	let peers = $derived(syncStore.peerCount);
	let detailsOpen = $state(false);
	let containerEl = $state<HTMLDivElement | null>(null);

	$effect(() => {
		if (!detailsOpen || typeof window === 'undefined') {return;}

		const onKeyDown = (event: KeyboardEvent) => {
			if (event.key === 'Escape') {
				event.stopPropagation();
				detailsOpen = false;
			}
		};

		const onPointerDown = (event: PointerEvent) => {
			if (containerEl && !containerEl.contains(event.target as Node)) {
				detailsOpen = false;
			}
		};

		window.addEventListener('keydown', onKeyDown);
		window.addEventListener('pointerdown', onPointerDown);
		return () => {
			window.removeEventListener('keydown', onKeyDown);
			window.removeEventListener('pointerdown', onPointerDown);
		};
	});
</script>

{#if status === 'auth_expired'}
	<a
		href="/login"
		class="nb-pill inline-flex min-h-11 items-center gap-1.5 bg-[var(--danger-fill)] px-2.5 text-xs font-extrabold text-[var(--danger-ink)] sm:px-3"
	>
		<Icon name="lock" size={14} />
		<span class="tnum">Sign in{queuedCount > 0 ? ` (${queuedCount})` : ''}</span>
	</a>
{:else if status === 'offline'}
	<span
		class="nb-pill inline-flex min-h-11 items-center gap-1.5 bg-[var(--gold-fill)] px-2.5 text-xs font-extrabold text-[var(--gold-ink)] sm:px-3"
	>
		<Icon name="wifi-off" size={14} />
		<span class="tnum">{queuedCount > 0 ? `Offline · ${queuedCount}` : 'Offline'}</span>
	</span>
{:else if status === 'sync_error'}
	<div bind:this={containerEl} class="relative">
		<button
			type="button"
			aria-expanded={detailsOpen}
			onclick={() => (detailsOpen = !detailsOpen)}
			class="nb-pill inline-flex min-h-11 cursor-pointer items-center gap-1.5 bg-[var(--danger-fill)] px-2.5 text-xs font-extrabold text-[var(--danger-ink)] sm:px-3"
		>
			<Icon name="refresh" size={14} />
			<span class="tnum">Error · {queuedCount}</span>
		</button>

		{#if detailsOpen}
			<div
				role="dialog"
				aria-label="Sync error details"
				class="nb-card fixed top-[4.25rem] right-4 left-4 z-50 mx-auto max-w-sm p-3.5 text-left sm:absolute sm:top-full sm:right-0 sm:left-auto sm:mt-2 sm:w-72"
				style="box-shadow: var(--shadow-lg);"
			>
				<div class="flex items-start justify-between gap-2">
					<p class="font-display text-sm font-extrabold text-[var(--danger-ink)]">
						Sync needs attention
					</p>
					<button
						type="button"
						aria-label="Close sync details"
						onclick={() => (detailsOpen = false)}
						class="nb-btn min-h-11 min-w-11 bg-[var(--surface-subtle)]"
					>
						<Icon name="x" size={14} />
					</button>
				</div>
				<p class="tnum mt-1 text-xs font-medium text-[var(--ink-primary)]">
					{queuedCount} queued change{queuedCount === 1 ? '' : 's'} not synced yet.
				</p>
				{#if syncStore.lastError}
					<p class="mt-1.5 rounded-lg border border-[var(--surface-border)] bg-[var(--danger-fill)] px-2.5 py-1.5 text-xs font-bold text-[var(--danger-ink)]">
						{syncStore.lastError}
					</p>
				{/if}
				<div class="mt-3 flex gap-2">
					<button
						type="button"
						onclick={() => {
							detailsOpen = false;
							void syncStore.flushOutbox();
						}}
						class="nb-btn-primary min-h-11 flex-1 gap-1.5 px-3 text-xs font-extrabold"
					>
						<Icon name="refresh" size={14} />
						<span>Retry Now</span>
					</button>
				</div>
			</div>
		{/if}
	</div>
{:else if status === 'syncing'}
	<span
		class="nb-pill inline-flex min-h-11 items-center gap-1.5 bg-[var(--accent-soft)] px-2.5 text-xs font-extrabold text-[var(--ink-primary)] sm:px-3"
	>
		<Icon name="refresh" size={14} class="animate-spin" />
		<span class="tnum">Syncing{queuedCount > 0 ? ` (${queuedCount})` : ''}</span>
	</span>
{:else if status === 'live'}
	<span
		class="nb-pill inline-flex min-h-11 items-center gap-1.5 bg-[var(--accent-soft)] px-2.5 text-xs font-extrabold text-[var(--ink-primary)] sm:px-3"
	>
		<span class="h-2.5 w-2.5 rounded-full border border-[var(--surface-border)] bg-[var(--accent-main)]"></span>
		<span class="tnum">Live{peers > 1 ? ` · ${peers}` : ''}</span>
	</span>
{:else}
	<span
		class="nb-pill inline-flex min-h-11 items-center gap-1.5 bg-[var(--surface-card)] px-2.5 text-xs font-bold text-[var(--ink-primary)] sm:px-3"
	>
		<Icon name="check" size={14} />
		<span>Synced</span>
	</span>
{/if}
