<script lang="ts">
	import { apiJson } from '$lib/client/api';
	import { syncStore } from '$lib/client/sync-store.svelte';
	import Icon from './Icon.svelte';

	let { onImported }: { onImported?: () => void } = $props();

	interface PreviewResult {
		dryRun: boolean;
		insertCount: number;
		skipCount: number;
		preview: Array<{
			fullName: string;
			familyName: string | null;
			role: string;
			action: 'insert' | 'skip_duplicate' | 'invalid';
			reason?: string;
		}>;
	}

	const SAMPLE_CSV = `full_name,family_name,role,contact_number,messenger_handle
Mark Villanueva,Villanueva Family,member,+639171234567,mark.villanueva
Liza Villanueva,Villanueva Family,member,,
Paul Gomez,,regular_visitor,+639178889999,`;

	let csvText = $state('');
	let busy = $state(false);
	let errorMsg = $state<string | null>(null);
	let previewData = $state<PreviewResult | null>(null);
	let previewedText = $state<string | null>(null);
	let importedMessage = $state<string | null>(null);
	let hasPreview = $derived(previewData !== null && previewedText === csvText);

	function splitCsvRow(line: string) {
		const cols: Array<string> = [];
		let cur = '';
		let inQuotes = false;
		for (let i = 0; i < line.length; i += 1) {
			const ch = line[i];
			if (ch === '"') {
				if (inQuotes && line[i + 1] === '"') {
					cur += '"';
					i += 1;
				} else {
					inQuotes = !inQuotes;
				}
			} else if (ch === ',' && !inQuotes) {
				cols.push(cur.trim());
				cur = '';
			} else {
				cur += ch;
			}
		}
		cols.push(cur.trim());
		return cols;
	}

	function parseCsvLines(text: string) {
		const lines = text
			.split(/\r?\n/)
			.map((l) => l.trim())
			.filter(Boolean);
		if (lines.length === 0) {return [];}

		const firstCols = splitCsvRow(lines[0]).map((c) => c.toLowerCase().replaceAll(/\s+/g, '_'));
		const hasHeader =
			firstCols.includes('full_name') ||
			firstCols.includes('name') ||
			firstCols.includes('fullname');
		const dataLines = hasHeader ? lines.slice(1) : lines;

		const findIdx = (names: Array<string>, fallback: number) => {
			if (!hasHeader) {return fallback;}
			const idx = firstCols.findIndex((col) => names.includes(col));
			return idx;
		};

		const nameIdx = findIdx(['full_name', 'fullname', 'name'], 0);
		const famIdx = findIdx(['family_name', 'family', 'household', 'household_name'], 1);
		const roleIdx = findIdx(['role', 'status', 'type'], 2);
		const phoneIdx = findIdx(['contact_number', 'phone', 'mobile', 'contact'], 3);
		const msgIdx = findIdx(['messenger_handle', 'messenger', 'facebook', 'fb'], 4);

		return dataLines.map((line) => {
			const cols = splitCsvRow(line);
			const getCol = (i: number) => (i >= 0 ? (cols[i] ?? '') : '');
			return {
				fullName: getCol(nameIdx),
				familyName: getCol(famIdx) || null,
				role: getCol(roleIdx) || 'member',
				contactNumber: getCol(phoneIdx) || null,
				messengerHandle: getCol(msgIdx) || null
			};
		});
	}

	async function handleFileSelect(event: Event) {
		const input = event.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		if (!file) {return;}
		csvText = await file.text();
		previewData = null;
		previewedText = null;
		importedMessage = null;
	}

	async function runImport(dryRun: boolean) {
		errorMsg = null;
		importedMessage = null;
		const submittedCsv = csvText;
		const rows = parseCsvLines(submittedCsv);
		if (rows.length === 0) {
			errorMsg = 'Paste at least one row to import.';
			return;
		}
		if (!dryRun && previewedText !== submittedCsv) {
			errorMsg = 'Run Preview Import first to verify rows before committing.';
			return;
		}
		busy = true;
		try {
			const body = await apiJson<PreviewResult>(
				'/api/members/import',
				{ method: 'POST', body: JSON.stringify({ dryRun, rows }) },
				'Import failed'
			);
			previewData = body;
			if (dryRun) {
				previewedText = submittedCsv;
			} else {
				previewedText = null;
				importedMessage = `Imported ${body.insertCount} members (${body.skipCount} duplicates skipped).`;
				await syncStore.refreshBootstrap();
				onImported?.();
			}
		} catch (error) {
			errorMsg = error instanceof Error ? error.message : 'Import failed';
		} finally {
			busy = false;
		}
	}
</script>

<div class="nb-card flex flex-col gap-3.5 p-4">
	<div>
		<h3 class="font-display text-base font-extrabold">Bulk Roster CSV Import</h3>
		<p class="mt-0.5 text-xs text-[var(--ink-muted)]">
			Columns: <code>full_name, family_name, role, contact_number, messenger_handle</code>
		</p>
	</div>

	<div class="grid grid-cols-2 gap-2">
		<label
			class="nb-btn min-h-11 cursor-pointer gap-2 border-dashed bg-[var(--surface-subtle)] px-3 text-xs font-bold focus-within:outline-3 focus-within:outline-offset-2 focus-within:outline-[var(--surface-border)]"
		>
			<Icon name="plus" size={15} />
			<span>Upload .csv File</span>
			<input type="file" accept=".csv,text/csv" onchange={handleFileSelect} class="sr-only" />
		</label>
		<button
			type="button"
			onclick={() => {
				csvText = SAMPLE_CSV;
				previewData = null;
				previewedText = null;
				importedMessage = null;
			}}
			class="nb-btn min-h-11 bg-[var(--surface-card)] px-3 text-xs font-bold"
		>
			Load Example CSV
		</button>
	</div>

	<label for="csv-import-textarea" class="sr-only">CSV roster rows</label>
	<textarea
		id="csv-import-textarea"
		rows="6"
		bind:value={csvText}
		placeholder={SAMPLE_CSV}
		class="nb-input p-3 font-mono text-base sm:text-xs"
	></textarea>

	{#if errorMsg}
		<p
			role="alert"
			class="nb-card-flat bg-[var(--danger-fill)] p-3 text-xs font-bold text-[var(--danger-ink)]"
		>
			{errorMsg}
		</p>
	{/if}

	{#if importedMessage}
		<p class="nb-card-flat flex items-center gap-2 bg-[var(--accent-soft)] p-3 text-xs font-bold text-[var(--ink-primary)]">
			<Icon name="check" size={16} />
			<span>{importedMessage}</span>
		</p>
	{/if}

	<div class="grid grid-cols-2 gap-2.5">
		<button
			type="button"
			disabled={busy}
			onclick={() => runImport(true)}
			class="nb-btn min-h-11 bg-[var(--surface-card)] text-xs font-bold"
		>
			Preview Import
		</button>
		<button
			type="button"
			disabled={busy || !hasPreview || (previewData?.insertCount ?? 0) === 0}
			onclick={() => runImport(false)}
			class="nb-btn nb-btn-primary min-h-11 gap-1.5 text-xs font-extrabold disabled:opacity-50"
		>
			<Icon name="check" size={15} />
			<span>{busy ? 'Importing...' : 'Commit Import'}</span>
		</button>
	</div>
	{#if csvText.trim() && !hasPreview && !importedMessage}
		<p class="text-[11px] font-medium text-[var(--ink-muted)]">
			Run Preview Import to verify rows before committing.
		</p>
	{/if}

	{#if previewData}
		<div class="nb-card-flat mt-1 bg-[var(--surface-subtle)] p-3.5 text-xs">
			<p class="tnum font-extrabold">
				{previewData.insertCount} to add · {previewData.skipCount} duplicates skipped
			</p>
			<div class="mt-2.5 flex max-h-48 flex-col gap-1.5 overflow-y-auto">
				{#each previewData.preview as row, i (`${i}:${row.fullName}`)}
					<div class="flex items-center justify-between gap-2">
						<span class="truncate font-semibold">
							{row.fullName || '(blank)'} {row.familyName ? `(${row.familyName})` : ''}
						</span>
						<span
							class="nb-pill shrink-0 px-2 py-0.5 text-[10px] font-extrabold {row.action === 'insert'
								? 'bg-[var(--accent-soft)] text-[var(--ink-primary)]'
								: row.action === 'invalid'
									? 'bg-[var(--danger-fill)] text-[var(--danger-ink)]'
									: 'bg-[var(--surface-card)] text-[var(--ink-muted)]'}"
						>
							{row.action === 'insert' ? 'Add' : row.reason ?? row.action}
						</span>
					</div>
				{/each}
			</div>
		</div>
	{/if}
</div>
