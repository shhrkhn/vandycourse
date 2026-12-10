import { mountAppearanceSettings } from './appearance';
import { isPlaceholder } from '../shared/nameNormalize';
import { CATALOG_PREFIX, CHART_READ_CART, DAYS, ENROLLMENT_REMINDER, YES_SEARCH_URL } from '../shared/planning';
import type { Availability, Catalog, ChartApplyResponse, ChartCart, ChartCartResponse, ScheduleRequest, ScheduleResult, Section } from '../shared/planning';
import type { MessageFromSW, MessageToSW } from '../shared/types';

import { SHOW_ENROLLMENT_KEY, anchorStatus, cartMatches } from '../shared/registration';
import type { RegistrationMessage, RegistrationPlan } from '../shared/registration';

const plan = document.querySelector<HTMLFormElement>('#plan')!;
const term = document.querySelector<HTMLSelectElement>('#term')!;
const count = document.querySelector<HTMLInputElement>('#count')!;
const courses = document.querySelector<HTMLElement>('#courses')!;
const windows = document.querySelector<HTMLElement>('#windows')!;
const build = document.querySelector<HTMLButtonElement>('#build')!;
const status = document.querySelector<HTMLElement>('#status')!;
const schedules = document.querySelector<HTMLElement>('#schedules')!;
const loadCart = document.querySelector<HTMLButtonElement>('#load-cart')!;
const useSaved = document.querySelector<HTMLButtonElement>('#use-saved')!;
const cartLoadStatus = document.querySelector<HTMLElement>('#cart-load-status')!;
const applyDialog = document.querySelector<HTMLDialogElement>('#apply-schedule')!;
const cartRemovals = document.querySelector<HTMLElement>('#cart-removals')!;
document.querySelectorAll<HTMLAnchorElement>('[data-yes-link]').forEach((link) => { link.href = YES_SEARCH_URL; });
const featureLinks = document.querySelectorAll<HTMLAnchorElement>('.feature-nav a');
function updateFeatureLocation(): void {
  const feature = location.hash || '#chart';
  for (const link of featureLinks) {
    if (link.hash === feature) link.setAttribute('aria-current', 'location');
    else link.removeAttribute('aria-current');
  }
}
window.addEventListener('hashchange', updateFeatureLocation);
updateFeatureLocation();

let catalogs: Catalog[] = [];
let liveCart: { tabId: number; data: ChartCart } | undefined;
let cartBusy = false;
let revision = 0;

function element<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  return node;
}

const timeInputs = DAYS.map((day, i) => {
  const row = element('div');
  row.className = 'window';
  const label = element('label');
  const enabled = element('input');
  enabled.type = 'checkbox';
  enabled.checked = i < 5;
  label.append(enabled, day);
  const start = element('input');
  const end = element('input');
  for (const [input, boundary, value] of [[start, 'start', '08:00'], [end, 'end', '18:00']] as const) {
    input.type = 'time';
    input.required = true;
    input.setAttribute('aria-label', day + ' ' + boundary);
    input.value = value;
    input.disabled = !enabled.checked;
  }
  enabled.addEventListener('change', () => {
    start.disabled = end.disabled = !enabled.checked;
  });
  row.append(label, start, element('span', 'to'), end);
  windows.append(row);
  return { enabled, start, end };
});

function getSelectedCourses(): Set<string> {
  return new Set([...courses.querySelectorAll<HTMLInputElement>('input:checked')].map((input) => input.value));
}

function selectedCatalog(): Catalog | undefined {
  return liveCart?.data.catalog ?? catalogs.find((catalog) => catalog.term === term.value);
}

function renderCourses(previous: Map<string, boolean>): void {
  courses.replaceChildren();
  const catalog = selectedCatalog();
  build.disabled = cartBusy || !catalog?.sections.length;
  if (liveCart && !catalog?.sections.length) {
    courses.append(element('p', liveCart.data.snapshot.sections.length
      ? 'Chart could not identify the course sections in this cart.' : 'Your YES cart is empty.'));
    return;
  }
  if (!catalog) {
    const empty = element('div');
    empty.className = 'course-empty';
    const title = element('strong', 'No courses saved yet');
    const link = element('a', 'Search courses in YES');
    link.href = YES_SEARCH_URL;
    link.target = '_blank';
    link.rel = 'noopener';
    link.className = 'text-link';
    empty.append(title, link);
    courses.append(empty);
    return;
  }

  const groups = new Map<string, Section[]>();
  for (const section of catalog.sections) {
    const group = groups.get(section.course) ?? [];
    group.push(section);
    groups.set(section.course, group);
  }
  const list = element('div');
  list.className = 'course-list';
  for (const [code, group] of [...groups.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const label = element('label');
    const input = element('input');
    input.type = 'checkbox';
    input.value = code;
    input.checked = previous.get(code) ?? true;
    const info = element('span');
    const timed = group.filter((section) => section.meetings.length).length;
    const sectionsLabel = timed === 1 ? ' timed section' : ' timed sections';
    info.append(element('strong', code), element('span', group[0].title),
      element('small', timed + sectionsLabel));
    label.append(input, info);
    list.append(label);
  }
  courses.append(list);
}

function invalidateResults(): void {
  revision++;
  schedules.replaceChildren();
  status.textContent = '';
}

async function loadCatalogs(): Promise<void> {
  const stored = await chrome.storage.local.get(null);
  if (liveCart || cartBusy) return;
  const current = term.value;
  const previous = new Map([...courses.querySelectorAll<HTMLInputElement>('input')].map((input) => [input.value, input.checked]));
  catalogs = Object.entries(stored)
    .filter(([key]) => key.startsWith(CATALOG_PREFIX))
    .map(([, value]) => value as Catalog)
    .sort((a, b) => b.term.localeCompare(a.term, undefined, { numeric: true }));
  term.replaceChildren(...catalogs.map((catalog) => new Option(catalog.label, catalog.term)));
  if (catalogs.some((catalog) => catalog.term === current)) term.value = current;
  term.disabled = catalogs.length === 0;
  invalidateResults();
  renderCourses(current === term.value ? previous : new Map());
  if (!current && selectedCatalog()) count.value = String(Math.min(4, getSelectedCourses().size));
}

function showCartStatus(text: string): void {
  cartLoadStatus.hidden = !text;
  cartLoadStatus.textContent = text;
}

function setCartBusy(busy: boolean): void {
  cartBusy = busy;
  loadCart.disabled = useSaved.disabled = busy;
  build.disabled = busy || !selectedCatalog()?.sections.length;
  for (const button of schedules.querySelectorAll<HTMLButtonElement>('button')) button.disabled = busy;
}

function showLiveCart(tabId: number, data: ChartCart): void {
  const sameTerm = liveCart?.data.catalog.term === data.catalog.term;
  const previous = new Map([...courses.querySelectorAll<HTMLInputElement>('input')].map((input) => [input.value, input.checked]));
  liveCart = { tabId, data };
  term.replaceChildren(new Option(data.catalog.label, data.catalog.term));
  term.disabled = true;
  loadCart.textContent = 'Refresh YES cart';
  useSaved.hidden = false;
  renderCourses(sameTerm ? previous : new Map());
  const size = getSelectedCourses().size;
  count.value = String(Math.max(1, Math.min(sameTerm ? count.valueAsNumber || 4 : 4, size)));
}

async function requestCart(tabId: number, open = false): Promise<ChartCartResponse> {
  try {
    return await chrome.tabs.sendMessage(tabId, { type: CHART_READ_CART, open }, { frameId: 0 });
  } catch {
    return { error: 'Open In Cart in your signed-in YES tab, then load it in Chart.' };
  }
}

loadCart.addEventListener('click', async () => {
  invalidateResults();
  setCartBusy(true);
  showCartStatus('Reading the YES cart…');
  try {
    const tabs = await chrome.tabs.query({ currentWindow: true, url: new URL(YES_SEARCH_URL).origin + '/*' });
    const tab = tabs.find(({ id }) => id === liveCart?.tabId)
      ?? tabs.sort((a, b) => (b.lastAccessed ?? 0) - (a.lastAccessed ?? 0))[0];
    if (tab?.id === undefined) {
      showCartStatus('Open a signed-in YES tab in this window, then load its cart.');
      return;
    }
    const response = await requestCart(tab.id, true);
    if ('error' in response) {
      showCartStatus(response.error);
      return;
    }
    showLiveCart(tab.id, response.cart);
    showCartStatus('Using the live YES cart.');
  } catch {
    showCartStatus('Could not connect to the YES cart.');
  } finally {
    setCartBusy(false);
  }
});

useSaved.addEventListener('click', () => {
  liveCart = undefined;
  loadCart.textContent = 'Load YES cart';
  useSaved.hidden = true;
  term.value = '';
  showCartStatus('');
  invalidateResults();
  refreshCatalogs();
});

function toMinutes(value: string): number {
  const [hours, minutes] = value.split(':').map(Number);
  return hours * 60 + minutes;
}

async function getRating(name: string): Promise<number | null> {
  if (!name || isPlaceholder(name)) return null;
  try {
    const response = await chrome.runtime.sendMessage({ type: 'GET_PROFESSOR', name } satisfies MessageToSW) as MessageFromSW;
    const result = response?.result;
    return result?.confidence === 'high' && result.numRatings > 0 ? result.avgRating : null;
  } catch {
    return null;
  }
}

function solve(request: ScheduleRequest): Promise<ScheduleResult> {
  const worker = new Worker(new URL('./schedule-worker.ts', import.meta.url));
  return new Promise((resolve, reject) => {
    worker.onmessage = (event: MessageEvent<ScheduleResult>) => {
      worker.terminate();
      resolve(event.data);
    };
    worker.onerror = (event) => {
      worker.terminate();
      reject(new Error(event.message));
    };
    worker.postMessage(request);
  });
}

function clock(minutes: number): string {
  const hour = Math.floor(minutes / 60);
  return (hour % 12 || 12) + ':' + String(minutes % 60).padStart(2, '0') + (hour >= 12 ? ' PM' : ' AM');
}

function reviewSchedule(keep: string[]): void {
  const source = liveCart;
  if (!source || cartBusy || applyDialog.open) return;
  const removals = source.data.snapshot.sections.filter((section) => !keep.includes(section.id));
  const apply = async () => {
    setCartBusy(true);
    invalidateResults();
    status.textContent = 'Applying the schedule to YES…';
    try {
      const response: ChartApplyResponse | undefined = await chrome.runtime.sendMessage({
        type: 'REGISTRATION_APPLY_SCHEDULE', tabId: source.tabId,
        selection: { document: source.data.document, snapshot: source.data.snapshot, keep },
      } satisfies RegistrationMessage);
      const current = await requestCart(source.tabId);
      if ('cart' in current && current.cart.document === source.data.document) showLiveCart(source.tabId, current.cart);
      if (response?.error || response?.removed !== removals.length) {
        const progress = response?.removed ? `${response.removed} removed. ` : '';
        status.textContent = progress + (response?.error ?? 'Could not verify the cart update. Check YES.');
      } else {
        status.textContent = removals.length
          ? 'Schedule applied to your YES cart. Open Anchor in YES when you’re ready to enroll.'
          : 'Your YES cart already matches this schedule.';
      }
    } catch {
      status.textContent = 'Could not verify the cart update. Check YES.';
    } finally {
      setCartBusy(false);
      status.setAttribute('tabindex', '-1');
      status.focus();
    }
  };
  if (!removals.length) {
    void apply();
    return;
  }
  cartRemovals.replaceChildren(...removals.map((section) => element('li', section.label)));
  applyDialog.returnValue = 'cancel';
  applyDialog.addEventListener('close', () => {
    if (applyDialog.returnValue === 'apply') void apply();
  }, { once: true });
  applyDialog.showModal();
}

function renderSchedules(result: ScheduleResult, target: number): void {
  status.textContent = result.exhaustive
    ? result.schedules.length
      ? 'Showing ' + result.schedules.length + ' ranked ' + (result.schedules.length === 1 ? 'schedule.' : 'schedules.')
      : result.eligibleCourses < target
        ? 'Only ' + result.eligibleCourses + ' selected courses have sections inside your available hours.'
        : 'No conflict-free schedule fits. Try more course options, wider hours, or fewer courses.'
    : 'Search limit reached. Narrow your options to check more combinations.';
  if (!result.schedules.length) return;

  const heading = element('h2', 'Suggested schedules');
  schedules.append(heading, element('p',
    'Ranked by professor rating. Unrated sections use a neutral 3.0 for ranking. Check seats, prerequisites and any linked labs in YES.'));
  for (const [index, schedule] of result.schedules.entries()) {
    const card = element('article');
    card.className = 'panel schedule';
    card.append(element('h3', 'Schedule ' + (index + 1)));
    const list = element('ul');
    for (const section of [...schedule].sort((a, b) => a.course.localeCompare(b.course))) {
      const item = element('li');
      const name = element('div');
      name.append(
        element('strong', section.course + ' · Section ' + section.section),
        element('span', [section.type, section.instructor || 'Instructor TBD'].filter(Boolean).join(' · ')),
      );
      const times = element('div');
      for (const meeting of section.meetings) {
        const days = meeting.days.map((day) => DAYS[day].slice(0, 3)).join(', ');
        times.append(element('span', days + ' · ' + clock(meeting.start) + '–' + clock(meeting.end)));
      }
      const rating = element('small', section.rating === null ? 'Unrated' : '★ ' + section.rating.toFixed(1) + ' / 5');
      rating.className = 'rating';
      item.append(name, times, rating);
      list.append(item);
    }
    card.append(list);
    if (liveCart) {
      const apply = element('button', 'Apply to YES cart');
      apply.type = 'button';
      apply.addEventListener('click', () => reviewSchedule(schedule.map(({ id }) => id)));
      card.append(apply);
    }
    schedules.append(card);
  }
}

term.addEventListener('change', () => renderCourses(new Map()));
plan.addEventListener('change', invalidateResults);
plan.addEventListener('submit', async (event) => {
  event.preventDefault();
  let catalog = selectedCatalog();
  if (!catalog || cartBusy || build.disabled) return;
  invalidateResults();
  const requestId = revision;
  const selected = getSelectedCourses();
  const target = count.valueAsNumber;
  if (target > selected.size) {
    status.textContent = 'Select at least ' + target + ' courses or reduce the schedule size.';
    return;
  }
  const availability: Availability = timeInputs.map(({ enabled, start, end }) => enabled.checked
    ? { start: toMinutes(start.value), end: toMinutes(end.value) }
    : null);
  const invalidDay = availability.findIndex((window) => window && window.start >= window.end);
  if (invalidDay >= 0) {
    status.textContent = DAYS[invalidDay] + ' must end after it starts.';
    return;
  }

  build.disabled = true;
  try {
    if (liveCart) {
      const source = liveCart;
      status.textContent = 'Checking the live YES cart…';
      const response = await requestCart(source.tabId);
      if (requestId !== revision) return;
      if ('error' in response) {
        status.textContent = response.error;
        return;
      }
      if (source.data.document !== response.cart.document || !cartMatches(source.data.snapshot, response.cart.snapshot)) {
        showLiveCart(source.tabId, response.cart);
        status.textContent = 'The YES cart changed. Review the updated courses and find schedules again.';
        return;
      }
      catalog = response.cart.catalog;
    }
    const sections = catalog.sections.filter((section) => selected.has(section.course) && section.meetings.length);
    status.textContent = 'Looking up professor ratings…';
    const names = [...new Set(sections.map((section) => section.instructor))];
    const ratings = new Map(await Promise.all(names.map(async (name) => [name, await getRating(name)] as const)));
    if (requestId !== revision) return;
    status.textContent = 'Checking section combinations…';
    const result = await solve({
      sections: sections.map((section) => ({ ...section, rating: ratings.get(section.instructor) ?? null })),
      count: target,
      availability,
    });
    if (requestId === revision) renderSchedules(result, target);
  } catch {
    if (requestId === revision) status.textContent = 'Could not build a schedule. Try again.';
  } finally {
    build.disabled = cartBusy || !selectedCatalog()?.sections.length;
  }
});

const reminder = document.querySelector<HTMLFormElement>('#reminder')!;
const reminderTime = document.querySelector<HTMLInputElement>('#reminder-time')!;
const cancelReminder = document.querySelector<HTMLButtonElement>('#cancel-reminder')!;
const reminderStatus = document.querySelector<HTMLElement>('#reminder-status')!;
const nashvilleTime = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Chicago', dateStyle: 'full', timeStyle: 'short',
});

async function loadReminder(): Promise<void> {
  const when = (await chrome.storage.local.get(ENROLLMENT_REMINDER))[ENROLLMENT_REMINDER];
  cancelReminder.hidden = typeof when !== 'number';
  reminderStatus.textContent = typeof when === 'number'
    ? 'Reminder set for ' + nashvilleTime.format(when) + ' Nashville time.'
    : '';
}

reminderTime.addEventListener('input', () => {
  const time = new Date(reminderTime.value).getTime();
  if (Number.isFinite(time)) reminderStatus.textContent = nashvilleTime.format(time) + ' Nashville time.';
});

reminder.addEventListener('submit', async (event) => {
  event.preventDefault();
  const when = new Date(reminderTime.value).getTime();
  if (!Number.isFinite(when) || when <= Date.now()) {
    reminderStatus.textContent = 'Choose a future date and time.';
    return;
  }
  try {
    await chrome.alarms.create(ENROLLMENT_REMINDER, { when });
    await chrome.storage.local.set({ [ENROLLMENT_REMINDER]: when });
    await loadReminder();
  } catch {
    reminderStatus.textContent = 'Could not set the reminder. Try again.';
  }
});

cancelReminder.addEventListener('click', async () => {
  try {
    await chrome.storage.local.remove(ENROLLMENT_REMINDER);
    await chrome.alarms.clear(ENROLLMENT_REMINDER);
    await loadReminder();
    reminderStatus.textContent = 'Reminder cancelled.';
  } catch {
    reminderStatus.textContent = 'Could not cancel the reminder. Try again.';
  }
});

function refreshCatalogs(): void {
  void loadCatalogs().catch(() => { courses.textContent = 'Could not load saved courses. Reload this tab to try again.'; });
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  if (Object.keys(changes).some((key) => key.startsWith(CATALOG_PREFIX))) refreshCatalogs();
  if (ENROLLMENT_REMINDER in changes) void loadReminder();
});
refreshCatalogs();
void loadReminder();


const showYesEnrollment = document.querySelector<HTMLInputElement>('#show-yes-enrollment')!;
void chrome.storage.local.get(SHOW_ENROLLMENT_KEY).then((values) => {
  showYesEnrollment.checked = values[SHOW_ENROLLMENT_KEY] !== false;
}).catch(() => {});
showYesEnrollment.addEventListener('change', () => {
  void chrome.storage.local.set({ [SHOW_ENROLLMENT_KEY]: showYesEnrollment.checked }).catch(() => {
    showYesEnrollment.checked = !showYesEnrollment.checked;
  });
});

const registrationStatus = document.querySelector<HTMLElement>('#registration-status')!;
const registrationCart = document.querySelector<HTMLButtonElement>('#registration-cart')!;
const registrationCancel = document.querySelector<HTMLButtonElement>('#registration-cancel')!;

async function showRegistration(): Promise<void> {
  const { plan } = await chrome.runtime.sendMessage({ type: 'REGISTRATION_STATE' } satisfies RegistrationMessage) as { plan?: RegistrationPlan };
  const epoch = plan && new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Chicago', dateStyle: 'medium', timeStyle: 'short',
  }).format(plan.when);
  const stages = {
    armed: 'Anchor Ready for ' + epoch + ' Central time.',
    opening: 'Refreshing YES and reopening the cart.',
    selecting: 'Applying your reviewed choices in YES.',
    submitting: 'Waiting for YES to process the cart.',
    finished: 'Check your enrollment status in YES.',
  };
  registrationStatus.textContent = plan?.result ? (plan.outcome === 'cancelled' ? '' : anchorStatus(plan) + ' · ') + plan.result : (plan ? stages[plan.stage]
    : 'Open Anchor in your YES cart to review your choices and enroll now or at a scheduled time.');
  registrationCart.hidden = !plan;
  registrationCancel.hidden = !plan || !['armed', 'opening', 'selecting'].includes(plan.stage);
}

registrationCart.addEventListener('click', () => {
  void chrome.runtime.sendMessage({ type: 'REGISTRATION_FOCUS' } satisfies RegistrationMessage).then((reply) => {
    if (reply?.error) registrationStatus.textContent = 'Open and sign in to YES to check the cart.';
  });
});
registrationCancel.addEventListener('click', () => {
  void chrome.runtime.sendMessage({ type: 'REGISTRATION_CANCEL' } satisfies RegistrationMessage).then(showRegistration);
});
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'session' && 'scheduled-registration' in changes) void showRegistration().catch(() => {});
});
void showRegistration().catch(() => {});
mountAppearanceSettings();

