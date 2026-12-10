import { readYesAppearance, usesCustomPalette, YES_APPEARANCE_KEY, type YesAppearance } from '../shared/appearance';
import { paletteTokens, YES_PALETTES } from '../shared/yes-palette';
import { YES_SEARCH_URL } from '../shared/planning';
import { openCart, cartNavigation, findSubmit } from './registration';
import { YES_CONFIG } from './yes-selectors';
import { createRedesign } from './redesign';
import { refreshMinimalEnrollment, removeMinimalEnrollment } from './minimal-enrolled';

const SEARCH = '#searchClassSectionsInput';
const CART = '#StudentCartList_div';
const MENU = '#subheader #menuBar';
function pageAction(path: string): string {
  return path.replace(/![^/]*(?=\.action$)/i, '').toLowerCase();
}

function isVisible(node: Element | null): boolean {
  return Boolean(node?.getClientRects().length && getComputedStyle(node).visibility === 'visible');
}

function makeButton(name: string): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = name;
  return button;
}

function createWorkspace() {
  const workspace = document.createElement('header');
  workspace.id = 'dore-yes-workspace';
  const title = document.createElement('strong');
  title.className = 'dore-workspace-title';
  title.textContent = 'Vanderbilt YES';
  const navigation = document.createElement('nav');
  navigation.setAttribute('aria-label', 'YES registration views');
  const search = makeButton('Class Search');
  const cart = makeButton('In Cart');
  navigation.append(search, cart);
  const settings = makeButton('Appearance');
  settings.className = 'dore-workspace-settings';
  const status = document.createElement('p');
  status.className = 'dore-workspace-summary';
  workspace.append(title, navigation, settings, status);

  search.addEventListener('click', () => {
    const field = document.querySelector<HTMLInputElement>(SEARCH);
    if (field && isVisible(field) && !isVisible(document.querySelector(CART))) {
      field.focus();
    } else {
      const nativeLink = [...document.querySelectorAll<HTMLAnchorElement>('a[href]')]
        .find((link) => /^class search$/i.test(link.textContent?.trim() ?? '')
          && link.origin === location.origin && /\/more\/SearchClasses/.test(link.pathname) && isVisible(link));
      if (nativeLink) nativeLink.click();
      else location.assign(YES_SEARCH_URL);
    }
  });
  cart.addEventListener('click', () => {
    const cartView = document.querySelector(CART);
    if (cartView && isVisible(cartView)) cartView.scrollIntoView({ block: 'start' });
    else openCart();
  });
  settings.addEventListener('click', () => {
    void chrome.runtime.sendMessage({ type: 'OPEN_APPEARANCE' }).catch(() => {});
  });

  return {
    workspace,
    refresh() {
      const cartView = document.querySelector(CART);
      const cartVisible = isVisible(cartView);
      const nativeMenuVisible = isVisible(document.querySelector('#mainContextMenu'));
      if (navigation.hidden !== nativeMenuVisible) navigation.hidden = nativeMenuVisible;
      const hideCart = !cartVisible && !cartNavigation();
      if (cart.hidden !== hideCart) cart.hidden = hideCart;
      search.setAttribute('aria-pressed', String(!cartVisible));
      cart.setAttribute('aria-pressed', String(cartVisible));

      const results = document.querySelector(YES_CONFIG.resultsContainer);
      const scope = cartVisible ? cartView : results;
      const groupCount = scope?.querySelectorAll('table.classTable').length ?? 0;
      const rowCount = scope?.querySelectorAll('tr.classRow').length ?? 0;
      const viewName = cartVisible ? 'In Cart' : 'Class Search';
      const details = groupCount === 0 ? viewName : viewName + ' · ' + groupCount
        + (groupCount === 1 ? ' course' : ' courses') + (rowCount ? ' · ' + rowCount + (rowCount === 1 ? ' section' : ' sections') : '');
      if (status.textContent !== details) status.textContent = details;
    },
  };
}

export function mountYesAppearance(): void {
  const root = document.documentElement;
  const registrationRoute = /^\/more\/SearchClasses(?:!|\.)/i.test(location.pathname);
  const catalogRoute = /^\/more\/SearchCourses(?:!|\.)/i.test(location.pathname);
  const swapRoute = /^\/more\/SwapEnrollment(?:!|\.)/i.test(location.pathname);
  const scheduleRoute = /^\/more\/(?:View|Student|Class)?Schedule(?:!|\.)/i.test(location.pathname);
  let startupTimeout: number | undefined;
  if (document.readyState === 'loading' && (registrationRoute || catalogRoute || swapRoute || scheduleRoute)) {
    root.setAttribute('data-dore-appearance-pending', '');
    startupTimeout = window.setTimeout(revealPage, 3000);
  }

  function revealPage() {
    window.clearTimeout(startupTimeout);
    root.removeAttribute('data-dore-appearance-pending');
  }

  let workspaceView: ReturnType<typeof createWorkspace> | undefined;
  let pendingFrame: number | undefined;
  let currentHost: HTMLElement | undefined;
  let currentMenuLink: HTMLAnchorElement | undefined;
  let redesign: ReturnType<typeof createRedesign> | undefined;
  let styledSubmit: HTMLElement | undefined;

  function styleCartSubmit() {
    const cart = root.dataset.doreLook && !document.getElementById('swapClassDialog')
      ? document.querySelector<HTMLElement>(CART) : null;
    const submit = cart ? findSubmit(cart) ?? findSubmit(cart, { includeDisabled: true }) : undefined;
    if (styledSubmit === submit) return;
    styledSubmit?.removeAttribute('data-dore-cart-submit');
    submit?.setAttribute('data-dore-cart-submit', '');
    styledSubmit = submit;
  }

  function refreshWorkspace(): void {
    pendingFrame = undefined;
    if (root.dataset.doreLook === 'redesign') {
      redesign ??= createRedesign();
      redesign.refresh();
      styleCartSubmit();
      return;
    }
    styleCartSubmit();
    if (root.dataset.doreLook !== 'minimal') return;
    refreshMinimalEnrollment();
    const view = document.querySelector(SEARCH) ?? document.querySelector(CART);
    const host = view && (view.closest<HTMLElement>('#content')
      ?? document.querySelector<HTMLElement>(YES_CONFIG.resultsContainer)?.parentElement
      ?? document.querySelector<HTMLElement>(CART)?.parentElement);
    if (!host) return;
    if (currentHost !== host) {
      currentHost?.removeAttribute('data-dore-workspace');
      host.dataset.doreWorkspace = '';
      currentHost = host;
    }
    workspaceView ??= createWorkspace();
    if (workspaceView.workspace.parentElement !== host) host.prepend(workspaceView.workspace);
    workspaceView.refresh();

    const advancedForm = host.querySelector('#advancedSearchForm');
    if (advancedForm && !advancedForm.querySelector('.dore-advanced-title')) {
      const heading = document.createElement('h2');
      heading.className = 'dore-advanced-title';
      heading.textContent = 'Advanced Search';
      advancedForm.prepend(heading);
    }
    const logo = document.querySelector<HTMLImageElement>('#header #logo img');
    if (logo && !logo.hasAttribute('alt')) logo.alt = 'Vanderbilt University';
  }

  const observer = new MutationObserver(() => {
    pendingFrame ??= requestAnimationFrame(refreshWorkspace);
  });

  let previousTokens: ReturnType<typeof paletteTokens> | undefined;

  function applyTheme(appearance: YesAppearance) {
    const { look, palette, colors } = appearance;
    const customPalette = usesCustomPalette(appearance);
    if (look === 'original') delete root.dataset.doreLook;
    else root.dataset.doreLook = look;

    const registrationPage = registrationRoute || Boolean(document.querySelector(SEARCH + ', ' + CART));
    const catalogPage = catalogRoute || Boolean(document.getElementById('searchCoursesInput'));
    const swapPage = swapRoute || Boolean(document.getElementById('swapClassDialog'));
    const schedulePage = scheduleRoute || Boolean(document.getElementById('scheduleCarousel'));
    const themed = ((catalogPage || schedulePage) && (look !== 'original' || customPalette || palette !== 'yes'))
      || (swapPage && (look === 'redesign' || customPalette || palette !== 'yes'))
      || (registrationPage && (palette !== 'yes' || look !== 'original' || customPalette));
    const menu = look === 'original' ? null : document.querySelector(MENU);
    const tokens = customPalette && (themed || menu) ? paletteTokens(colors ?? YES_PALETTES[palette]) : undefined;
    if (tokens) {
      for (const [name, value] of Object.entries(tokens)) root.style.setProperty(name, value);
      root.dataset.doreCustomPalette = tokens['--dore-scheme'];
    } else if (previousTokens) {
      for (const name of Object.keys(previousTokens)) root.style.removeProperty(name);
      delete root.dataset.doreCustomPalette;
    }
    previousTokens = tokens;
    if (menu || themed) root.dataset.dorePalette = palette;
    else delete root.dataset.dorePalette;
    root.toggleAttribute('data-dore-theme', themed);
    return menu;
  }

  function apply(appearance: YesAppearance): void {
    const { look } = appearance;
    const menu = applyTheme(appearance);

    currentMenuLink?.removeAttribute('aria-current');
    currentMenuLink = undefined;
    const activeLink = [...(menu?.querySelectorAll<HTMLAnchorElement>(':scope > .bd > ul > li:not(.dore-redesign-brand) > a[href]') ?? [])]
      .find((link) => link.origin === location.origin && pageAction(link.pathname) === pageAction(location.pathname));
    if (activeLink && !activeLink.hasAttribute('aria-current')) {
      activeLink.setAttribute('aria-current', 'page');
      currentMenuLink = activeLink;
    }

    observer.disconnect();
    if (pendingFrame !== undefined) cancelAnimationFrame(pendingFrame);
    pendingFrame = undefined;
    if (look !== 'redesign') redesign?.remove();
    if (look !== 'minimal') {
      removeMinimalEnrollment();
      currentHost?.removeAttribute('data-dore-workspace');
      currentHost = undefined;
      workspaceView?.workspace.remove();
    }
    if (look === 'original') styleCartSubmit();
    else {
      refreshWorkspace();
      observer.observe(document.body, {
        subtree: true,
        childList: true,
        characterData: true,
        attributes: true,
        attributeFilter: ['hidden', 'style', 'title', 'alt', 'src'],
      });
    }
  }

  let appearance: YesAppearance | undefined;
  function render() {
    if (!appearance) return;
    try {
      apply(appearance);
    } finally {
      revealPage();
    }
  }

  function receive(stored: unknown) {
    appearance = readYesAppearance(stored);
    if (document.readyState === 'loading') {
      applyTheme(appearance);
      if (appearance.look === 'original') revealPage();
    } else render();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', render, { once: true });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && YES_APPEARANCE_KEY in changes) receive(changes[YES_APPEARANCE_KEY].newValue);
  });
  void chrome.storage.local.get(YES_APPEARANCE_KEY).then(
    (stored) => { if (!appearance) receive(stored[YES_APPEARANCE_KEY]); },
    revealPage,
  );
}

