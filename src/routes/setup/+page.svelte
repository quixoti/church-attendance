<script lang="ts">
	import { onMount } from 'svelte';
	import { goto, invalidateAll } from '$app/navigation';
	import { doorwayPrefs } from '$lib/client/preferences.svelte';
	import MetaHead from '$lib/components/MetaHead.svelte';

	let { data } = $props();

	let metaCopy = $derived.by(() => {
		if (data.mode === 'invite') {
			return {
				title: "You're Invited to Shepherd Door",
				description:
					'Tap to activate your Shepherd Door team account in seconds — single-tap doorway check-in right from your phone, no app store needed.'
			};
		}
		if (data.mode === 'password_reset') {
			return {
				title: 'Reset Your Shepherd Door Password',
				description:
					'Open this one-time secure link to set a new password for your Shepherd Door doorway check-in account.'
			};
		}
		return {
			title: 'Shepherd Door — Setup',
			description: 'Mobile-first doorway check-in and pastoral care portal.'
		};
	});

	let bootstrapSecret = $state('');
	let customEmail = $state('');
	let email = $derived(data.preview?.email ?? customEmail);
	let displayName = $state('');
	let password = $state('');
	let confirmPassword = $state('');
	let submitting = $state(false);
	let errorMessage = $state('');

	onMount(() => {
		doorwayPrefs.init();
	});

	async function handleSubmit(event: SubmitEvent) {
		event.preventDefault();
		errorMessage = '';

		if (password.length < 8) {
			errorMessage = 'Password must be at least 8 characters.';
			return;
		}
		if (password !== confirmPassword) {
			errorMessage = 'Passwords do not match.';
			return;
		}

		submitting = true;
		try {
			const endpoint =
				data.mode === 'bootstrap' ? '/api/auth/bootstrap' : '/api/auth/accept-token';
			const payload =
				data.mode === 'bootstrap'
					? { bootstrapSecret, email, displayName, password }
					: { token: data.token, email, displayName, password };

			const res = await fetch(endpoint, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(payload)
			});
			const body = (await res.json()) as { error?: string };
			if (!res.ok) {
				errorMessage = body.error ?? 'Setup failed';
				return;
			}
			await invalidateAll();
			await goto('/');
		} catch {
			errorMessage = 'Network error. Please try again.';
		} finally {
			submitting = false;
		}
	}
</script>

<MetaHead title={metaCopy.title} description={metaCopy.description} urlPath="/setup" />

<main
	class="mx-auto flex min-h-dvh max-w-md flex-col justify-center pt-[max(2.5rem,env(safe-area-inset-top))] pr-[max(1.25rem,env(safe-area-inset-right))] pb-[max(2.5rem,env(safe-area-inset-bottom))] pl-[max(1.25rem,env(safe-area-inset-left))]"
>
	<div class="nb-card p-5 sm:p-7" style="box-shadow: var(--shadow-lg);">
		{#if data.mode === 'invalid'}
			<h1 class="text-2xl font-extrabold">Link Expired or Used</h1>
			<p class="mt-2 text-sm text-[var(--ink-muted)]">
				{data.tokenError ?? 'This link is no longer active.'} Ask your pastor or admin to generate a
				fresh invite or reset link from Preferences → Church Setup → Team.
			</p>
			<a
				href="/login"
				class="nb-btn-primary mt-5 flex min-h-12 items-center justify-center px-4 text-sm font-extrabold"
			>
				Back to Sign In
			</a>
		{:else if data.mode === 'closed'}
			<h1 class="text-2xl font-extrabold">Setup Already Completed</h1>
			<p class="mt-2 text-sm text-[var(--ink-muted)]">
				An administrator account already exists. Sign in with your account or open an invite link
				sent by your admin.
			</p>
			<a
				href="/login"
				class="nb-btn-primary mt-5 flex min-h-12 items-center justify-center px-4 text-sm font-extrabold"
			>
				Go to Sign In
			</a>
		{:else}
			<div class="flex items-start justify-between gap-2 border-b-2 border-[var(--surface-border)] pb-4">
				<div>
					<h1 class="text-2xl font-extrabold">
						{data.mode === 'bootstrap'
							? 'First-Run Admin Setup'
							: data.mode === 'password_reset'
								? 'Set a New Password'
								: 'Activate Your Account'}
					</h1>
					<p class="mt-1 text-sm text-[var(--ink-muted)]">
						{data.mode === 'bootstrap'
							? 'Create the primary church administrator account.'
							: data.mode === 'password_reset'
								? 'Choose a new 8+ character password to sign back in.'
								: `You were invited as ${data.preview?.role === 'admin' ? 'an Admin / Pastor' : 'a Doorway Usher'}.`}
					</p>
				</div>
				{#if data.mode === 'invite' && data.preview?.role}
					<span
						class="shrink-0 rounded-lg border-2 border-[var(--surface-border)] bg-[var(--accent-soft)] px-2.5 py-1 text-xs font-extrabold uppercase"
					>
						{data.preview.role}
					</span>
				{/if}
			</div>

			{#if errorMessage}
				<div
					role="alert"
					class="mt-4 rounded-xl border-2 border-[var(--surface-border)] bg-[var(--danger-fill)] px-4 py-3 text-sm font-semibold text-[var(--danger-ink)]"
				>
					{errorMessage}
				</div>
			{/if}

			<form class="mt-5 flex flex-col gap-4" onsubmit={handleSubmit}>
				{#if data.mode === 'bootstrap'}
					<label class="flex flex-col gap-1.5 text-sm font-bold">
						<span>Bootstrap Secret</span>
						<input
							type="password"
							required
							bind:value={bootstrapSecret}
							placeholder="From .dev.vars or Wrangler secret"
							class="nb-input min-h-12 px-3.5 text-base"
						/>
					</label>
				{/if}

				{#if data.mode !== 'password_reset'}
					<label class="flex flex-col gap-1.5 text-sm font-bold">
						<span>Full Name</span>
						<input
							type="text"
							required
							bind:value={displayName}
							placeholder="Pastor Daniel"
							class="nb-input min-h-12 px-3.5 text-base"
						/>
					</label>

					<label class="flex flex-col gap-1.5 text-sm font-bold">
						<span>Email</span>
						{#if data.preview?.email}
							<input
								type="email"
								required
								readonly
								value={data.preview.email}
								class="nb-input min-h-12 bg-[var(--surface-subtle)] px-3.5 text-base opacity-80"
							/>
						{:else}
							<input
								type="email"
								required
								bind:value={customEmail}
								placeholder="you@church.org"
								class="nb-input min-h-12 px-3.5 text-base"
							/>
						{/if}
					</label>
				{/if}

				<label class="flex flex-col gap-1.5 text-sm font-bold">
					<span>Password (8+ characters)</span>
					<input
						type="password"
						required
						minlength="8"
						autocomplete="new-password"
						bind:value={password}
						class="nb-input min-h-12 px-3.5 text-base"
					/>
				</label>

				<label class="flex flex-col gap-1.5 text-sm font-bold">
					<span>Confirm Password</span>
					<input
						type="password"
						required
						minlength="8"
						autocomplete="new-password"
						bind:value={confirmPassword}
						class="nb-input min-h-12 px-3.5 text-base"
					/>
				</label>

				<button
					type="submit"
					disabled={submitting}
					class="nb-btn-primary mt-1 min-h-12 px-4 text-base font-extrabold disabled:opacity-60"
				>
					{submitting ? 'Saving...' : 'Save & Continue'}
				</button>
			</form>
		{/if}
	</div>
</main>
