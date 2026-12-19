import { activateYesControl } from './yes-control';
import { CART_ACTIONS, REGISTRATION_DOCUMENT, REGISTRATION_OPEN_CART, SHOW_ENROLLMENT_KEY, SUBMISSION_GRACE_MS, anchorStatus, cartMatches, centralDateTime } from '../shared/registration';
import type { CartAction, CartSection, CartSnapshot, RegistrationMessage, RegistrationOutcome, RegistrationPlan } from '../shared/registration';
import { REGISTRATION_STYLES } from './badge';
import { readSectionText } from './yes-selectors';
import { CHART_APPLY_SCHEDULE, CHART_READ_CART } from '../shared/planning';
import type { ChartApplyResponse, ChartCartResponse, ChartSelection } from '../shared/planning';
import { extractInstructorName, readMeetings, YES_CONFIG } from './yes-selectors';

const CART_SELECTOR = '#StudentCartList_div';
const TERM_SELECTOR = '#selectedTermCodeHidden';
const CONTROL_SELECTOR = 'button, a, [role="button"], [role="menuitem"], input[type="submit"], input[type="button"]';

interface CartRow extends CartSection {
  firstCell: HTMLTableCellElement;
  row: HTMLTableRowElement;
  sectionNumber: string;
}

function label(element: Element): string {
  if (element instanceof HTMLInputElement) return element.value.trim();
  return (element.textContent ?? '').replace(/\s+/g, ' ').trim();
}

function visible(element: HTMLElement): boolean {
  return element.getClientRects().length > 0 && getComputedStyle(element).visibility === 'visible';
}

function enabled(element: HTMLElement): boolean {
  return visible(element) && !element.matches(':disabled, [aria-disabled="true"]');
}

function courseForRow(row: HTMLTableRowElement): string | undefined {
  const courseCode = /^[A-Z][A-Z0-9&-]*\s+\d{3,5}[A-Z]?\b/i;
  // Each course header precedes its section rows. Some section cells reuse
  // classAbbreviation for the section number, so require a full course code.
  for (let sibling: Element | null = row; sibling; sibling = sibling.previousElementSibling) {
    const headings = sibling.querySelectorAll('.classAbbreviation, td.classHeader, td.left');
    for (const heading of headings) {
      const spans = [...heading.querySelectorAll(':scope > span')].slice(0, 2).map(label);
      const match = (label(heading).match(courseCode) ?? spans.join(' ').match(courseCode))?.[0];
      if (match) return match.toUpperCase().replace(/\s+/g, ' ');
    }
  }
}

function readCart(): { root: HTMLElement; snapshot: CartSnapshot; rows: CartRow[] } | null {
  const root = document.querySelector<HTMLElement>(CART_SELECTOR);
  const term = document.querySelector<HTMLInputElement>(TERM_SELECTOR)?.value
    || document.querySelector<HTMLSelectElement>('#selectedTerm')?.value;
  if (!root || !visible(root) || !term) return null;
  const rows: CartRow[] = [];
  for (const row of root.querySelectorAll<HTMLTableRowElement>('tr.classRow, tr:has(td.classSection), tr:has(.classSelection)')) {
    if (!visible(row)) continue;
    const course = courseForRow(row);
    const section = row.querySelector<HTMLTableCellElement>('td.classSection, td[id^="classNumber_"]');
    const classNumber = row.querySelector<HTMLInputElement>('input[name$=".classNumber"]')?.value?.trim()
      || section?.id.match(/^classNumber_(\d+)$/)?.[1];
    const sectionNumber = readSectionText(section);
    const firstCell = row.querySelector('.classSelection')?.closest('td') ?? row.cells[0];
    if (!firstCell || (!classNumber && (!course || !sectionNumber))) return null;
    const id = classNumber || course + '/' + sectionNumber;
    const caption = [course || 'Class ' + id, sectionNumber && ('Section ' + sectionNumber)]
      .filter(Boolean).join(' · ');
    rows.push({ id, label: caption, firstCell, row, sectionNumber: sectionNumber ?? '', ...(course ? { course } : {}) });
  }
  rows.sort((a, b) => a.id.localeCompare(b.id));
  if (new Set(rows.map(({ id }) => id)).size !== rows.length) return null;
  return { root, rows, snapshot: { term, sections: rows.map(({ id, label, course }) => ({ id, label, ...(course ? { course } : {}) })) } };
}

const CONTROL_WAIT_MS = 3000;
const CANCELABLE = ['armed', 'opening', 'selecting'];
const documentKey = crypto.randomUUID();

function readHours(id: string): number | null {
  const text = document.getElementById(id)?.textContent?.match(/\d+(?:\.\d+)?/);
  return text ? Number(text[0]) : null;
}

function cartWarnings(cart: CartSnapshot): string {
  const courses = cart.sections.flatMap(({ course }) => course ? [course] : []);
  const duplicate = new Set(courses).size !== courses.length;
  const enrolled = readHours('enrolledHours');
  const saved = readHours('savedHours');
  const overLimit = enrolled !== null && saved !== null && enrolled + saved > 18;
  return [
    duplicate ? 'The cart contains multiple sections of a course. Review which one to enroll in.' : '',
    overLimit ? 'Enrolled and saved hours exceed 18. Check your credit limit in YES.' : '',
  ].filter(Boolean).join(' ');
}

async function waitForControl<T>(read: () => T | null | undefined | false, duration = CONTROL_WAIT_MS): Promise<T | undefined> {
  const deadline = performance.now() + duration;
  do {
    const control = read();
    if (control) return control;
    await new Promise<void>((resolve) => setTimeout(resolve, 50));
  } while (performance.now() < deadline);
}

function openEnrollmentMenu(trigger: HTMLElement): void {
  if (!trigger.closest('.yui-menu-button')) {
    activateYesControl(trigger);
    return;
  }

  // YES's YUI menu button opens on a left-button press, not a click event.
  const bounds = trigger.getBoundingClientRect();
  const pointer = {
    bubbles: true, cancelable: true, view: window, button: 0,
    clientX: bounds.left + bounds.width / 2, clientY: bounds.top + bounds.height / 2,
  };
  trigger.dispatchEvent(new MouseEvent('mousedown', { ...pointer, buttons: 1 }));
  trigger.dispatchEvent(new MouseEvent('mouseup', { ...pointer, buttons: 0 }));
}

type ChoiceFailure = 'menu unavailable' | 'choice unavailable' | 'selection unconfirmed';

function nativeOption(row: CartRow, choice: CartAction): (() => Promise<ChoiceFailure | null>) | null {
  const selects = [...row.firstCell.querySelectorAll('select')].filter((select) => enabled(select)
    && CART_ACTIONS.every((action) => [...select.options].some((option) => label(option).toLowerCase() === action.toLowerCase())));
  if (selects.length === 1) {
    const select = selects[0];
    const option = [...select.options].find((item) => !item.disabled && label(item).toLowerCase() === choice.toLowerCase());
    if (!option) return null;
    return async () => {
      if (!enabled(select)) return 'menu unavailable';
      select.value = option.value;
      select.dispatchEvent(new Event('change', { bubbles: true }));
      return select.value === option.value ? null : 'selection unconfirmed';
    };
  }

  function options(scope: ParentNode): HTMLElement[] | null {
    const controls = [...scope.querySelectorAll<HTMLElement>(CONTROL_SELECTOR)];
    const items = CART_ACTIONS.map((action) => {
      const matches = controls.filter((control) => label(control).toLowerCase() === action.toLowerCase());
      return matches.filter((control) => !matches.some((other) => other !== control && control.contains(other)));
    });
    return items.every((matched) => matched.length === 1) ? items.map(([control]) => control) : null;
  }

  const triggerControls = [...row.firstCell.querySelectorAll<HTMLElement>('button, a, [role="button"], input[type="button"]')];
  const triggerOptions = options(row.firstCell) ?? [];
  const candidates = triggerControls.filter((control) => enabled(control)
    && !triggerOptions.some((option) => option === control || control.contains(option) || option.contains(control))
    && !control.closest('[role="menu"], .yuimenu'));
  const menuButtons = candidates.filter((control) => control.closest('.yui-menu-button')
    || control.matches('[aria-haspopup="true"], [aria-haspopup="menu"], [aria-controls], [aria-owns]'));
  const triggers = menuButtons.length ? menuButtons : candidates;
  if (triggers.length !== 1) return null;
  const trigger = triggers[0];
  return async () => {
    if (!enabled(trigger)) return 'menu unavailable';
    const index = CART_ACTIONS.indexOf(choice);
    const ownedOption = () => {
      const id = trigger.getAttribute('aria-controls') || trigger.getAttribute('aria-owns');
      const controlled = id && document.getElementById(id);
      const option = options(row.firstCell)?.[index]
        ?? (controlled ? options(controlled)?.[index] : undefined);
      return option && enabled(option) ? option : undefined;
    };

    let option = ownedOption();
    if (!option) {
      const openMenus = new Set([...document.querySelectorAll<HTMLElement>('[role="menu"], .yuimenu')].filter(visible));
      openEnrollmentMenu(trigger);
      option = await waitForControl(() => {
        const owned = ownedOption();
        if (owned) return owned;
        const candidates = [...document.querySelectorAll<HTMLElement>('[role="menu"], .yuimenu')]
          .filter((menu) => !openMenus.has(menu) && visible(menu))
          .map((menu) => options(menu)?.[index])
          .filter((item): item is HTMLElement => Boolean(item && enabled(item)));
        return candidates.length === 1 ? candidates[0] : undefined;
      });
    }
    if (!option) return 'choice unavailable';
    const item = option.closest('[role="menuitem"], .yuimenuitem');
    activateYesControl(option);
    const confirmed = await waitForControl(() => !option.isConnected || !visible(option)
      || option.getAttribute('aria-checked') === 'true'
      || item?.matches('.yui-button-selectedmenuitem, [aria-checked="true"]'));
    return confirmed ? null : 'selection unconfirmed';
  };
}

export function findSubmit(root: HTMLElement, { includeDisabled = false } = {}): HTMLElement | undefined {
  const isSubmit = (control: HTMLElement) =>
    (includeDisabled ? visible(control) : enabled(control)) && /^submit$/i.test(label(control));
  const submitControls = (scope: ParentNode) => [...scope.querySelectorAll<HTMLElement>(CONTROL_SELECTOR)].filter(isSubmit);
  const inside = submitControls(root);
  if (inside.length > 0) return inside.length === 1 ? inside[0] : undefined;

  const form = root.closest('form');
  if (form) {
    const controls = submitControls(form);
    return controls.length === 1 ? controls[0] : undefined;
  }

  // Some YES cart layouts place the button in the footer following the cart.
  const footer = root.nextElementSibling;
  if (!(footer instanceof HTMLElement) || footer.matches('form') || footer.querySelector('form')) return;
  if (footer.matches(CONTROL_SELECTOR) && isSubmit(footer)) return footer;
  const controls = submitControls(footer);
  return controls.length === 1 ? controls[0] : undefined;
}

export function readCartSelection(row: HTMLTableRowElement): CartAction | null {
  const cell = row.querySelector('.classSelection')?.closest('td') ?? row.cells[0];
  if (!cell) return null;
  for (const select of cell.querySelectorAll('select')) {
    const selected = select.selectedOptions[0]?.textContent?.trim();
    const action = CART_ACTIONS.find((choice) => selected?.toLowerCase() === choice.toLowerCase());
    if (action) return action;
  }

  const trigger = cell.querySelector('.enrollmentMenuDiv button, .enrollmentButton button');
  const text = trigger?.textContent?.replace(/[\s\u00a0\u25bc]/g, '').toUpperCase();
  if (text === 'E') return 'Enroll';
  if (text === 'W') return 'Waitlist If Full';
  return trigger && !text ? 'Do Not Enroll' : null;
}

export async function setCartSelection(row: HTMLTableRowElement, choice: CartAction): Promise<boolean> {
  const firstCell = row.querySelector('.classSelection')?.closest('td') ?? row.cells[0];
  if (!firstCell) return false;
  const apply = nativeOption({ id: '', label: '', firstCell, row, sectionNumber: '' }, choice);
  return Boolean(apply && await apply() === null && readCartSelection(row) === choice);
}

const CART_NAV_LABEL = /^in\s+cart(?:\s*[:·-]?\s*\(?\s*\d+(?:\.\d+)?(?:\s*(?:hrs?\.?|hours?))?\s*\)?)?$/i;
const CART_NAV_CONTROLS = 'a, button, [role="button"], [role="tab"], input[type="button"], [onclick], [tabindex="0"]';

export function cartNavigation(): HTMLElement | undefined {
  const hours = document.getElementById('savedHours');
  const hoursOwner = hours?.closest<HTMLElement>(CART_NAV_CONTROLS);
  if (hoursOwner && enabled(hoursOwner) && CART_NAV_LABEL.test(label(hoursOwner))) return hoursOwner;

  const named = [...document.querySelectorAll<HTMLElement>(CART_NAV_CONTROLS)].filter((control) =>
    enabled(control) && [label(control), control.getAttribute('aria-label'), control.title]
      .some((name) => name && CART_NAV_LABEL.test(name)));
  const outer = named.filter((control) => !named.some((candidate) => candidate !== control && candidate.contains(control)));
  if (outer.length === 1) return outer[0];

  // YES can render the summary as a table cell with a delegated click handler.
  // Find the cell by its cart-hours span and require the visible In Cart label.
  for (let region = hours?.parentElement; region && region !== document.body; region = region.parentElement) {
    const caption = label(region);
    if (!CART_NAV_LABEL.test(caption)) continue;
    if (enabled(region)) return region;
  }
}

export function openCart(): boolean {
  const control = cartNavigation();
  if (!control) return false;
  activateYesControl(control);
  return true;
}

async function readChartCart(open: boolean): Promise<ChartCartResponse> {
  const loadedCart = () => {
    const cart = readCart();
    return cart && (cart.rows.length || readHours('savedHours') === 0) ? cart : null;
  };
  let cart = loadedCart();
  if (!cart && open) {
    openCart();
    cart = await waitForControl(loadedCart, 6000) ?? null;
  }
  if (!cart) return { error: 'Open In Cart in your signed-in YES tab, then load it in Chart.' };
  const term = cart.snapshot.term;
  const termLabel = [...(document.querySelector<HTMLSelectElement>('#selectedTerm')?.options ?? [])]
    .find((option) => option.value === term)?.textContent?.trim();
  return {
    cart: {
      document: documentKey,
      snapshot: cart.snapshot,
      catalog: {
        term,
        label: termLabel || term,
        sections: cart.rows.flatMap(({ id, course, row, sectionNumber }) => {
          if (!course || !sectionNumber) return [];
          const instructor = row.querySelector(YES_CONFIG.instructorCell);
          return [{
            id, course, section: sectionNumber,
            title: row.closest('table.classTable')?.querySelector('.classDescription')?.textContent?.trim() ?? '',
            type: row.querySelector('.classType')?.textContent?.trim() ?? '',
            instructor: (instructor && extractInstructorName(instructor)) ?? '',
            meetings: readMeetings(row),
          }];
        }),
      },
    },
  };
}

function removeControl(row: CartRow): HTMLElement | undefined {
  const controls = [...row.row.querySelectorAll<HTMLElement>(CONTROL_SELECTOR)].filter((control) =>
    enabled(control) && [control.title, control.getAttribute('aria-label'), label(control)]
      .some((text) => text && /^remove (?:(?:this )?class from )?(?:your |the )?cart$/i.test(text.trim())));
  return controls.length === 1 ? controls[0] : undefined;
}

async function applyChartSchedule({ document, snapshot, keep }: ChartSelection): Promise<ChartApplyResponse> {
  const live = readCart();
  const kept = new Set(keep);
  if (document !== documentKey || !live || !cartMatches(live.snapshot, snapshot) || !kept.size
    || keep.length !== kept.size || keep.some((id) => !live.rows.some((row) => row.id === id))) {
    return { removed: 0, error: 'The YES cart changed. Load it again before applying a schedule.' };
  }

  const toRemove = live.rows.filter((row) => !kept.has(row.id));
  const unavailable = toRemove.find((row) => !removeControl(row));
  if (unavailable) return { removed: 0, error: 'YES did not show a Remove from Cart control for ' + unavailable.label + '.' };

  let expected = live.snapshot;
  let removed = 0;
  for (const row of toRemove) {
    const current = readCart();
    const currentRow = current && cartMatches(current.snapshot, expected) && current.rows.find(({ id }) => id === row.id);
    const control = currentRow && removeControl(currentRow);
    if (!control) return { removed, error: 'The YES cart changed while applying the schedule. Review it in YES.' };

    expected = { ...expected, sections: expected.sections.filter(({ id }) => id !== row.id) };
    activateYesControl(control);
    const confirmed = await waitForControl(() => {
      const updated = readCart();
      return updated && cartMatches(updated.snapshot, expected);
    }, 6000);
    if (!confirmed) {
      return { removed, error: 'Could not verify removal of ' + row.label + '. Review the cart in YES.' };
    }
    removed++;
  }
  return { removed };
}

function message(request: RegistrationMessage): Promise<{ plan?: RegistrationPlan; error?: string }> {
  return chrome.runtime.sendMessage(request);
}

async function applyChoices(plan: RegistrationPlan): Promise<void> {
  const report = (result: string, outcome: RegistrationOutcome = 'failed') => void message({
    type: 'REGISTRATION_RESULT', id: plan.id, document: documentKey, result, outcome,
  }).catch(() => {});
  const matchingCart = () => {
    const cart = readCart();
    return cart && cartMatches(cart.snapshot, plan.cart) ? cart : null;
  };

  for (const [index, choice] of plan.choices.entries()) {
    const { plan: current } = await message({ type: 'REGISTRATION_STATE' });
    if (current?.id !== plan.id || current.stage !== 'selecting') return;
    const cart = matchingCart();
    if (!cart) {
      report('The term or cart changed while setting choices. Review it in YES.');
      return;
    }
    const row = cart.rows[index];
    const choose = nativeOption(row, choice);
    const failure = choose ? await choose() : 'menu unavailable';
    if (failure) {
      report('Stopped at ' + row.label + '. Could not apply “' + choice + '” in YES (' + failure
        + '). The cart was not submitted.');
      return;
    }
  }

  const submit = await waitForControl(() => {
    const cart = matchingCart();
    return cart ? findSubmit(cart.root) : undefined;
  });
  const finalCart = matchingCart();
  if (!submit || !finalCart) {
    report('The native Submit button was unavailable after setting choices. Review the cart in YES.');
    return;
  }
  const grant = await message({
    type: 'REGISTRATION_SUBMIT', id: plan.id, cart: finalCart.snapshot, document: documentKey,
  });
  if (grant.plan?.stage !== 'submitting') return;

  const live = matchingCart();
  if (!live || findSubmit(live.root) !== submit || Date.now() < plan.when
    || Date.now() > plan.when + SUBMISSION_GRACE_MS) {
    report('Cart verification changed before submission. Check YES.');
    return;
  }
  const hoursBefore = { enrolled: readHours('enrolledHours'), waiting: readHours('waitingHours') };

  const selected = plan.cart.sections.filter((_, index) => plan.choices[index] !== 'Do Not Enroll');
  const beforeAlerts = new Set([...document.querySelectorAll('[role="alert"]')].map(label));
  const compareCart = () => {
    const latest = readCart();
    const empty = !latest && document.querySelector<HTMLInputElement>(TERM_SELECTOR)?.value === plan.cart.term
      && readHours('savedHours') === 0;
    if (!empty && latest?.snapshot.term !== plan.cart.term) return;
    const remainingIds = new Set(latest?.snapshot.sections.map(({ id }) => id) ?? []);
    const leftCart = selected.filter(({ id }) => !remainingIds.has(id)).map((section) => section.label);
    const stillInCart = selected.filter(({ id }) => remainingIds.has(id)).map((section) => section.label);
    return { leftCart, stillInCart };
  };
  activateYesControl(submit);
  setTimeout(() => {
    const comparison = compareCart();
    const alert = [...document.querySelectorAll<HTMLElement>('[role="alert"]')]
      .filter(visible).map(label).find((text) => text && !beforeAlerts.has(text));
    const enrolled = readHours('enrolledHours');
    const waiting = readHours('waitingHours');
    const enrolledIncreased = hoursBefore.enrolled !== null && enrolled !== null && enrolled > hoursBefore.enrolled;
    const waitlistIncreased = hoursBefore.waiting !== null && waiting !== null && waiting > hoursBefore.waiting;
    const hoursChanged = enrolledIncreased || waitlistIncreased;
    const allLeftCart = comparison?.leftCart.length === selected.length;
    const waitingKnownUnchanged = waiting !== null && hoursBefore.waiting === waiting;
    const allEnrollOnly = plan.choices.every((choice) => choice !== 'Waitlist If Full');
    let outcome: RegistrationOutcome = 'review';
    if (allLeftCart && enrolledIncreased && !waitlistIncreased && (waitingKnownUnchanged || allEnrollOnly)) {
      outcome = 'enrolled';
    } else if (allLeftCart && waitlistIncreased && hoursBefore.enrolled !== null && enrolled === hoursBefore.enrolled) {
      outcome = 'waitlisted';
    } else if (comparison?.stillInCart.length === selected.length && !hoursChanged && alert
      && /\b(full|error|unable|failed|not enrolled|could not)\b/i.test(alert)) {
      outcome = 'failed';
    }
    const details = [
      !comparison && hoursChanged ? 'YES shows an increase in enrolled or waitlisted hours.' : '',
      comparison?.leftCart.length ? 'Left cart: ' + comparison.leftCart.join(', ') + '.' : '',
      comparison?.stillInCart.length ? 'Still in cart: ' + comparison.stillInCart.join(', ') + '.' : '',
      alert ? 'YES says: ' + alert.slice(0, 160) : '',
    ].filter(Boolean);
    const summary = outcome === 'enrolled' ? 'YES shows enrolled hours increased.'
      : outcome === 'waitlisted' ? 'YES shows waitlisted hours increased.'
        : 'Submitted once in YES. Confirm the result in YES.';
    report([summary, ...details].join(' '), outcome);
  }, 8000);
}

export function mountEnrollment(): void {
  chrome.runtime.onMessage.addListener((request, sender, reply) => {
    if (request?.type === REGISTRATION_DOCUMENT) reply(documentKey);
    if (request?.type === REGISTRATION_OPEN_CART) {
      const cart = readCart();
      if (cart) cart.root.scrollIntoView({ block: 'start' });
      else openCart();
    }
    if (request?.type === CHART_READ_CART && sender.url?.split('#')[0] === chrome.runtime.getURL('planner.html')) {
      void readChartCart(request.open === true).then(reply, () => reply({ error: 'Could not read the YES cart.' }));
      return true;
    }
    if (request?.type === CHART_APPLY_SCHEDULE && sender.id === chrome.runtime.id && !sender.tab) {
      void applyChartSchedule(request.selection).then(reply, () => reply({ error: 'Check the cart in YES.' }));
      return true;
    }
    return false;
  });
  const shell = document.createElement('section');
  shell.className = 'rmp-registration';
  shell.hidden = true;
  shell.setAttribute('aria-label', 'VandyCourse Anchor');
  const launcher = document.createElement('button');
  launcher.type = 'button';
  launcher.className = 'rmp-reg-launcher';
  launcher.textContent = 'Anchor';
  launcher.setAttribute('aria-controls', 'vandycourse-enrollment-panel');
  const panel = document.createElement('div');
  panel.id = 'vandycourse-enrollment-panel';
  panel.className = 'rmp-reg-panel';
  const header = document.createElement('header');
  header.className = 'rmp-reg-header';
  const collapse = document.createElement('button');
  collapse.type = 'button';
  collapse.textContent = 'Hide';
  collapse.setAttribute('aria-label', 'Hide Anchor');
  const heading = document.createElement('h2');
  heading.textContent = 'Anchor';
  const artwork = document.createElement('div');
  artwork.className = 'rmp-reg-icon-well';
  const icon = document.createElement('img');
  icon.src = chrome.runtime.getURL('icons/anchor.png');
  icon.alt = '';
  icon.width = 56;
  icon.height = 56;
  artwork.append(icon);
  header.append(heading, collapse, artwork);
  const form = document.createElement('form');
  const fields = document.createElement('div');
  fields.className = 'rmp-reg-fields';
  const timeLabel = document.createElement('label');
  timeLabel.textContent = 'Enrollment date and time (Central)';
  const time = document.createElement('input');
  time.type = 'datetime-local';
  time.required = true;
  timeLabel.append(time);
  const classes = document.createElement('div');
  classes.className = 'rmp-reg-classes';
  const arm = document.createElement('button');
  arm.textContent = 'Drop Anchor';
  arm.type = 'submit';
  const enrollNow = document.createElement('button');
  enrollNow.textContent = 'Enroll now';
  enrollNow.type = 'button';
  const cancel = document.createElement('button');
  cancel.textContent = 'Cancel';
  cancel.type = 'button';
  const retry = document.createElement('button');
  retry.type = 'button';
  retry.textContent = 'Review cart';
  retry.hidden = true;
  const check = document.createElement('button');
  check.textContent = 'Check cart';
  check.type = 'button';
  const status = document.createElement('p');
  status.setAttribute('role', 'status');
  status.className = 'rmp-reg-status';
  const warnings = document.createElement('p');
  warnings.className = 'rmp-reg-warning';
  warnings.hidden = true;
  const actions = document.createElement('div');
  actions.className = 'rmp-reg-actions';
  actions.append(arm, enrollNow, check, cancel, retry);
  fields.append(classes, timeLabel);
  form.append(status, warnings, fields, actions);
  panel.append(header, form);
  shell.append(launcher, panel);
  const host = document.createElement('div');
  host.id = 'vandycourse-enrollment';
  const shadow = host.attachShadow({ mode: 'open' });
  const style = document.createElement('style');
  style.textContent = REGISTRATION_STYLES;
  shadow.append(style, shell);
  document.body.append(host);

  let yesTitle = document.title;
  let enrollmentTitle: string | undefined;
  let selections: HTMLSelectElement[] = [];
  let snapshot: CartSnapshot | null = null;
  let cartNavigationPlan = '';
  let cartClickAt = -Infinity;
  let cartClicks = 0;
  let launcherEnabled = true;
  let expanded = sessionStorage.getItem('vandycourse.enrollment.open') === 'true';
  function syncPanel() {
    launcher.setAttribute('aria-expanded', String(expanded));
    launcher.hidden = expanded;
    panel.hidden = !expanded;
  }
  function setExpanded(open: boolean) {
    expanded = open;
    sessionStorage.setItem('vandycourse.enrollment.open', String(open));
    syncPanel();
    (open ? collapse : launcher).focus();
  }
  launcher.addEventListener('click', () => setExpanded(true));
  collapse.addEventListener('click', () => setExpanded(false));
  panel.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') setExpanded(false);
  });
  syncPanel();
  void chrome.storage.local.get(SHOW_ENROLLMENT_KEY).then((values) => {
    launcherEnabled = values[SHOW_ENROLLMENT_KEY] !== false;
    void refresh();
  }).catch(() => {});
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !(SHOW_ENROLLMENT_KEY in changes)) return;
    launcherEnabled = changes[SHOW_ENROLLMENT_KEY].newValue !== false;
    void refresh();
  });
  let activePlan: RegistrationPlan | undefined;
  let restoredPlan = '';
  let reviewedResult = '';
  let busy = false;
  let starting = false;
  let error = '';

  function processEnrollment(plan: RegistrationPlan): void {
    void applyChoices(plan).catch(() => {
      void message({
        type: 'REGISTRATION_RESULT', id: plan.id, document: documentKey,
        result: 'YES stopped responding while processing the cart. Check your enrollment status in YES.',
      }).catch(() => {});
    });
  }

  function updateCart(): void {
    const current = readCart()?.snapshot ?? null;
    if (!current && !snapshot) return;
    if (current && snapshot && cartMatches(current, snapshot)) return;
    const chosen = new Map(snapshot?.sections.map((section, i) => [section.id, selections[i].value]));
    snapshot = current;
    classes.replaceChildren();
    selections = (current?.sections ?? []).map((section) => {
      const rowLabel = document.createElement('label');
      const name = document.createElement('span');
      name.className = 'rmp-reg-class-name';
      name.textContent = section.label;
      const select = document.createElement('select');
      select.append(
        new Option('Do not enroll', 'Do Not Enroll'),
        new Option('Enroll or waitlist', 'Waitlist If Full'),
        new Option('Enroll only', 'Enroll'),
      );
      select.value = chosen.get(section.id) ?? CART_ACTIONS[0];
      rowLabel.append(name, select);
      classes.append(rowLabel);
      return select;
    });
  }

  async function refresh(): Promise<void> {
    if (busy) return;
    busy = true;
    try {
      updateCart();
      const onRegistrationPage = Boolean(snapshot || activePlan || document.querySelector(
        '#savedHours, #selectedTermCodeHidden, #searchClassSectionsInput',
      ) || cartNavigation());
      if (!onRegistrationPage) {
        shell.hidden = true;
        return;
      }
      const result = await message({ type: 'REGISTRATION_STATE' });
      activePlan = result.plan;
      if (activePlan && activePlan.id !== restoredPlan && snapshot && cartMatches(snapshot, activePlan.cart)) {
        selections.forEach((select, index) => { select.value = activePlan!.choices[index]; });
        restoredPlan = activePlan.id;
      }
      shell.hidden = !launcherEnabled;
      const stage = activePlan?.stage;
      const inProgress = Boolean(stage && stage !== 'finished');
      const resultVisible = stage === 'finished' && activePlan?.outcome !== 'cancelled'
        && activePlan?.id !== reviewedResult;
      const phase = resultVisible ? activePlan?.outcome ?? 'review' : stage === 'finished' ? 'idle' : stage ?? 'idle';
      panel.dataset.phase = phase;
      arm.textContent = anchorStatus(inProgress || resultVisible ? activePlan : undefined);
      time.disabled = inProgress;
      selections.forEach((select) => { select.disabled = inProgress; });
      arm.disabled = starting || inProgress || resultVisible || !snapshot?.sections.length;
      arm.hidden = !inProgress && !resultVisible && !snapshot?.sections.length;
      enrollNow.disabled = arm.disabled;
      enrollNow.hidden = arm.hidden || inProgress || resultVisible;
      retry.hidden = !resultVisible || !snapshot?.sections.length;
      fields.hidden = !snapshot?.sections.length || inProgress || resultVisible;
      check.textContent = snapshot ? 'Check cart' : 'Open In Cart';
      cancel.hidden = !stage || !CANCELABLE.includes(stage);
      if (stage === 'opening' && activePlan?.beforeReload && activePlan.beforeReload !== documentKey) {
        if (cartNavigationPlan !== activePlan.id) {
          cartNavigationPlan = activePlan.id;
          cartClickAt = -Infinity;
          cartClicks = 0;
        }
        // Retry only the cart navigation, never the enrollment action.
        if (!snapshot && cartClicks < 2 && performance.now() - cartClickAt > 3500 && openCart()) {
          cartClickAt = performance.now();
          cartClicks++;
        }
        const live = readCart();
        if (live && (live.rows.length > 0 || readHours('savedHours') === 0)) {
          const grant = await message({ type: 'REGISTRATION_READY', cart: live.snapshot, document: documentKey });
          if (grant.plan?.stage === 'selecting') processEnrollment(grant.plan);
        }
      }
      const seconds = activePlan && Math.max(0, Math.ceil((activePlan.when - Date.now()) / 1000));
      const countdown = seconds !== undefined
        ? Math.floor(seconds / 3600) + ':' + String(Math.floor(seconds / 60) % 60).padStart(2, '0')
          + ':' + String(seconds % 60).padStart(2, '0')
        : '';
      if (inProgress) {
        if (document.title !== enrollmentTitle) yesTitle = document.title;
        enrollmentTitle = (stage === 'armed' ? countdown : 'Enrollment') + ' · ' + yesTitle;
        if (document.title !== enrollmentTitle) document.title = enrollmentTitle;
      } else if (document.title === enrollmentTitle) {
        document.title = yesTitle;
        enrollmentTitle = undefined;
      }
      const appointment = activePlan && new Intl.DateTimeFormat('en-US', {
        timeZone: 'America/Chicago', dateStyle: 'short', timeStyle: 'short',
      }).format(activePlan.when);
      const selectedCount = activePlan?.choices.filter((choice) => choice !== 'Do Not Enroll').length ?? 0;
      const text = error || (activePlan && activePlan.id !== reviewedResult ? activePlan.result : undefined) || (stage === 'armed'
        ? countdown + ' remaining. ' + selectedCount + (selectedCount === 1 ? ' section' : ' sections')
          + ' saved for ' + appointment + ' Central time. Keep Chrome and YES open.'
        : stage === 'opening' ? (snapshot ? 'Checking the reviewed cart…' : 'Waiting for In Cart to open. You can also click In Cart in YES.')
          : stage === 'selecting' ? 'Applying your choices in the YES cart…'
          : stage === 'submitting' ? 'Waiting for YES to report the result…'
          : snapshot?.sections.length ? 'Choose your sections. Enroll now submits immediately, or set a Central time and drop anchor.'
            : snapshot ? 'Add a class to your YES cart first.' : 'Open In Cart to review your classes and set a time.');
      const warningText = snapshot ? cartWarnings(snapshot) : '';
      warnings.hidden = !warningText;
      if (warnings.textContent !== warningText) warnings.textContent = warningText;
      if (status.textContent !== text) status.textContent = text;
    } catch {
      if (!shell.hidden) status.textContent = 'Reload YES to reconnect VandyCourse.';
    } finally {
      busy = false;
    }
  }

  retry.addEventListener('click', () => {
    reviewedResult = activePlan?.id ?? '';
    error = '';
    void refresh().then(() => time.focus());
  });

  fields.addEventListener('change', () => {
    error = '';
    void refresh();
  });

  async function startEnrollment(immediate: boolean): Promise<void> {
    if (!snapshot || arm.disabled || starting) return;
    error = '';
    const when = immediate ? Date.now() : centralDateTime(time.value);
    if (when === null) {
      error = 'Choose an unambiguous time in Central time.';
      await refresh();
      return;
    }
    const live = readCart();
    if (!live || !cartMatches(live.snapshot, snapshot)) {
      error = 'The cart changed. Review it again before enrolling.';
      await refresh();
      return;
    }
    const choices = selections.map((select) => select.value as CartAction);
    if (!choices.some((choice) => choice !== 'Do Not Enroll')) {
      error = 'Choose Enroll or waitlist for at least one section.';
      await refresh();
      return;
    }
    const proposed = snapshot.sections.filter((_, index) => choices[index] !== 'Do Not Enroll');
    const courses = proposed.flatMap(({ course }) => course ? [course] : []);
    if (new Set(courses).size !== courses.length) {
      error = 'Select only one section per course.';
      await refresh();
      return;
    }
    if (immediate && (!findSubmit(live.root) || live.rows.some((row, index) => !nativeOption(row, choices[index])))) {
      error = 'YES enrollment controls are unavailable. Check that your enrollment window is open.';
      await refresh();
      return;
    }
    starting = true;
    arm.disabled = enrollNow.disabled = true;
    try {
      const reply = await message(immediate
        ? { type: 'REGISTRATION_NOW', cart: live.snapshot, choices, document: documentKey }
        : { type: 'REGISTRATION_ARM', cart: live.snapshot, when, choices });
      error = reply.error ?? '';
      if (immediate && reply.plan?.stage === 'selecting') processEnrollment(reply.plan);
    } catch {
      error = 'Reload YES to reconnect VandyCourse.';
    } finally {
      starting = false;
      await refresh();
    }
  }
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    void startEnrollment(false);
  });
  enrollNow.addEventListener('click', () => void startEnrollment(true));

  cancel.addEventListener('click', async () => {
    error = '';
    await message({ type: 'REGISTRATION_CANCEL' }).catch(() => {});
    await refresh();
  });
  check.addEventListener('click', () => {
    const cart = readCart();
    if (!cart) {
      error = openCart() ? 'Opening the YES cart…' : 'Use the In Cart control in your signed-in YES tab.';
    } else if (!cart.rows.length) {
      error = 'The YES cart is empty.';
    } else {
      const count = cart.rows.length + (cart.rows.length === 1 ? ' section in the cart. ' : ' sections in the cart. ');
      const controlsAvailable = cart.rows.every((row) => nativeOption(row, 'Enroll'));
      error = count + (findSubmit(cart.root) && controlsAvailable
        ? 'YES enrollment controls are available. Review your choices before enrolling.'
        : 'Check your enrollment window in YES. Submit and the section menus must be available at your appointment.');
    }
    void refresh();
  });
  void refresh();
  setInterval(() => void refresh(), 1000);
}
