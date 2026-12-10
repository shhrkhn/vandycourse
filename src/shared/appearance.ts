import { readYesColors, YES_PALETTES, type YesColors, type YesPalette } from './yes-palette';

export const YES_APPEARANCE_KEY = 'yes-appearance';
export const YES_SAVED_PALETTES_KEY = 'yes-saved-palettes';
export const YES_APPEARANCE_VERSION = 4;
export const YES_LOOKS = ['original', 'minimal', 'redesign'] as const;

export interface YesAppearance {
  version: typeof YES_APPEARANCE_VERSION;
  look: typeof YES_LOOKS[number];
  palette: YesPalette;
  colors?: YesColors;
}

export function readYesAppearance(stored: unknown): YesAppearance {
  const value = (stored && typeof stored === 'object' ? stored : {}) as {
    version?: number;
    look?: string;
    palette?: string;
    colors?: unknown;
  };
  const look = value.look === 'redesign' && value.version === YES_APPEARANCE_VERSION ? 'redesign'
    : value.look === 'minimal' || value.look === 'redesign' ? 'minimal' : 'original';
  const paletteWasUsed = value.version === YES_APPEARANCE_VERSION || value.version === 3 || value.version === 2
    || value.look === 'themes' || value.look === 'redesign';
  const palette = paletteWasUsed && value.palette && Object.prototype.hasOwnProperty.call(YES_PALETTES, value.palette) ? value.palette as YesPalette : 'yes';
  const colors = value.version === YES_APPEARANCE_VERSION ? readYesColors(value.colors) : undefined;
  const base = YES_PALETTES[palette];
  const custom = colors && (colors.background !== base.background || colors.main !== base.main || colors.accent !== base.accent);
  return { version: YES_APPEARANCE_VERSION, look, palette, ...(custom ? { colors } : {}) };
}

export function usesCustomPalette({ palette, colors }: YesAppearance): boolean {
  return Boolean(colors) || !['yes', 'navy', 'harbor', 'midnight'].includes(palette);
}

