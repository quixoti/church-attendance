<script lang="ts">
	import { onMount } from 'svelte';
	import CheckInView from '$lib/components/CheckInView.svelte';
	import ChurchSetupSheet from '$lib/components/ChurchSetupSheet.svelte';
import type { SetupSection } from '$lib/components/ChurchSetupSheet.svelte';
	import FollowUpView from '$lib/components/FollowUpView.svelte';
	import Icon from '$lib/components/Icon.svelte';
import type { IconName } from '$lib/components/Icon.svelte';
	import MetaHead from '$lib/components/MetaHead.svelte';
	import PeopleView from '$lib/components/PeopleView.svelte';
	import PreferencesSheet from '$lib/components/PreferencesSheet.svelte';
	import ReportsView from '$lib/components/ReportsView.svelte';
	import SyncStatusPill from '$lib/components/SyncStatusPill.svelte';
	import { setUnauthorizedHandler } from '$lib/client/api';
	import { doorwayPrefs } from '$lib/client/preferences.svelte';
	import { syncStore } from '$lib/client/sync-store.svelte';
	import type { BootstrapSnapshot } from '$lib/shared/types';

	type AppTab = 'checkin' | 'followup' | 'reports' | 'people';

	let { data } = $props();

	let activeTab = $state<AppTab>('checkin');
	let prefsOpen = $state(false);
	let setupOpen = $state(false);
	let setupSection = $state<SetupSection>('events');
	let peopleRefreshKey = $state(0);
	let followUpCount = $state<number>(0);
	let headerHeight = $state(66);

	function openChurchSetup(section: SetupSection = 'events') {
		prefsOpen = false;
		setupSection = section;
		setupOpen = true;
	}

	async function refreshFollowUpCount() {
		if (data.user.role !== 'admin' || !navigator.onLine) {return;}
		try {
			const now = new Date();
			const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
			const res = await fetch(`/api/follow-ups?today=${encodeURIComponent(today)}`, {
				cache: 'no-store'
			});
			if (!res.ok) {return;}
			const body = (await res.json()) as {
				absenteeStreaks?: Array<unknown>;
				firstTimerWelcomes?: Array<unknown>;
			};
			followUpCount =
				(body.absenteeStreaks?.length ?? 0) + (body.firstTimerWelcomes?.length ?? 0);
		} catch {
			// Offline or transient error; keep last badge count.
		}
	}

	onMount(() => {
		doorwayPrefs.init();
		setUnauthorizedHandler(() => syncStore.markAuthExpired());
		void syncStore.init((data.initialBootstrap as BootstrapSnapshot | null) ?? null);
		void refreshFollowUpCount();
		if (navigator.onLine && 'serviceWorker' in navigator) {
			void navigator.serviceWorker.ready
				.then(() => fetch('/', { headers: { 'x-ca-shell-warm': '1' } }))
				.catch(() => {});
		}
		return () => {
			setUnauthorizedHandler(null);
			syncStore.destroy();
		};
	});

	const adminTabs: Array<{ id: AppTab; label: string; icon: IconName }> = [
		{ id: 'checkin', label: 'Check-In', icon: 'check-in' },
		{ id: 'followup', label: 'Follow-Up', icon: 'follow-up' },
		{ id: 'reports', label: 'Reports', icon: 'reports' },
		{ id: 'people', label: 'People', icon: 'people' }
	];
</script>

<MetaHead
	title="Shepherd Door — Church Check-In & Care"
	description="Fast single-tap family check-in built for church doorways. Works offline on any phone with live multi-usher sync, pastoral care, and Google Sheets reports."
	urlPath="/"
/>

<div
	class="min-h-dvh pr-[env(safe-area-inset-right)] pl-[env(safe-area-inset-left)]"
	style:--ca-header-h="{headerHeight}px"
>
	<header
		bind:offsetHeight={headerHeight}
		class="sticky top-0 z-30 w-full border-b-2 border-[var(--card-border)] bg-[var(--surface-bg)] pt-[max(0.625rem,env(safe-area-inset-top))] pb-2.5"
	>
		<div class="mx-auto flex max-w-xl items-center justify-between gap-2 px-4 md:max-w-3xl lg:max-w-5xl">
			<div class="flex min-w-0 items-center gap-2">
				<span class="font-display truncate text-base font-extrabold tracking-tight sm:text-lg">
					Shepherd Door
				</span>
			</div>

			<div class="flex shrink-0 items-center gap-1.5 sm:gap-2">
				<SyncStatusPill />
				<button
					type="button"
					aria-label={data.user.role === 'admin'
						? 'Preferences and Church Setup'
						: 'Doorway Preferences and Account'}
					onclick={() => (prefsOpen = true)}
					class="nb-btn min-h-11 gap-1.5 bg-[var(--surface-card)] px-2.5 text-xs font-extrabold sm:px-3"
				>
					<Icon name="sliders" size={16} />
					<span>Prefs</span>
				</button>
			</div>
		</div>
	</header>

	<main class="mx-auto max-w-xl px-4 pt-3 md:max-w-3xl lg:max-w-5xl">
		{#if activeTab === 'checkin'}
			<CheckInView
				userRole={data.user.role}
				stickyOffsetPx={headerHeight}
				onOpenSetup={data.user.role === 'admin' ? () => openChurchSetup('events') : undefined}
			/>
		{:else if activeTab === 'followup' && data.user.role === 'admin'}
			<FollowUpView onQueueChanged={refreshFollowUpCount} />
		{:else if activeTab === 'reports' && data.user.role === 'admin'}
			<ReportsView />
		{:else if activeTab === 'people' && data.user.role === 'admin'}
			<PeopleView refreshKey={peopleRefreshKey} onOpenSetup={() => openChurchSetup('events')} />
		{:else}
			<CheckInView
				userRole={data.user.role}
				stickyOffsetPx={headerHeight}
				onOpenSetup={data.user.role === 'admin' ? () => openChurchSetup('events') : undefined}
			/>
		{/if}
	</main>

	{#if data.user.role === 'admin'}
		<nav
			aria-label="Primary navigation"
			class="fixed inset-x-0 bottom-0 z-40 w-full border-t-2 border-[var(--card-border)] bg-[var(--surface-card)] pt-1.5 pr-[max(0.5rem,env(safe-area-inset-right))] pb-[max(0.5rem,env(safe-area-inset-bottom))] pl-[max(0.5rem,env(safe-area-inset-left))]"
		>
			<div class="mx-auto grid max-w-xl grid-cols-4 gap-1.5 md:max-w-2xl">
				{#each adminTabs as tab (tab.id)}
					{@const active = activeTab === tab.id}
					<button
						type="button"
						aria-current={active ? 'page' : undefined}
						onclick={() => {
							activeTab = tab.id;
							if (tab.id === 'followup') void refreshFollowUpCount();
						}}
						class="relative flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-xl border-2 px-1 text-[11px] font-extrabold transition {active
							? 'border-[var(--surface-border)] bg-[var(--accent-main)] text-[var(--on-accent)] shadow-[var(--shadow-sm)]'
							: 'border-transparent text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)]'}"
					>
						<Icon name={tab.icon} size={17} />
						<span>{tab.label}</span>
						{#if tab.id === 'followup' && followUpCount > 0}
							<span
								class="tnum absolute top-1 right-1.5 flex h-4 min-w-4 items-center justify-center rounded-full border border-[var(--surface-border)] bg-[var(--gold-fill)] px-1 text-[10px] font-extrabold text-[var(--gold-ink)]"
							>
								{followUpCount}
							</span>
						{/if}
					</button>
				{/each}
			</div>
		</nav>
	{/if}
</div>

<PreferencesSheet
	open={prefsOpen}
	user={data.user}
	onOpenSetup={data.user.role === 'admin' ? openChurchSetup : undefined}
	onClose={() => (prefsOpen = false)}
/>

{#if data.user.role === 'admin'}
	<ChurchSetupSheet
		open={setupOpen}
		section={setupSection}
		googleEnabled={data.googleEnabled}
		onDataChanged={() => (peopleRefreshKey += 1)}
		onClose={() => {
			setupOpen = false;
			peopleRefreshKey += 1;
		}}
	/>
{/if}
