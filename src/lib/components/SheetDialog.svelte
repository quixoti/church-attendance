<script lang="ts">
	import type { Snippet } from 'svelte';
	import { isTopDialog, popDialog, pushDialog } from '$lib/client/dialog-stack';

	let {
		open = false,
		labelledBy,
		maxWidth = 'max-w-md',
		autofocusForm = false,
		onClose,
		children
	}: {
		open: boolean;
		labelledBy?: string;
		maxWidth?: string;
		autofocusForm?: boolean;
		onClose: () => void;
		children: Snippet;
	} = $props();

	let dialogEl = $state<HTMLDivElement | null>(null);
	let previousFocus: HTMLElement | null = null;
	let backdropPointerDown = false;

	function getFocusable(container: HTMLElement): Array<HTMLElement> {
		return Array.from(
			container.querySelectorAll<HTMLElement>(
				'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'
			)
		).filter((el) => el.offsetParent !== null || getComputedStyle(el).position === 'fixed');
	}

	$effect(() => {
		if (!open || typeof document === 'undefined') {return;}

		const token = Symbol('sheet-dialog');
		pushDialog(token);
		previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;

		const raf = requestAnimationFrame(() => {
			if (!dialogEl || !isTopDialog(token)) {return;}
			if (autofocusForm) {
				const firstFormInput = dialogEl.querySelector<HTMLElement>(
					'form input:not([disabled]):not([type="hidden"]), form select:not([disabled]), form textarea:not([disabled])'
				);
				if (firstFormInput) {
					firstFormInput.focus();
					return;
				}
			}
			const focusables = getFocusable(dialogEl);
			if (focusables.length > 0) {
				focusables[0].focus();
			} else {
				dialogEl.focus();
			}
		});

		const onKeyDown = (event: KeyboardEvent) => {
			if (!isTopDialog(token)) {return;}
			if (event.key === 'Escape') {
				event.preventDefault();
				onClose();
				return;
			}
			if (event.key === 'Tab' && dialogEl) {
				const focusables = getFocusable(dialogEl);
				if (focusables.length === 0) {
					event.preventDefault();
					return;
				}
				const first = focusables[0];
				const last = focusables.at(-1);
				if (!first || !last) {
					return;
				}
				const active = document.activeElement;
				if (event.shiftKey) {
					if (active === first || !dialogEl.contains(active)) {
						event.preventDefault();
						last.focus();
					}
				} else if (active === last || !dialogEl.contains(active)) {
					event.preventDefault();
					first.focus();
				}
			}
		};

		window.addEventListener('keydown', onKeyDown);

		return () => {
			cancelAnimationFrame(raf);
			window.removeEventListener('keydown', onKeyDown);
			popDialog(token);
			previousFocus?.focus?.();
		};
	});
</script>

{#if open}
	<div
		class="fixed inset-0 z-50 flex items-end justify-center bg-black/75 backdrop-blur-[2px] sm:items-center sm:p-4"
		role="presentation"
		onpointerdown={(e) => {
			backdropPointerDown = e.target === e.currentTarget;
		}}
		onclick={(e) => {
			if (backdropPointerDown && e.target === e.currentTarget) {
				backdropPointerDown = false;
				onClose();
			}
		}}
	>
		<div
			bind:this={dialogEl}
			role="dialog"
			aria-modal="true"
			aria-labelledby={labelledBy}
			tabindex="-1"
			class="nb-card relative z-10 max-h-[calc(90dvh-env(safe-area-inset-top))] w-full {maxWidth} overflow-y-auto rounded-b-none p-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] outline-none sm:rounded-[var(--radius-card)] sm:p-5 sm:pb-5"
			style="box-shadow: var(--shadow-lg);"
		>
			{@render children()}
		</div>
	</div>
{/if}
