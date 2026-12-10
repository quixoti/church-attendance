<script lang="ts">
	import { page } from '$app/state';

	let {
		title,
		description,
		urlPath
	}: {
		title: string;
		description: string;
		urlPath: string;
	} = $props();

	let origin = $derived(page.url.origin);
	let canonicalUrl = $derived(`${origin}${urlPath}`);
	let ogImageUrl = $derived(`${origin}/og-card.png`);
</script>

<svelte:head>
	<title>{title}</title>
	<meta name="description" content={description} />
	<meta name="robots" content="noindex, nofollow" />
	<meta property="og:type" content="website" />
	<meta property="og:site_name" content="Shepherd Door" />
	<meta property="og:title" content={title} />
	<meta property="og:description" content={description} />
	<meta property="og:url" content={canonicalUrl} />
	<meta property="og:image" content={ogImageUrl} />
	<meta property="og:image:type" content="image/png" />
	<meta property="og:image:width" content="1200" />
	<meta property="og:image:height" content="630" />
	<meta
		property="og:image:alt"
		content="Shepherd Door mobile doorway check-in, offline mode, and pastoral care preview"
	/>
	<meta name="twitter:card" content="summary_large_image" />
	<meta name="twitter:title" content={title} />
	<meta name="twitter:description" content={description} />
	<meta name="twitter:image" content={ogImageUrl} />
</svelte:head>
