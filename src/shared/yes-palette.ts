export const TEXT_CONTRAST_MINIMUM = 4.5;

export type YesColors = { background: string; main: string; accent: string };

export const YES_PALETTES = {
  yes: { name: 'Vanderbilt', background: '#f7f5f0', main: '#ffffff', accent: '#cfae70' },
  navy: { name: 'Navy & Gold', background: '#edf2f7', main: '#ffffff', accent: '#cfae70' },
  harbor: { name: 'Harbor', background: '#edf5f1', main: '#fcfffd', accent: '#cfae70' },
  midnight: { name: 'Midnight', background: '#101d30', main: '#182a40', accent: '#cfae70' },
  seaGlass: { name: 'Sea Glass', background: '#e5f1ed', main: '#f8fffc', accent: '#287f73' },
  sandstone: { name: 'Sandstone', background: '#f5eae3', main: '#fff8f0', accent: '#b55e46' },
  blueHour: { name: 'Blue Hour', background: '#1b1c35', main: '#262843', accent: '#c3adf1' },
  lighthouse: { name: 'Lighthouse', background: '#e7edf0', main: '#fcfdff', accent: '#aa3546' },
} as const satisfies Record<string, YesColors & { name: string }>;

export type YesPalette = keyof typeof YES_PALETTES;

export function readHex(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const hex = value.trim().replace(/^#/, '').toLowerCase();
  if (/^[0-9a-f]{6}$/.test(hex)) return '#' + hex;
  if (/^[0-9a-f]{3}$/.test(hex)) return '#' + [...hex].map((digit) => digit.repeat(2)).join('');
  return undefined;
}

export function readYesColors(value: unknown): YesColors | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const colors = value as Partial<Record<keyof YesColors, unknown>>;
  const background = readHex(colors.background);
  const main = readHex(colors.main);
  const accent = readHex(colors.accent);
  return background && main && accent ? { background, main, accent } : undefined;
}

function channels(hex: string) {
  return [1, 3, 5].map((offset) => Number.parseInt(hex.slice(offset, offset + 2), 16));
}

function luminance(hex: string) {
  const [r, g, b] = channels(hex).map((value) => {
    const channel = value / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(first: string, second: string): number {
  const a = luminance(first);
  const b = luminance(second);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

function mix(first: string, second: string, weight: number): string {
  const target = channels(second);
  return '#' + channels(first).map((value, index) =>
    Math.round(value + (target[index] - value) * weight).toString(16).padStart(2, '0')).join('');
}

function legibleInk(background: string | string[], preferred: string, threshold = TEXT_CONTRAST_MINIMUM): string {
  const surfaces = typeof background === 'string' ? [background] : background;
  const weakest = (ink: string) => Math.min(...surfaces.map((surface) => contrastRatio(surface, ink)));
  const target = weakest('#000000') >= weakest('#ffffff') ? '#000000' : '#ffffff';
  for (let step = 0; step < 40; step += 1) {
    const ink = mix(preferred, target, step / 40);
    if (weakest(ink) >= threshold) return ink;
  }
  return target;
}

export function paletteTokens({ background, main, accent }: YesColors) {
  const ink = legibleInk(main, '#18222c', 6);
  const canvasInk = legibleInk(background, ink, 6);
  const proposedTint = mix(main, ink, 0.08);
  const tint = contrastRatio(proposedTint, ink) >= TEXT_CONTRAST_MINIMUM ? proposedTint : main;
  const well = tint === main ? main : mix(main, tint, 0.45);
  const surfaces = [main, well, tint];
  const muted = legibleInk(surfaces, mix(ink, main, 0.32));
  const link = legibleInk(surfaces, accent);
  const canvasMuted = legibleInk(background, mix(canvasInk, background, 0.32));
  const canvasLink = legibleInk(background, accent);
  const accentInk = legibleInk(accent, '#16150f');
  const nav = mix(main, ink, 0.13);
  const navInk = legibleInk(nav, ink);
  const navMuted = legibleInk(nav, mix(navInk, nav, 0.25));
  const line = mix(main, ink, 0.19);
  const control = legibleInk(main, mix(main, ink, 0.34), 3);
  const warm = legibleInk(surfaces, '#a45b19');
  const cool = legibleInk(surfaces, '#28749e');
  const warnBg = mix(main, warm, 0.12);

  return {
    '--dore-paper': background,
    '--dore-card': main,
    '--dore-well': well,
    '--dore-tint': tint,
    '--dore-ink': ink,
    '--dore-muted': muted,
    '--dore-line': line,
    '--dore-control': control,
    '--dore-gold': accent,
    '--dore-accent-ink': accentInk,
    '--dore-accent-hover': mix(accent, luminance(accentInk) > luminance(accent) ? '#000000' : '#ffffff', 0.18),
    '--dore-link-ink': link,
    '--dore-nav': nav,
    '--dore-nav-ink': navInk,
    '--dore-nav-muted': navMuted,
    '--dore-nav-accent': legibleInk(nav, accent),
    '--dore-canvas-ink': canvasInk,
    '--dore-canvas-muted': canvasMuted,
    '--dore-canvas-link': canvasLink,
    '--dore-open': cool,
    '--dore-wait': warm,
    '--dore-wait-fill': warm,
    '--dore-warn-bg': warnBg,
    '--dore-warn-text': legibleInk(warnBg, warm),
    '--dore-canvas': background,
    '--dore-surface': main,
    '--dore-alternate': well,
    '--dore-text': ink,
    '--dore-secondary-text': muted,
    '--dore-label': muted,
    '--dore-rule': line,
    '--dore-heading': tint,
    '--dore-heading-text': legibleInk(tint, ink),
    '--dore-link': link,
    '--dore-selected': tint,
    '--dore-hover': tint,
    '--dore-enrolled': cool,
    '--dore-waiting': warm,
    '--dore-scheme': luminance(main) < 0.2 ? 'dark' : 'light',
  };
}

