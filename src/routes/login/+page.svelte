<script lang="ts">
	import { onMount } from 'svelte';
	import { goto, invalidateAll } from '$app/navigation';
	import Icon from '$lib/components/Icon.svelte';
	import MetaHead from '$lib/components/MetaHead.svelte';
	import { doorwayPrefs } from '$lib/client/preferences.svelte';

	let { data } = $props();

	let email = $state('');
	let password = $state('');
	let submitting = $state(false);
	let submitError = $state('');
	let errorMessage = $derived(submitError || data.error || '');

	onMount(() => {
		doorwayPrefs.init();
	});

	async function handleLogin(event: SubmitEvent) {
		event.preventDefault();
		submitError = '';
		submitting = true;
		try {
			const res = await fetch('/api/auth/login', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ email, password })
			});
			const payload = (await res.json()) as { error?: string };
			if (!res.ok) {
				submitError = payload.error ?? 'Sign in failed';
				return;
			}
			await invalidateAll();
			await goto('/');
		} catch {
			submitError = 'Network error. Check your connection and try again.';
		} finally {
			submitting = false;
		}
	}
</script>

<MetaHead
	title="Shepherd Door — Church Check-In & Care"
	description="Fast single-tap family check-in built for church doorways. Works offline on any phone with live multi-usher sync, pastoral care, and Google Sheets reports."
	urlPath="/login"
/>

<main
	class="mx-auto flex min-h-dvh max-w-md flex-col justify-center pt-[max(2.5rem,env(safe-area-inset-top))] pr-[max(1.25rem,env(safe-area-inset-right))] pb-[max(2.5rem,env(safe-area-inset-bottom))] pl-[max(1.25rem,env(safe-area-inset-left))]"
>
	<div class="nb-card p-5 sm:p-7" style="box-shadow: var(--shadow-lg);">
		<div class="flex items-start justify-between gap-3 border-b-2 border-[var(--surface-border)] pb-4">
			<div>
				<h1 class="text-3xl leading-tight font-extrabold">Shepherd Door</h1>
				<p class="mt-1.5 text-sm text-[var(--ink-muted)]">
					Doorway check-in &amp; pastoral care. Stays signed in for 90 days.
				</p>
			</div>
			<span
				class="shrink-0 rounded-lg border-2 border-[var(--surface-border)] bg-[var(--gold-fill)] px-2.5 py-1 text-xs font-extrabold text-[var(--gold-ink)]"
			>
				TEAM
			</span>
		</div>

		{#if errorMessage}
			<div
				role="alert"
				class="mt-4 rounded-xl border-2 border-[var(--surface-border)] bg-[var(--danger-fill)] px-4 py-3 text-sm font-semibold text-[var(--danger-ink)]"
			>
				{errorMessage}
			</div>
		{/if}

		{#if data.googleEnabled}
			<a
				href="/api/auth/google"
				class="nb-btn mt-5 flex min-h-12 w-full items-center justify-center gap-2.5 bg-[var(--surface-card)] px-4 text-sm font-bold"
			>
				<Icon name="google" size={18} />
				<span>Continue with Google</span>
			</a>
			<div class="my-5 flex items-center gap-3 text-xs font-bold text-[var(--ink-muted)] uppercase">
				<span class="h-0.5 flex-1 bg-[var(--surface-border)]"></span>
				<span>or password</span>
				<span class="h-0.5 flex-1 bg-[var(--surface-border)]"></span>
			</div>
		{/if}

		<form class="mt-5 flex flex-col gap-4" onsubmit={handleLogin}>
			<label class="flex flex-col gap-1.5 text-sm font-bold">
				<span>Email</span>
				<input
					type="email"
					required
					autocomplete="email"
					bind:value={email}
					placeholder="you@church.org"
					class="nb-input min-h-12 px-3.5 text-base font-medium"
				/>
			</label>

			<label class="flex flex-col gap-1.5 text-sm font-bold">
				<span>Password</span>
				<input
					type="password"
					required
					autocomplete="current-password"
					bind:value={password}
					placeholder="Enter password"
					class="nb-input min-h-12 px-3.5 text-base font-medium"
				/>
			</label>

			<button
				type="submit"
				disabled={submitting}
				class="nb-btn-primary mt-1 min-h-12 px-4 text-base font-extrabold disabled:opacity-60"
			>
				{submitting ? 'Signing in...' : 'Sign In to Roster'}
			</button>
		</form>

		<div class="mt-5 rounded-xl border-2 border-[var(--surface-border)] bg-[var(--surface-subtle)] p-3.5 text-xs text-[var(--ink-muted)]">
			New volunteer or locked out? Ask a pastor or admin for a 1-tap invite or password reset link.
		</div>
	</div>
</main>
