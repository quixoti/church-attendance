<script lang="ts">
	import { goto } from '$app/navigation';
	import { doorwayPrefs } from '$lib/client/preferences.svelte';
import type { AccentPreference, DensityPreference, ScalePreference, ThemePreference, ViewModePreference } from '$lib/client/preferences.svelte';
	import { syncStore } from '$lib/client/sync-store.svelte';
	import type { ClientUser } from '$lib/shared/types';
	import type { SetupSection } from './ChurchSetupSheet.svelte';
	import Icon from './Icon.svelte';
	import SheetDialog from './SheetDialog.svelte';

	let {
		open = false,
		user,
		onOpenSetup,
		onClose
	}: {
		open: boolean;
		user: ClientUser;
		onOpenSetup?: (section: SetupSection) => void;
		onClose: () => void;
	} = $props();

	let loggingOut = $state(false);
	let confirmForceLogout = $state(false);
	let queuedCount = $derived(syncStore.outbox.length);

	const themes: Array<{ id: ThemePreference; label: string; desc: string }> = [
		{ id: 'stationery', label: 'Warm Paper', desc: 'Cream & ink' },
		{ id: 'poster', label: 'High-Voltage', desc: 'Stark B&W' },
		{ id: 'dark', label: 'AMOLED', desc: 'True black' },
		{ id: 'system', label: 'System', desc: 'Auto match' }
	];

	const accents: Array<{ id: AccentPreference; label: string }> = [
		{ id: 'emerald', label: 'Emerald' },
		{ id: 'cobalt', label: 'Cobalt' },
		{ id: 'lime', label: 'Lime' },
		{ id: 'vermilion', label: 'Vermilion' }
	];

	function dismiss() {
		confirmForceLogout = false;
		onClose();
	}

	async function handleSignOut(force = false) {
		if (queuedCount > 0 && !force) {
			confirmForceLogout = true;
			return;
		}
		loggingOut = true;
		try {
			await fetch('/api/auth/logout', { method: 'POST' });
			await syncStore.clearLocalData();
			await goto('/login');
		} finally {
			loggingOut = false;
		}
	}
</script>

<SheetDialog {open} labelledBy="prefs-title" onClose={dismiss}>
	<div
		class="sticky top-0 z-10 -mx-4 -mt-4 mb-3 flex items-center justify-between gap-3 border-b-2 border-[var(--card-border)] bg-[var(--surface-card)] px-4 pt-4 pb-2.5 sm:-mx-5 sm:-mt-5 sm:px-5 sm:pt-5"
	>
		<div>
			<h2 id="prefs-title" class="text-xl font-extrabold">Doorway Preferences</h2>
			<p class="text-xs font-medium text-[var(--ink-muted)]">Saved locally on this phone</p>
		</div>
		<button
			type="button"
			onclick={dismiss}
			class="nb-btn min-h-11 gap-1 bg-[var(--surface-subtle)] px-3 text-xs font-bold"
		>
			<Icon name="x" size={16} />
			<span>Done</span>
		</button>
	</div>

	<div class="flex flex-col gap-3">
		<!-- Group 1: Style & Bold Accents -->
		<div class="rounded-xl bg-[var(--surface-subtle)] p-3">
			<h3 class="text-xs font-extrabold tracking-wider uppercase">Surface Style</h3>
			<div class="mt-1.5 grid grid-cols-2 gap-1.5">
				{#each themes as t (t.id)}
					<button
						type="button"
						aria-pressed={doorwayPrefs.value.theme === t.id}
						onclick={() => doorwayPrefs.update({ theme: t.id })}
						class="nb-btn flex min-h-11 flex-col items-start justify-center px-3 py-1 text-left {doorwayPrefs
							.value.theme === t.id
							? 'bg-[var(--accent-main)] text-[var(--on-accent)]'
							: 'bg-[var(--surface-card)]'}"
					>
						<span class="text-xs font-extrabold">{t.label}</span>
						<span class="text-[11px] font-semibold">{t.desc}</span>
					</button>
				{/each}
			</div>

			<h3 class="mt-3 text-xs font-extrabold tracking-wider uppercase">Bold Accent</h3>
			<div class="mt-1.5 grid grid-cols-4 gap-1.5">
				{#each accents as a (a.id)}
					{@const isSelected = doorwayPrefs.value.accent === a.id}
					<button
						type="button"
						aria-pressed={isSelected}
						onclick={() => doorwayPrefs.update({ accent: a.id })}
						class="nb-btn flex min-h-11 flex-col items-center justify-center gap-0.5 px-1 py-1 text-[11px] font-extrabold {isSelected
							? 'bg-[var(--accent-main)] text-[var(--on-accent)]'
							: 'bg-[var(--surface-card)]'}"
					>
						<span
							class="h-3.5 w-3.5 rounded-full border-2 {isSelected
								? 'border-[var(--on-accent)]'
								: 'border-[var(--card-border)]'}"
							style:background-color={doorwayPrefs.getAccentSwatch(a.id)}
						></span>
						<span>{a.label}</span>
					</button>
				{/each}
			</div>
		</div>

		<!-- Group 2: Layout & Touch -->
		<div class="rounded-xl bg-[var(--surface-subtle)] p-3">
			<div class="grid grid-cols-2 gap-2.5">
				<div>
					<h3 class="mb-1.5 text-xs font-extrabold tracking-wider uppercase">Text Scale</h3>
					<div class="grid grid-cols-2 gap-1.5">
						{#each [
							{ id: 'normal', label: 'Normal' },
							{ id: 'large', label: 'Large' }
						] as Array<{ id: ScalePreference; label: string }> as s (s.id)}
							<button
								type="button"
								aria-pressed={doorwayPrefs.value.scale === s.id}
								onclick={() => doorwayPrefs.update({ scale: s.id })}
								class="nb-btn min-h-11 text-xs font-extrabold {doorwayPrefs.value.scale === s.id
									? 'bg-[var(--accent-main)] text-[var(--on-accent)]'
									: 'bg-[var(--surface-card)]'}"
							>
								{s.label}
							</button>
						{/each}
					</div>
				</div>

				<div>
					<h3 class="mb-1.5 text-xs font-extrabold tracking-wider uppercase">Card Density</h3>
					<div class="grid grid-cols-2 gap-1.5">
						{#each [
							{ id: 'comfortable', label: 'Comfy' },
							{ id: 'compact', label: 'Compact' }
						] as Array<{ id: DensityPreference; label: string }> as d (d.id)}
							<button
								type="button"
								aria-pressed={doorwayPrefs.value.density === d.id}
								onclick={() => doorwayPrefs.update({ density: d.id })}
								class="nb-btn min-h-11 text-xs font-extrabold {doorwayPrefs.value.density === d.id
									? 'bg-[var(--accent-main)] text-[var(--on-accent)]'
									: 'bg-[var(--surface-card)]'}"
							>
								{d.label}
							</button>
						{/each}
					</div>
				</div>
			</div>

			<h3 class="mt-3 mb-1.5 text-xs font-extrabold tracking-wider uppercase">
				Default Check-In View
			</h3>
			<div class="grid grid-cols-2 gap-1.5">
				{#each [
					{ id: 'families', label: 'Families View' },
					{ id: 'az', label: 'A–Z View' }
				] as Array<{ id: ViewModePreference; label: string }> as v (v.id)}
					<button
						type="button"
						aria-pressed={doorwayPrefs.value.defaultView === v.id}
						onclick={() => doorwayPrefs.update({ defaultView: v.id })}
						class="nb-btn min-h-11 text-xs font-extrabold {doorwayPrefs.value.defaultView === v.id
							? 'bg-[var(--accent-main)] text-[var(--on-accent)]'
							: 'bg-[var(--surface-card)]'}"
					>
						{v.label}
					</button>
				{/each}
			</div>

			<label
				class="mt-2.5 flex min-h-11 cursor-pointer items-center justify-between rounded-xl border border-[var(--card-border)] bg-[var(--surface-card)] px-3"
			>
				<span class="text-xs font-bold">Haptic tap feedback</span>
				<input
					type="checkbox"
					checked={doorwayPrefs.value.haptics}
					onchange={(e) => doorwayPrefs.update({ haptics: e.currentTarget.checked })}
					class="h-5 w-5 accent-[var(--accent-main)]"
				/>
			</label>
		</div>

		{#if user.role === 'admin' && onOpenSetup}
			<div class="rounded-xl bg-[var(--surface-subtle)] p-3">
				<h3 class="text-xs font-extrabold tracking-wider uppercase">Church Setup</h3>
				<div class="mt-1.5 grid grid-cols-3 gap-1.5">
					<button
						type="button"
						onclick={() => onOpenSetup('events')}
						class="nb-btn min-h-11 bg-[var(--surface-card)] px-2 text-xs font-extrabold"
					>
						Events
					</button>
					<button
						type="button"
						onclick={() => onOpenSetup('team')}
						class="nb-btn min-h-11 bg-[var(--surface-card)] px-2 text-xs font-extrabold"
					>
						Team
					</button>
					<button
						type="button"
						onclick={() => onOpenSetup('import')}
						class="nb-btn min-h-11 bg-[var(--surface-card)] px-2 text-xs font-extrabold"
					>
						Import
					</button>
				</div>
			</div>
		{/if}

		<!-- Group 3: Account + Unsynced Outbox Guard -->
		<div class="rounded-xl bg-[var(--surface-subtle)] p-3">
			<div class="flex items-center justify-between gap-3">
				<div class="min-w-0">
					<p class="truncate text-sm font-extrabold">{user.displayName}</p>
					<p class="truncate text-xs font-medium text-[var(--ink-muted)]">
						{user.email} · <span class="uppercase">{user.role}</span>
					</p>
				</div>
				<button
					type="button"
					disabled={loggingOut}
					onclick={() => handleSignOut(false)}
					class="nb-btn min-h-11 shrink-0 bg-[var(--danger-fill)] px-3.5 text-xs font-extrabold text-[var(--danger-ink)]"
				>
					{loggingOut ? 'Signing out...' : 'Sign Out'}
				</button>
			</div>

			{#if confirmForceLogout && queuedCount > 0}
				<div
					class="mt-3 rounded-xl border-2 border-[var(--surface-border)] bg-[var(--gold-fill)] p-3 text-xs text-[var(--gold-ink)]"
				>
					<p class="tnum font-extrabold">
						{queuedCount} offline check-in{queuedCount === 1 ? '' : 's'} not synced yet!
					</p>
					<p class="mt-1 font-medium">
						Signing out clears offline data on this phone. Sync online first, or confirm discard.
					</p>
					<div class="mt-2.5 grid grid-cols-2 gap-2">
						<button
							type="button"
							onclick={() => {
								confirmForceLogout = false;
								void syncStore.flushOutbox();
							}}
							class="nb-btn-primary min-h-11 text-xs font-extrabold"
						>
							Try Sync Now
						</button>
						<button
							type="button"
							onclick={() => handleSignOut(true)}
							class="nb-btn min-h-11 bg-[var(--danger-fill)] text-xs font-extrabold text-[var(--danger-ink)]"
						>
							Discard &amp; Sign Out
						</button>
					</div>
				</div>
			{/if}
		</div>
	</div>
</SheetDialog>
