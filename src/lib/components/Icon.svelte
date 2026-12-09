<script lang="ts">
	export type IconName =
		| 'check-in'
		| 'follow-up'
		| 'reports'
		| 'people'
		| 'sliders'
		| 'search'
		| 'x'
		| 'plus'
		| 'check'
		| 'phone'
		| 'sms'
		| 'message'
		| 'calendar'
		| 'download'
		| 'refresh'
		| 'undo'
		| 'lock'
		| 'unlock'
		| 'wifi-off'
		| 'chevron-right'
		| 'google'
		| 'external';

	let {
		name,
		size = 18,
		class: className = ''
	}: {
		name: IconName;
		size?: number;
		class?: string;
	} = $props();
</script>

{#if name === 'google'}
	<svg width={size} height={size} viewBox="0 0 24 24" class={className} aria-hidden="true">
		<path
			fill="currentColor"
			d="M21.8 12.2c0-.7-.1-1.4-.2-2H12v3.8h5.5c-.2 1.2-1 2.3-2.1 3v2.5h3.4c2-1.8 3-4.5 3-7.3Z"
		/>
		<path
			fill="currentColor"
			d="M12 22c2.7 0 5-.9 6.7-2.5l-3.4-2.5c-.9.6-2 .9-3.3.9-2.5 0-4.7-1.7-5.5-4H3v2.6C4.7 19.8 8.1 22 12 22Z"
		/>
		<path
			fill="currentColor"
			d="M6.5 13.9c-.2-.6-.3-1.2-.3-1.9s.1-1.3.3-1.9V7.5H3C2.4 8.9 2 10.4 2 12s.4 3.1 1 4.5l3.5-2.6Z"
		/>
		<path
			fill="currentColor"
			d="M12 6.1c1.5 0 2.8.5 3.8 1.5l2.9-2.9C17 3.1 14.7 2 12 2 8.1 2 4.7 4.2 3 7.5l3.5 2.6c.8-2.3 3-4 5.5-4Z"
		/>
	</svg>
{:else}
	<svg
		width={size}
		height={size}
		viewBox="0 0 24 24"
		fill="none"
		stroke="currentColor"
		stroke-width="2.25"
		stroke-linecap="round"
		stroke-linejoin="round"
		class={className}
		aria-hidden="true"
	>
		{#if name === 'check-in'}
			<rect x="4" y="3" width="16" height="18" rx="2" />
			<path d="m9 12 2 2 4-4" />
		{:else if name === 'follow-up'}
			<path d="M12 20.5s-7.5-4.7-7.5-10.2A4.3 4.3 0 0 1 12 7a4.3 4.3 0 0 1 7.5 3.3c0 5.5-7.5 10.2-7.5 10.2Z" />
		{:else if name === 'reports'}
			<path d="M4 20h16" />
			<path d="M7 20v-7" />
			<path d="M12 20V5" />
			<path d="M17 20v-10" />
		{:else if name === 'people'}
			<circle cx="9" cy="8" r="3.5" />
			<path d="M3 19.5c0-3 2.7-5 6-5s6 2 6 5" />
			<path d="M16 6.5a3 3 0 0 1 0 5.5" />
			<path d="M18 14.8c2 .7 3 2.2 3 4.7" />
		{:else if name === 'sliders'}
			<path d="M4 7h16" />
			<circle cx="9" cy="7" r="2.2" fill="var(--surface-card)" />
			<path d="M4 17h16" />
			<circle cx="15" cy="17" r="2.2" fill="var(--surface-card)" />
		{:else if name === 'search'}
			<circle cx="11" cy="11" r="7" />
			<path d="m20 20-3.5-3.5" />
		{:else if name === 'x'}
			<path d="M18 6 6 18" />
			<path d="m6 6 12 12" />
		{:else if name === 'plus'}
			<path d="M12 5v14" />
			<path d="M5 12h14" />
		{:else if name === 'check'}
			<path d="m5 12.5 4.5 4.5 9.5-9.5" />
		{:else if name === 'phone'}
			<path d="M6.5 4h3l1.5 4-2 1.5a11 11 0 0 0 5.5 5.5L16 13l4 1.5v3a2 2 0 0 1-2.2 2A15.5 15.5 0 0 1 4.5 6.2 2 2 0 0 1 6.5 4Z" />
		{:else if name === 'sms'}
			<path d="M4 6h16v10H8l-4 4V6Z" />
		{:else if name === 'message'}
			<path d="M12 3a9 9 0 0 0-7.7 13.7L3.5 21l4.4-.9A9 9 0 1 0 12 3Z" />
		{:else if name === 'calendar'}
			<rect x="3" y="5" width="18" height="16" rx="2" />
			<path d="M3 10h18" />
			<path d="M8 3v4" />
			<path d="M16 3v4" />
		{:else if name === 'download'}
			<path d="M12 4v11" />
			<path d="m7.5 11.5 4.5 4.5 4.5-4.5" />
			<path d="M4 20h16" />
		{:else if name === 'refresh'}
			<path d="M20 11a8 8 0 0 0-14-5L4 8" />
			<path d="M4 4v4h4" />
			<path d="M4 13a8 8 0 0 0 14 5l2-2" />
			<path d="M20 20v-4h-4" />
		{:else if name === 'undo'}
			<path d="M9 14 4 9l5-5" />
			<path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />
		{:else if name === 'lock'}
			<rect x="5" y="11" width="14" height="10" rx="2" />
			<path d="M8 11V7a4 4 0 0 1 8 0v4" />
		{:else if name === 'unlock'}
			<rect x="5" y="11" width="14" height="10" rx="2" />
			<path d="M8 11V7a4 4 0 0 1 7.6-1.7" />
		{:else if name === 'wifi-off'}
			<path d="M2 2 22 22" />
			<path d="M8.5 16.5a5 5 0 0 1 7 0" />
			<path d="M5 13a10 10 0 0 1 5.2-2.6" />
			<path d="M19 13a10 10 0 0 0-2.6-1.8" />
		{:else if name === 'chevron-right'}
			<path d="m9 6 6 6-6 6" />
		{:else if name === 'external'}
			<path d="M14 4h6v6" />
			<path d="M10 14 20 4" />
			<path d="M20 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h5" />
		{/if}
	</svg>
{/if}
