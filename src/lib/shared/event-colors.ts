const COLOR_HEX = {
	emerald: '#047857',
	teal: '#0F766E',
	sky: '#0284C7',
	blue: '#1D4ED8',
	cobalt: '#2563EB',
	amber: '#B45309',
	orange: '#C2410C',
	vermilion: '#EA580C',
	rose: '#BE123C',
	violet: '#6D28D9',
	lime: '#4D7C0F'
} as const;

const COLOR_HEX_MAP = new Map<string, string>(Object.entries(COLOR_HEX));

export type EventColorName = keyof typeof COLOR_HEX;

export const EVENT_COLOR_OPTIONS: Array<{ id: string; label: string; hex: string }> = [
	{ id: 'emerald', label: 'Emerald', hex: COLOR_HEX.emerald },
	{ id: 'blue', label: 'Cobalt', hex: COLOR_HEX.cobalt },
	{ id: 'amber', label: 'Amber', hex: COLOR_HEX.amber },
	{ id: 'rose', label: 'Crimson', hex: COLOR_HEX.rose },
	{ id: 'violet', label: 'Violet', hex: COLOR_HEX.violet }
];

export function getEventColorHex(color: string | null | undefined): string {
	if (!color) {return COLOR_HEX.emerald;}
	return COLOR_HEX_MAP.get(color.toLowerCase()) ?? COLOR_HEX.emerald;
}
