<script lang="ts">
	import { onMount } from "svelte";
	import { syncStore } from "$lib/client/sync-store.svelte";
	import { getEventColorHex } from "$lib/shared/event-colors";
	import Icon from "./Icon.svelte";
	import MemberProfileSheet from "./MemberProfileSheet.svelte";

	interface ServiceReportRow {
		serviceId: string;
		serviceDate: string;
		title: string | null;
		status: "open" | "closed";
		eventTypeId: string;
		eventTypeName: string;
		eventColor: string;
		totalPresent: number;
		membersPresent: number;
		regularVisitorsPresent: number;
		firstTimersPresent: number;
		totalAbsent: number;
		totalExcused: number;
		attendanceRateText: string;
	}

	interface ReportsPayload {
		selected: ServiceReportRow | null;
		trend: Array<ServiceReportRow>;
		sheetsSync: {
			lastSyncedAt: string | null;
			status: "idle" | "syncing" | "ok" | "error";
			lastError: string | null;
		};
		spreadsheetUrl: string | null;
	}

	let eventTypeFilter = $state<string>("all");
	let selectedServiceId = $state<string | null>(null);
	let loading = $state(true);
	let offlineNotice = $state(false);
	let syncingSheets = $state(false);
	let sheetsNotice = $state<{
		kind: "ok" | "warn" | "error";
		text: string;
	} | null>(null);
	let errorMsg = $state<string | null>(null);
	let report = $state<ReportsPayload>({
		selected: null,
		trend: [],
		sheetsSync: { lastSyncedAt: null, status: "idle", lastError: null },
		spreadsheetUrl: null,
	});

	let memberSearch = $state("");
	let profileMemberId = $state<string | null>(null);

	let eventTypes = $derived(syncStore.snapshot?.eventTypes ?? []);
	let members = $derived(syncStore.projected.members);

	let matchingMembersInfo = $derived.by(() => {
		const q = memberSearch.trim().toLowerCase();
		if (!q) {
			return { items: [], total: 0 };
		}
		const filtered = members.filter((m) =>
			m.fullName.toLowerCase().includes(q),
		);
		return {
			items: filtered.slice(0, 8),
			total: filtered.length,
		};
	});
	let matchingMembers = $derived(matchingMembersInfo.items);

	let maxTrendPresent = $derived(
		Math.max(1, ...report.trend.map((item) => item.totalPresent || 0)),
	);

	let attendanceRateText = $derived(
		report.selected?.attendanceRateText ?? "—",
	);

	let csvDownloadHref = $derived(
		eventTypeFilter === "all"
			? "/api/reports/export.csv"
			: `/api/reports/export.csv?eventTypeId=${encodeURIComponent(eventTypeFilter)}`,
	);

	async function loadReports(
		overrideServiceId: string | null = selectedServiceId,
	) {
		loading = true;
		errorMsg = null;
		offlineNotice = false;
		if (!syncStore.online) {
			offlineNotice = true;
			loading = false;
			return;
		}
		try {
			const params = new URLSearchParams();
			if (eventTypeFilter !== "all") {
				params.set("eventTypeId", eventTypeFilter);
			}
			if (overrideServiceId) {
				params.set("serviceId", overrideServiceId);
			}

			const res = await fetch(`/api/reports?${params.toString()}`, {
				cache: "no-store",
			});
			if (!res.ok) {
				throw new Error("Failed to load attendance reports");
			}
			report = (await res.json()) as ReportsPayload;
		} catch (error) {
			if (
				!syncStore.online ||
				(typeof navigator !== "undefined" && !navigator.onLine)
			) {
				offlineNotice = true;
			} else {
				errorMsg =
					error instanceof Error
						? error.message
						: "Unable to load reports";
			}
		} finally {
			loading = false;
		}
	}

	onMount(() => {
		void loadReports();
	});

	function selectEventFilter(id: string) {
		eventTypeFilter = id;
		selectedServiceId = null;
		void loadReports(null);
	}

	function selectWeekBar(serviceId: string) {
		selectedServiceId = serviceId;
		void loadReports(serviceId);
	}

	async function syncSheetsNow() {
		if (!syncStore.online) {
			sheetsNotice = {
				kind: "warn",
				text: "Offline: connect online to sync with Google Sheets.",
			};
			return;
		}
		if (!report.spreadsheetUrl) {
			sheetsNotice = {
				kind: "warn",
				text: "Google Sheets mirror is not linked yet.",
			};
			return;
		}
		syncingSheets = true;
		sheetsNotice = null;
		try {
			const res = await fetch("/api/sheets/sync", { method: "POST" });
			const body = (await res.json()) as {
				status: "idle" | "ok" | "error";
				message?: string;
			};
			sheetsNotice = {
				kind:
					body.status === "ok"
						? "ok"
						: body.status === "error"
							? "error"
							: "warn",
				text:
					body.status === "ok"
						? "Synced all 3 tabs to Google Sheets."
						: (body.message ?? "Sync finished."),
			};
			await loadReports();
		} catch {
			sheetsNotice = {
				kind: "error",
				text: "Network error during Google Sheets sync.",
			};
		} finally {
			syncingSheets = false;
		}
	}
</script>

<div class="flex flex-col gap-4 pb-[calc(6.5rem+env(safe-area-inset-bottom))]">
	<div class="flex flex-col gap-3">
		<div class="flex items-start justify-between gap-3">
			<div class="min-w-0 flex-1">
				<h1 class="text-2xl font-extrabold">Reports &amp; Export</h1>
				<p class="text-xs font-medium text-[var(--ink-muted)]">
					Headcounts, multi-week trends &amp; CSV matrix
				</p>
			</div>
			{#if syncStore.online}
				<a
					href={csvDownloadHref}
					class="nb-btn-primary inline-flex min-h-11 shrink-0 items-center gap-1.5 px-3.5 text-xs font-extrabold"
				>
					<Icon name="download" size={14} />
					<span>Export CSV</span>
				</a>
			{:else}
				<button
					type="button"
					disabled
					class="nb-btn min-h-11 shrink-0 gap-1.5 bg-[var(--surface-subtle)] px-3.5 text-xs font-bold text-[var(--ink-muted)] opacity-60"
				>
					<Icon name="download" size={14} />
					<span>CSV Offline</span>
				</button>
			{/if}
		</div>

		<!-- Event Type Filter Chips -->
		<div
			class="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0"
		>
			<button
				type="button"
				aria-pressed={eventTypeFilter === "all"}
				onclick={() => selectEventFilter("all")}
				class="nb-pill min-h-11 shrink-0 px-3.5 text-xs font-extrabold {eventTypeFilter ===
				'all'
					? 'bg-[var(--accent-main)] text-[var(--on-accent)]'
					: 'bg-[var(--surface-card)]'}"
			>
				All Events
			</button>
			{#each eventTypes as et (et.id)}
				<button
					type="button"
					aria-pressed={eventTypeFilter === et.id}
					onclick={() => selectEventFilter(et.id)}
					class="nb-pill min-h-11 shrink-0 px-3.5 text-xs font-extrabold {eventTypeFilter ===
					et.id
						? 'bg-[var(--accent-main)] text-[var(--on-accent)]'
						: 'bg-[var(--surface-card)]'}"
				>
					{et.name}
				</button>
			{/each}
		</div>
	</div>

	{#if offlineNotice}
		<div
			class="nb-card-flat flex items-center justify-between gap-3 bg-[var(--gold-fill)] p-4 text-xs text-[var(--gold-ink)]"
		>
			<span class="font-bold">
				Offline — reconnect to Wi-Fi/data to view attendance trends or
				export CSV.
			</span>
			<button
				type="button"
				onclick={() => void loadReports()}
				class="nb-btn min-h-11 shrink-0 bg-[var(--surface-card)] px-3 text-xs font-extrabold text-[var(--ink-primary)]"
			>
				Retry
			</button>
		</div>
	{:else if errorMsg}
		<div
			role="alert"
			class="rounded-xl border-2 border-[var(--surface-border)] bg-[var(--danger-fill)] px-4 py-2.5 text-xs font-bold text-[var(--danger-ink)]"
		>
			{errorMsg}
		</div>
	{/if}

	{#if loading}
		<div
			class="nb-card p-8 text-center text-sm font-semibold text-[var(--ink-muted)]"
		>
			Loading report metrics...
		</div>
	{:else if report.selected}
		{@const sel = report.selected}
		{@const guestsTotal =
			(sel.regularVisitorsPresent ?? 0) + (sel.firstTimersPresent ?? 0)}
		<div class="grid grid-cols-1 gap-5 lg:grid-cols-2 lg:items-start">
			<!-- Selected Service Summary (2-up Hero + 3-col Breakdown) -->
			<section class="nb-card p-4">
				<div class="border-b border-[var(--card-border)] pb-3">
					<p
						class="tnum flex items-center gap-2 text-xs font-bold text-[var(--ink-muted)]"
					>
						<span
							class="h-2.5 w-2.5 shrink-0 rounded-full border border-[var(--card-border)]"
							style:background-color={getEventColorHex(
								sel.eventColor,
							)}
						></span>
						<span>
							{sel.eventTypeName} · {sel.serviceDate} · {sel.status.toUpperCase()}
						</span>
					</p>
					<div class="mt-2.5 grid grid-cols-2 gap-3">
						<div class="rounded-xl bg-[var(--accent-soft)] p-3">
							<p
								class="tnum font-display text-3xl leading-none font-extrabold"
							>
								{sel.totalPresent ?? 0}
							</p>
							<p
								class="mt-1 text-xs font-bold text-[var(--ink-muted)]"
							>
								Total Present
							</p>
						</div>
						<div class="rounded-xl bg-[var(--surface-subtle)] p-3">
							<p
								class="tnum font-display font-extrabold {attendanceRateText.includes(
									'%',
								) || attendanceRateText === '—'
									? 'text-3xl leading-none'
									: 'text-xl leading-tight'}"
							>
								{attendanceRateText}
							</p>
							<p
								class="mt-1 text-xs font-bold text-[var(--ink-muted)]"
							>
								Member Rate
							</p>
						</div>
					</div>
				</div>

				<div class="mt-3 grid grid-cols-3 gap-1.5 sm:gap-2">
					<div
						class="min-w-0 rounded-xl bg-[var(--surface-subtle)] p-2 sm:p-2.5"
					>
						<p class="tnum text-lg font-extrabold">
							{sel.membersPresent ?? 0}
						</p>
						<p
							class="text-[11px] font-bold text-[var(--ink-muted)]"
						>
							Members
						</p>
					</div>
					<div
						class="min-w-0 rounded-xl bg-[var(--info-fill)] p-2 text-[var(--info-ink)] sm:p-2.5"
					>
						<p class="tnum text-lg font-extrabold">{guestsTotal}</p>
						<p class="tnum text-[11px] leading-tight font-bold">
							Guests ({sel.firstTimersPresent ?? 0} new)
						</p>
					</div>
					<div
						class="min-w-0 rounded-xl bg-[var(--gold-fill)] p-2 text-[var(--gold-ink)] sm:p-2.5"
					>
						<p class="tnum text-lg font-extrabold">
							{sel.totalAbsent ?? 0}
						</p>
						<p class="tnum text-[11px] leading-tight font-bold">
							Absent ({sel.totalExcused ?? 0} exc.)
						</p>
					</div>
				</div>
			</section>

			<!-- Multi-Week Trend Chart (Last 8 Services) -->
			<section class="nb-card p-4">
				<div class="mb-3 flex items-center justify-between gap-2">
					<h2 class="text-base font-extrabold">
						Trend (Last {report.trend.length})
					</h2>
					<span class="text-xs font-medium text-[var(--ink-muted)]">
						Tap a bar to inspect
					</span>
				</div>

				<div class="overflow-x-auto pb-1">
					<div
						class="grid h-48 min-w-full grid-flow-col auto-cols-[minmax(2.85rem,1fr)] items-end gap-1.5 pt-4"
					>
						{#each report.trend as bar (bar.serviceId)}
							{@const presentVal = bar.totalPresent ?? 0}
							{@const pct =
								presentVal > 0
									? Math.max(
											10,
											Math.round(
												(presentVal / maxTrendPresent) *
													100,
											),
										)
									: 4}
							{@const isSelected =
								bar.serviceId === sel.serviceId}
							{@const barColor = getEventColorHex(bar.eventColor)}
							<button
								type="button"
								aria-pressed={isSelected}
								aria-label={`${bar.eventTypeName} on ${bar.serviceDate}: ${presentVal} present`}
								title={`${bar.eventTypeName} — ${bar.serviceDate}: ${presentVal} present`}
								onclick={() => selectWeekBar(bar.serviceId)}
								class="flex h-full min-w-[2.85rem] flex-col items-center justify-end gap-1.5 text-center"
							>
								<span class="tnum text-xs font-extrabold">
									{presentVal}
								</span>
								<div class="flex w-full flex-1 items-end">
									<div
										class="w-full rounded-t-md transition-all {isSelected
											? 'border-2 border-[var(--ink-primary)] shadow-[var(--shadow-sm)] ring-2 ring-[var(--accent-main)]/50'
											: 'border border-[var(--card-border)] opacity-85 hover:opacity-100'}"
										style:height="{pct}%"
										style:background-color={barColor}
									></div>
								</div>
								<span
									class="flex w-full items-center justify-center gap-1"
								>
									{#if eventTypeFilter === "all"}
										<span
											class="h-2 w-2 shrink-0 rounded-full border border-[var(--card-border)]"
											style:background-color={barColor}
										></span>
									{/if}
									<span
										class="tnum whitespace-nowrap text-[11px] font-bold {isSelected
											? 'rounded bg-[var(--accent-main)] px-1 text-[var(--on-accent)]'
											: 'text-[var(--ink-muted)]'}"
									>
										{bar.serviceDate.slice(5)}
									</span>
								</span>
							</button>
						{/each}
					</div>
				</div>
				{#if eventTypeFilter === "all" && eventTypes.length > 1}
					<div
						class="mt-2.5 flex flex-wrap gap-3 border-t border-[var(--surface-border)]/25 pt-2.5 text-[11px] font-bold text-[var(--ink-muted)]"
					>
						{#each eventTypes as et (et.id)}
							<span class="inline-flex items-center gap-1.5">
								<span
									class="h-2.5 w-2.5 rounded-full border border-[var(--surface-border)]"
									style:background-color={getEventColorHex(
										et.color,
									)}
								></span>
								<span>{et.name}</span>
							</span>
						{/each}
					</div>
				{/if}
			</section>
		</div>
	{:else}
		<div
			class="nb-card p-6 text-center text-sm font-medium text-[var(--ink-muted)]"
		>
			No services recorded yet for this filter.
		</div>
	{/if}

	<!-- Google Sheets Mirror Status Card -->
	<section class="nb-card p-4">
		<div class="flex flex-wrap items-center justify-between gap-3">
			<div class="min-w-0">
				<h2 class="text-base font-extrabold">Google Sheets Mirror</h2>
				<p
					class="tnum mt-0.5 text-xs font-medium text-[var(--ink-muted)]"
				>
					{#if !report.spreadsheetUrl}
						Not linked yet (optional). Add Google Sheets credentials
						in Cloudflare Workers to enable backup.
					{:else if report.sheetsSync.status === "syncing"}
						Syncing attendance tabs now...
					{:else if report.sheetsSync.status === "error"}
						Sync needs attention — tap Sync Now to retry.
					{:else if report.sheetsSync.lastSyncedAt}
						Last synced {report.sheetsSync.lastSyncedAt
							.slice(0, 16)
							.replace("T", " ")}
					{:else}
						Linked and ready to sync.
					{/if}
				</p>
			</div>

			{#if report.spreadsheetUrl}
				<div class="flex shrink-0 gap-2">
					<a
						href={report.spreadsheetUrl}
						target="_blank"
						rel="noopener noreferrer"
						class="nb-btn inline-flex min-h-11 items-center gap-1.5 bg-[var(--surface-subtle)] px-3 text-xs font-bold"
					>
						<span>Open Sheet</span>
						<Icon name="external" size={13} />
					</a>
					<button
						type="button"
						disabled={syncingSheets || !syncStore.online}
						onclick={syncSheetsNow}
						class="nb-btn-primary inline-flex min-h-11 items-center gap-1.5 px-3 text-xs font-extrabold disabled:opacity-60"
					>
						<Icon name="refresh" size={13} />
						<span>{syncingSheets ? "Syncing..." : "Sync Now"}</span>
					</button>
				</div>
			{/if}
		</div>

		{#if sheetsNotice}
			<p
				class="mt-2.5 rounded-lg border-2 border-[var(--surface-border)] px-3 py-2 text-xs font-bold {sheetsNotice.kind ===
				'error'
					? 'bg-[var(--danger-fill)] text-[var(--danger-ink)]'
					: sheetsNotice.kind === 'warn'
						? 'bg-[var(--gold-fill)] text-[var(--gold-ink)]'
						: 'bg-[var(--accent-soft)] text-[var(--ink-primary)]'}"
			>
				{sheetsNotice.text}
			</p>
		{/if}
		{#if report.sheetsSync.lastError}
			<p class="mt-2 text-xs font-bold text-[var(--danger-ink)]">
				{report.sheetsSync.lastError}
			</p>
		{/if}
	</section>

	<!-- Member Profile Lookup -->
	<section class="nb-card p-4">
		<h2 class="text-base font-extrabold">Member Attendance Profile</h2>
		<p class="mt-0.5 text-xs font-medium text-[var(--ink-muted)]">
			Search any person to view their attendance rate, history, and
			pastoral notes.
		</p>
		<label for="report-member-search" class="sr-only">
			Type a member name
		</label>
		<input
			id="report-member-search"
			type="search"
			bind:value={memberSearch}
			placeholder="Type a member name..."
			class="nb-input mt-3 min-h-12 w-full px-3.5 text-base sm:text-sm"
		/>
		{#if matchingMembers.length > 0}
			{#if matchingMembersInfo.total > 8}
				<p
					class="tnum mt-2 text-xs font-semibold text-[var(--ink-muted)]"
				>
					Showing first 8 of {matchingMembersInfo.total} matches — keep
					typing to narrow results.
				</p>
			{/if}
			<div class="mt-2 flex flex-col gap-2">
				{#each matchingMembers as m (m.id)}
					<button
						type="button"
						onclick={() => (profileMemberId = m.id)}
						class="nb-btn flex min-h-11 items-center justify-between bg-[var(--surface-subtle)] px-3.5 text-left text-sm font-bold"
					>
						<span>{m.fullName}</span>
						<span
							class="inline-flex items-center gap-1 text-xs font-extrabold"
						>
							<span>Profile</span>
							<Icon name="chevron-right" size={14} />
						</span>
					</button>
				{/each}
			</div>
		{:else if memberSearch.trim()}
			<p class="mt-2.5 text-xs font-medium text-[var(--ink-muted)]">
				No members match &ldquo;{memberSearch.trim()}&rdquo;.
			</p>
		{/if}
	</section>
</div>

<MemberProfileSheet
	memberId={profileMemberId}
	onClose={() => (profileMemberId = null)}
/>
