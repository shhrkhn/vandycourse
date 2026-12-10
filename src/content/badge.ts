import type { RMPResult } from '../shared/types';

const STYLES = `
.rmp-planner-toolbar { display: flex; gap: 10px; align-items: center; margin: 8px 0; }
.rmp-planner-toolbar button { padding: 5px 10px; font: inherit; cursor: pointer; }
.rmp-badge {
  display: inline-flex;
  align-items: center;
  margin-left: 6px;
  padding: 2px 7px;
  border-radius: 4px;
  font-size: 11px;
  font-weight: 700;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  line-height: 1.5;
  white-space: nowrap;
  vertical-align: middle;
  text-decoration: none !important;
  cursor: pointer;
  position: relative;
  border: 1px solid transparent;
  user-select: none;
}
.rmp-high  { background:#d1fae5; color:#065f46; border-color:#6ee7b7; }
.rmp-mid   { background:#fef3c7; color:#92400e; border-color:#fcd34d; }
.rmp-low   { background:#fee2e2; color:#991b1b; border-color:#fca5a5; }
.rmp-none  { background:#f1f5f9; color:#64748b; border-color:#cbd5e1; }
.rmp-uncertain { border-style: dashed !important; }

.rmp-tip {
  display: none;
  position: absolute;
  bottom: calc(100% + 8px);
  left: 0;
  min-width: 220px;
  background: #1e293b;
  color: #f1f5f9;
  border-radius: 6px;
  padding: 9px 12px;
  font-size: 12px;
  font-weight: 400;
  line-height: 1.7;
  white-space: pre;
  z-index: 2147483647;
  pointer-events: none;
  box-shadow: 0 4px 12px rgba(0,0,0,.35);
}
.rmp-tip::after {
  content: "";
  position: absolute;
  top: 100%;
  left: 12px;
  border: 6px solid transparent;
  border-top-color: #1e293b;
}
.rmp-badge:hover .rmp-tip { display: block; }
`;

let injected = false;

export function injectStyles(): void {
  if (injected) return;
  const style = document.createElement('style');
  style.id = 'rmp-styles';
  style.textContent = STYLES;
  (document.head ?? document.documentElement).appendChild(style);
  injected = true;
}

function ratingColorClass(rating: number, numRatings: number): string {
  if (numRatings === 0) return 'rmp-none';
  if (rating >= 4.0) return 'rmp-high';
  if (rating >= 3.0) return 'rmp-mid';
  return 'rmp-low';
}

function tooltipText(result: RMPResult): string {
  const lines: string[] = [
    'Starboard · Rate My Professors',
    `${result.firstName} ${result.lastName}  —  ${result.department}`,
    `Rating:      ${result.avgRating.toFixed(1)} / 5  (${result.numRatings} ratings)`,
    `Difficulty:  ${result.avgDifficulty.toFixed(1)} / 5`,
  ];
  if (result.wouldTakeAgainPercent >= 0) {
    lines.push(`Again:       ${Math.round(result.wouldTakeAgainPercent)}%`);
  }
  if (result.confidence === 'low') {
    lines.push('');
    lines.push('⚠  Possible name mismatch — verify on RMP');
  }
  return lines.join('\n');
}

function makeTip(text: string): HTMLSpanElement {
  const tip = document.createElement('span');
  tip.className = 'rmp-tip';
  tip.textContent = text;
  return tip;
}

export function createBadge(result: RMPResult | null): HTMLElement {
  const badge = document.createElement('a');
  badge.className = 'rmp-badge';
  badge.target = '_blank';
  badge.rel = 'noopener noreferrer';

  if (!result) {
    badge.classList.add('rmp-none');
    badge.textContent = 'No RMP';
    badge.removeAttribute('href');
    badge.appendChild(makeTip('Starboard · No Rate My Professors profile found'));
    return badge;
  }

  badge.href = result.profileUrl;
  const score = result.numRatings ? result.avgRating.toFixed(1) + ' out of 5' : 'unrated';
  badge.setAttribute('aria-label', 'Starboard · ' + result.firstName + ' ' + result.lastName + ' · ' + score);
  badge.classList.add(ratingColorClass(result.avgRating, result.numRatings));
  if (result.confidence === 'low') badge.classList.add('rmp-uncertain');

  if (result.numRatings === 0) {
    badge.textContent = 'RMP (0)';
    badge.appendChild(makeTip(`${result.firstName} ${result.lastName} — no ratings yet\nView profile on RMP`));
    return badge;
  }

  badge.textContent = `★ ${result.avgRating.toFixed(1)}`;
  badge.dataset.ratingCount = result.numRatings + (result.numRatings === 1 ? ' rating' : ' ratings');
  badge.appendChild(makeTip(tooltipText(result)));
  return badge;
}

export function createLoadingBadge(): HTMLSpanElement {
  const el = document.createElement('span');
  el.className = 'rmp-badge rmp-none';
  el.textContent = '…';
  return el;
}
export const REGISTRATION_STYLES = String.raw`
.rmp-registration {
  position: fixed;
  inset: auto 20px 20px auto;
  z-index: 10000;
  color: #142d3b;
  font: 14px/1.5 "Segoe UI", system-ui, sans-serif;
  text-align: start;
}
.rmp-registration [hidden], .rmp-registration[hidden] { display: none !important; }
.rmp-registration .rmp-reg-launcher {
  padding: 9px 17px;
  border: 1px solid #467d87;
  border-radius: 8px;
  background: #0b2b40;
  color: #f4f8f4;
  font: inherit;
  font-weight: 700;
  cursor: pointer;
}
.rmp-registration .rmp-reg-panel {
  box-sizing: border-box;
  width: min(432px, calc(100vw - 40px));
  max-height: min(72vh, 600px);
  overflow: auto;
  border-radius: 14px;
  background: #f7f9f4;
  box-shadow: 0 16px 42px #0923384d;
}
.rmp-registration .rmp-reg-header {
  display: grid;
  grid-template-columns: 1fr auto;
  grid-template-areas: "title hide";
  align-items: start;
  position: relative;
  min-height: 96px;
  padding: 16px 16px 20px 20px;
  box-sizing: border-box;
  border-bottom: 3px solid #83d9c2;
  background: #0b2b40;
  color: #f4f8f4;
}
.rmp-registration h2 {
  grid-area: title;
  align-self: center;
  margin: 0;
  color: inherit;
  font: 500 39px/1 Georgia, serif;
  letter-spacing: -.025em;
}
.rmp-registration .rmp-reg-icon-well {
  position: absolute;
  inset: auto 82px 12px auto;
  display: grid;
  justify-items: center;
  align-items: end;
  width: 67px;
  height: 67px;
  border-bottom: 1px solid #678887;
  pointer-events: none;
}
.rmp-registration .rmp-reg-icon-well img { display: block; margin-bottom: 2px; }
.rmp-registration .rmp-reg-icon-well::after {
  content: "";
  position: absolute;
  inset: auto 20px -1px;
  height: 2px;
  background: #83d9c2;
  opacity: 0;
}
.rmp-registration form { display: grid; gap: 15px; margin: 0; padding: 16px 20px 20px; }
.rmp-registration .rmp-reg-status, .rmp-registration .rmp-reg-warning {
  margin: 0;
  text-align: start;
  overflow-wrap: anywhere;
}
.rmp-registration .rmp-reg-status { color: #34505c; }
.rmp-registration .rmp-reg-warning { padding: 8px 10px; border-radius: 6px; background: #f8efd8; color: #57431b; }
.rmp-registration .rmp-reg-fields { display: grid; gap: 14px; }
.rmp-registration .rmp-reg-classes { max-height: 23vh; overflow: auto; border-top: 1px solid #cbdad6; }
.rmp-registration label { display: grid; min-width: 0; gap: 5px; margin: 0; text-align: start; font-weight: 650; }
.rmp-registration .rmp-reg-classes label {
  grid-template-columns: minmax(0, 1fr) minmax(138px, 43%);
  align-items: center;
  gap: 9px;
  padding: 8px 0;
  border-bottom: 1px solid #cbdad6;
  overflow-wrap: anywhere;
}
.rmp-registration .rmp-reg-class-name { min-width: 0; }
.rmp-registration input, .rmp-registration select {
  box-sizing: border-box;
  min-width: 0;
  width: 100%;
  min-height: 38px;
  padding: 5px 8px;
  border: 1px solid #86a3a0;
  border-radius: 6px;
  background: #fff;
  color: #142d3b;
  font: inherit;
  color-scheme: light;
}
.rmp-registration .rmp-reg-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.rmp-registration .rmp-reg-actions button, .rmp-registration .rmp-reg-header button {
  min-height: 36px;
  box-sizing: border-box;
  padding: 6px 11px;
  border: 1px solid #49747a;
  border-radius: 6px;
  background: #fff;
  color: #174e56;
  font: inherit;
  font-weight: 700;
  cursor: pointer;
}
.rmp-registration .rmp-reg-actions button[type="submit"] { background: #14564f; color: #fff; }
.rmp-registration .rmp-reg-header button { grid-area: hide; background: transparent; color: #f4f8f4; border-color: #759396; }
.rmp-registration button:hover:not(:disabled) { filter: brightness(1.12); }
.rmp-registration button:disabled { cursor: default; }
.rmp-registration [data-phase="idle"] button:disabled { opacity: .65; }
.rmp-registration [data-phase="armed"] button[type="submit"] { background: #115263; color: #fff; }
.rmp-registration [data-phase="enrolled"] button[type="submit"],
.rmp-registration [data-phase="waitlisted"] button[type="submit"] { background: #14604d; color: #fff; }
.rmp-registration [data-phase="failed"] button[type="submit"] { background: #76402d; border-color: #76402d; color: #fff; }
.rmp-registration [data-phase="failed"] .rmp-reg-header { border-bottom-color: #e4a483; }
.rmp-registration :focus-visible { outline: 2px solid #216973; outline-offset: 2px; }
.rmp-registration .rmp-reg-header :focus-visible { outline-color: #eac470; }
@media (prefers-reduced-motion: no-preference) {
  .rmp-registration [data-phase="enrolled"] .rmp-reg-icon-well img { animation: rmp-anchor-landing .8s ease both; }
  .rmp-registration [data-phase="enrolled"] .rmp-reg-icon-well::after { animation: rmp-anchor-impact .8s ease both; }
}
@keyframes rmp-anchor-landing {
  from { transform: translateY(-26px); opacity: .55; }
  62% { transform: translateY(3px); opacity: 1; }
  81% { transform: translateY(-4px); }
  to { transform: translateY(0); }
}
@keyframes rmp-anchor-impact {
  0%, 58% { opacity: 0; transform: scaleX(.4); }
  64% { opacity: .95; }
  to { opacity: 0; transform: scaleX(2); }
}
@media (max-width: 440px) {
  .rmp-registration { right: 12px; bottom: var(--dore-anchor-mobile-bottom, 12px); }
  .rmp-registration .rmp-reg-panel { width: calc(100vw - 24px); }
  .rmp-registration form { padding-inline: 14px; }
}
@media (max-width: 360px) {
  .rmp-registration .rmp-reg-classes label { grid-template-columns: minmax(0, 1fr); }
}
`;
