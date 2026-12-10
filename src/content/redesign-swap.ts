import { decorateRegistrationActions } from './redesign-cards';

export function refreshSwapRedesign(dialog: HTMLElement, carousel: HTMLElement | null) {
  if (!dialog.querySelector('.dore-swap-intro')) {
    const intro = document.createElement('header');
    intro.className = 'dore-swap-intro';
    const heading = document.createElement('h1');
    heading.textContent = 'Swap classes';
    const description = document.createElement('p');
    description.textContent = 'Choose an enrolled class to drop and a class from your cart to take its place.';
    intro.append(heading, description);
    dialog.prepend(intro);
  }
  for (const row of carousel?.querySelectorAll<HTMLTableRowElement>('tr.classRow') ?? []) {
    decorateRegistrationActions(row, false, true);
  }
}

export function removeSwapRedesign() {
  document.querySelector('.dore-swap-intro')?.remove();
  for (const badge of document.querySelectorAll('#swapClassDialog .dore-signed-row-action, #content:has(#swapClassDialog) #carousel .dore-signed-row-action')) {
    badge.remove();
  }
}

