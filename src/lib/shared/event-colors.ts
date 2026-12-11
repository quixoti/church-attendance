const COLOR_VARS = {
	emerald: 'var(--evt-emerald, #047857)',
	teal: 'var(--evt-teal, #0F766E)',
	sky: 'var(--evt-sky, #0284C7)',
	blue: 'var(--evt-blue, #1D4ED8)',
	cobalt: 'var(--evt-cobalt, #2563EB)',
	amber: 'var(--evt-amber, #B45309)',
	orange: 'var(--evt-orange, #C2410C)',
	vermilion: 'var(--evt-vermilion, #EA580C)',
	rose: 'var(--evt-rose, #BE123C)',
	violet: 'var(--evt-violet, #6D28D9)',
	lime: 'var(--evt-lime, #4D7C0F)'
} as const;

const COLOR_VAR_MAP = new Map<string, string>(Object.entries(COLOR_VARS));

export type EventColorName = keyof typeof COLOR_VARS;

export const EVENT_COLOR_OPTIONS: Array<{ id: string; label: string; hex: string }> = [
	{ id: 'emerald', label: 'Emerald', hex: COLOR_VARS.emerald },
	{ id: 'blue', label: 'Cobalt', hex: COLOR_VARS.cobalt },
	{ id: 'amber', label: 'Amber', hex: COLOR_VARS.amber },
	{ id: 'rose', label: 'Crimson', hex: COLOR_VARS.rose },
	{ id: 'violet', label: 'Violet', hex: COLOR_VARS.violet }
];

export function getEventColorHex(color: string | null | undefined): string {
	if (!color) {return COLOR_VARS.emerald;}
	return COLOR_VAR_MAP.get(color.toLowerCase()) ?? COLOR_VARS.emerald;
}
