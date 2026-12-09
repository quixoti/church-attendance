<script lang="ts">
	import type { MemberRole } from '$lib/shared/types';
	import Icon from './Icon.svelte';
	import SheetDialog from './SheetDialog.svelte';

	let {
		open,
		editingMemberId,
		households,
		fullName = $bindable(''),
		householdId = $bindable(''),
		newFamilyName = $bindable(''),
		role = $bindable<MemberRole>('member'),
		contactNumber = $bindable(''),
		messengerHandle = $bindable(''),
		isActive = $bindable(true),
		saving,
		modalError,
		onSubmit,
		onClose
	}: {
		open: boolean;
		editingMemberId: string | null;
		households: Array<{ id: string; familyName: string }>;
		fullName: string;
		householdId: string;
		newFamilyName: string;
		role: MemberRole;
		contactNumber: string;
		messengerHandle: string;
		isActive: boolean;
		saving: boolean;
		modalError: string | null;
		onSubmit: (event: SubmitEvent) => void;
		onClose: () => void;
	} = $props();
</script>

<SheetDialog {open} labelledBy="member-editor-title" autofocusForm={true} {onClose}>
	<div class="flex items-center justify-between gap-2">
		<h2 id="member-editor-title" class="font-display text-lg font-extrabold">
			{editingMemberId ? 'Edit Person' : 'Add Person'}
		</h2>
		<button
			type="button"
			aria-label="Close member editor"
			onclick={onClose}
			class="nb-btn min-h-11 min-w-11 bg-[var(--surface-card)]"
		>
			<Icon name="x" size={16} />
		</button>
	</div>

	<form class="mt-4 flex flex-col gap-3" onsubmit={onSubmit}>
		<label class="flex flex-col gap-1 text-xs font-bold">
			<span>Full Name</span>
			<input
				type="text"
				required
				bind:value={fullName}
				class="nb-input min-h-12 px-3.5 text-base sm:text-sm"
			/>
		</label>

		<label class="flex flex-col gap-1 text-xs font-bold">
			<span>Role</span>
			<select bind:value={role} class="nb-input min-h-12 px-3 text-base sm:text-sm">
				<option value="member">Member</option>
				<option value="regular_visitor">Regular Visitor</option>
				<option value="first_timer">First-Timer</option>
			</select>
		</label>

		<label class="flex flex-col gap-1 text-xs font-bold">
			<span>Household</span>
			<select bind:value={householdId} class="nb-input min-h-12 px-3 text-base sm:text-sm">
				<option value="">Individual (No household)</option>
				<option value="__new__">+ Create New Household...</option>
				{#each households as h (h.id)}
					<option value={h.id}>{h.familyName}</option>
				{/each}
			</select>
		</label>

		{#if householdId === '__new__'}
			<label class="flex flex-col gap-1 text-xs font-bold">
				<span>New Household Name</span>
				<input
					type="text"
					required
					bind:value={newFamilyName}
					placeholder="e.g. Reyes Family"
					class="nb-input min-h-12 px-3.5 text-base sm:text-sm"
				/>
			</label>
		{/if}

		<label class="flex flex-col gap-1 text-xs font-bold">
			<span>Phone Number</span>
			<input
				type="tel"
				bind:value={contactNumber}
				class="nb-input min-h-12 px-3.5 text-base sm:text-sm"
			/>
		</label>

		<label class="flex flex-col gap-1 text-xs font-bold">
			<span>Facebook / Messenger Username or URL</span>
			<input
				type="text"
				bind:value={messengerHandle}
				placeholder="e.g. daniel.reyes"
				class="nb-input min-h-12 px-3.5 text-base sm:text-sm"
			/>
		</label>

		{#if editingMemberId}
			<label
				class="nb-card-flat flex min-h-11 cursor-pointer items-center justify-between bg-[var(--surface-subtle)] px-3.5 text-xs font-bold"
			>
				<span>Active on roster</span>
				<input type="checkbox" bind:checked={isActive} class="h-5 w-5 accent-[var(--accent-main)]" />
			</label>
		{/if}

		{#if modalError}
			<p
				role="alert"
				class="nb-card-flat bg-[var(--danger-fill)] p-3 text-xs font-bold text-[var(--danger-ink)]"
			>
				{modalError}
			</p>
		{/if}

		<div class="mt-2 grid grid-cols-2 gap-3">
			<button
				type="button"
				onclick={onClose}
				class="nb-btn min-h-12 bg-[var(--surface-card)] text-sm font-bold"
			>
				Cancel
			</button>
			<button
				type="submit"
				disabled={saving}
				class="nb-btn-primary min-h-12 text-sm font-extrabold disabled:opacity-60"
			>
				{saving ? 'Saving...' : 'Save'}
			</button>
		</div>
	</form>
</SheetDialog>
