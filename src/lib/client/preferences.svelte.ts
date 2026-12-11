export type ThemePreference = 'stationery' | 'poster' | 'dark' | 'system';
export type AccentPreference = 'emerald' | 'cobalt' | 'lime' | 'vermilion';
export type ScalePreference = 'normal' | 'large';
export type ViewModePreference = 'families' | 'az';
export type DensityPreference = 'compact' | 'comfortable';

export interface DoorwayPreferences {
	theme: ThemePreference;
	accent: AccentPreference;
	scale: ScalePreference;
	defaultView: ViewModePreference;
	density: DensityPreference;
	haptics: boolean;
}

const STORAGE_KEY = 'ca_doorway_prefs_v2';

interface AccentPalette {
	stationery: { main: string; soft: string; on: string };
	poster: { main: string; soft: string; on: string };
	dark: { main: string; soft: string; on: string };
}

const ACCENT_PALETTES: Record<AccentPreference, AccentPalette> = {
	emerald: {
		stationery: { main: '#047857', soft: '#D1FAE5', on: '#FFFFFF' },
		poster: { main: '#00A843', soft: '#BBF7D0', on: '#000000' },
		dark: { main: '#34D399', soft: '#064E3B', on: '#000000' }
	},
	cobalt: {
		stationery: { main: '#1D4ED8', soft: '#DBEAFE', on: '#FFFFFF' },
		poster: { main: '#2563EB', soft: '#BFDBFE', on: '#FFFFFF' },
		dark: { main: '#60A5FA', soft: '#172554', on: '#000000' }
	},
	lime: {
		stationery: { main: '#4D7C0F', soft: '#ECFCCB', on: '#FFFFFF' },
		poster: { main: '#A3E635', soft: '#ECFCCB', on: '#000000' },
		dark: { main: '#A3E635', soft: '#1A2E05', on: '#000000' }
	},
	vermilion: {
		stationery: { main: '#C2410C', soft: '#FFEDD5', on: '#FFFFFF' },
		poster: { main: '#FF5500', soft: '#FED7AA', on: '#000000' },
		dark: { main: '#FB923C', soft: '#431407', on: '#000000' }
	}
};

const THEME_META_COLOR: Record<'stationery' | 'poster' | 'dark', string> = {
	stationery: '#FAF7F2',
	poster: '#FFFFFF',
	dark: '#000000'
};

const DEFAULT_PREFERENCES: DoorwayPreferences = {
	theme: 'stationery',
	accent: 'emerald',
	scale: 'normal',
	defaultView: 'families',
	density: 'comfortable',
	haptics: true
};

class PreferencesStore {
	value = $state<DoorwayPreferences>({ ...DEFAULT_PREFERENCES });
	resolvedTheme = $state<'stationery' | 'poster' | 'dark'>('stationery');
	private initialized = false;

	getAccentSwatch(accent: AccentPreference): string {
		const palette = ACCENT_PALETTES[accent] ?? ACCENT_PALETTES.emerald;
		return palette[this.resolvedTheme].main;
	}

	init(): void {
		if (typeof window === 'undefined') {return;}
		if (!this.initialized) {
			this.initialized = true;
			try {
				const raw = window.localStorage.getItem(STORAGE_KEY);
				if (raw) {
					const parsed: unknown = JSON.parse(raw);
					if (typeof parsed === 'object' && parsed !== null) {
						const entries = new Map<string, unknown>(Object.entries(parsed));
						const haptics = entries.get('haptics');
						const defaultView = entries.get('defaultView');
						const density = entries.get('density');
						const scale = entries.get('scale');
						const theme = entries.get('theme');
						const accent = entries.get('accent');
						this.value = {
							...DEFAULT_PREFERENCES,
							haptics: typeof haptics === 'boolean' ? haptics : DEFAULT_PREFERENCES.haptics,
							defaultView:
								defaultView === 'families' || defaultView === 'az'
									? defaultView
									: DEFAULT_PREFERENCES.defaultView,
							density:
								density === 'comfortable' || density === 'compact'
									? density
									: DEFAULT_PREFERENCES.density,
							scale:
								scale === 'normal' || scale === 'large' ? scale : DEFAULT_PREFERENCES.scale,
							theme: isTheme(theme) ? theme : DEFAULT_PREFERENCES.theme,
							accent: isAccent(accent) ? accent : DEFAULT_PREFERENCES.accent
						};
					}
				}
			} catch {
				// Ignore malformed storage values.
			}

			const media = window.matchMedia('(prefers-color-scheme: dark)');
			media.addEventListener('change', () => {
				if (this.value.theme === 'system') {
					this.applyToDom();
				}
			});
		}

		this.applyToDom();
	}

	update(patch: Partial<DoorwayPreferences>): void {
		this.value = { ...this.value, ...patch };
		if (typeof window !== 'undefined') {
			try {
				window.localStorage.setItem(STORAGE_KEY, JSON.stringify(this.value));
			} catch {
				// Ignore quota errors.
			}
			this.applyToDom();
		}
	}

	triggerHaptic(durationMs = 15): void {
		if (!this.value.haptics || typeof navigator === 'undefined') {return;}
		try {
			navigator.vibrate?.(durationMs);
		} catch {
			// Vibration unsupported.
		}
	}

	private applyToDom(): void {
		if (typeof document === 'undefined') {return;}
		const root = document.documentElement;
		const resolvedTheme: 'stationery' | 'poster' | 'dark' =
			this.value.theme === 'system'
				? window.matchMedia('(prefers-color-scheme: dark)').matches
					? 'dark'
					: 'stationery'
				: this.value.theme;

		this.resolvedTheme = resolvedTheme;
		root.dataset.theme = resolvedTheme;
		root.dataset.scale = this.value.scale;

		const palette = ACCENT_PALETTES[this.value.accent] ?? ACCENT_PALETTES.emerald;
		const token = palette[resolvedTheme];
		root.style.setProperty('--accent-main', token.main);
		root.style.setProperty('--accent-soft', token.soft);
		root.style.setProperty('--on-accent', token.on);

		const themeMeta = document.querySelector('meta[name="theme-color"]');
		if (themeMeta) {
			themeMeta.setAttribute('content', THEME_META_COLOR[resolvedTheme]);
		}
	}
}

function isTheme(val: unknown): val is ThemePreference {
	return val === 'stationery' || val === 'poster' || val === 'dark' || val === 'system';
}

function isAccent(val: unknown): val is AccentPreference {
	return val === 'emerald' || val === 'cobalt' || val === 'lime' || val === 'vermilion';
}

export const doorwayPrefs = new PreferencesStore();
