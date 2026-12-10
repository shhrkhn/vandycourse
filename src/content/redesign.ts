import { activateYesControl } from './yes-control';
import { openCart } from './registration';
import { createRegistrationDashboard } from './redesign-registration';
import { refreshCatalogRedesign, removeCatalogRedesign } from './redesign-catalog';
import { refreshSwapRedesign, removeSwapRedesign } from './redesign-swap';
import { decorateCourseCard, decorateRegistrationCards, decorateSectionCard, removeCourseCardParts } from './redesign-cards';
import { readMeetings, readSectionText, YES_CONFIG } from './yes-selectors';
import { DAYS, type Meeting } from '../shared/planning';

const DAY_NAMES = ['M', 'T', 'W', 'R', 'F', 'S', 'Su'];
const STATUS = [['open', 'Open'], ['wait', 'Wait list'], ['closed', 'Closed']] as const;
const STATUS_SELECTOR = '.availableStatus, .waitlistStatus, .closedStatus, .cancelledStatus';
const SAVED_SEARCHES_KEY = 'yes-redesign-searches';

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = '') {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

function button(text: string, click: () => void) {
  const node = element('button', '', text);
  node.type = 'button';
  node.addEventListener('click', click);
  return node;
}

function statusFor(row: Element): string {
  const status = row.querySelector(STATUS_SELECTOR);
  if (status?.matches('.availableStatus')) return 'open';
  if (status?.matches('.waitlistStatus')) return 'wait';
  if (status?.matches('.closedStatus, .cancelledStatus')) return 'closed';
  return '';
}

function decorateAvailability(row: Element, status: string): number {
  const anchor = row.querySelector<HTMLAnchorElement>('.classAvailability a');
  if (!anchor || !status) return -1;
  const previous = anchor.querySelector('.dore-seat-label');
  const numbers = (anchor.textContent?.replace(previous?.textContent ?? '', '') ?? '').match(/(\d+)\s*\/\s*(\d+)/);
  const count = Number(numbers?.[1]);
  const capacity = Number(numbers?.[2]);
  const seats = Number.isFinite(capacity) ? Math.max(0, capacity - count) : -1;
  const caption = status === 'open' && seats >= 0 ? 'Open · ' + seats + ' of ' + capacity + ' left'
    : status === 'wait' && numbers ? 'Wait list · ' + count + ' waiting'
    : status === 'closed' && numbers ? 'Closed · 0 of ' + capacity + ' left'
    : STATUS.find(([value]) => value === status)?.[1] ?? '';
  if (previous?.textContent !== caption || anchor.dataset.doreSeat !== status) {
    previous?.remove();
    anchor.querySelector('.dore-seat-track')?.remove();
    const label = element('span', 'dore-seat-label', caption);
    const track = element('span', 'dore-seat-track');
    const fill = element('span');
    fill.style.width = (status === 'open' && capacity > 0 ? Math.min(100, count / capacity * 100) : 100) + '%';
    track.append(fill);
    track.setAttribute('aria-hidden', 'true');
    anchor.append(label, track);
    anchor.dataset.doreSeat = status;
  }
  return status === 'open' ? seats : -1;
}

function formatTime(minutes: number) {
  return new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', hour: 'numeric', minute: '2-digit' })
    .format(new Date(Date.UTC(2000, 0, 1, Math.floor(minutes / 60), minutes % 60)));
}

function renderWeek(panel: HTMLElement, rows: HTMLTableRowElement[]) {
  const entries = rows.flatMap((row) => {
    const course = row.closest('.classTable')?.querySelector('.classAbbreviation')?.textContent?.trim().replace(/:$/, '');
    const section = readSectionText(row.querySelector('.classSection'));
    return course && section ? [{ label: course + ' · ' + section, meetings: readMeetings(row) }] : [];
  });
  const signature = JSON.stringify(entries);
  if (panel.dataset.entries === signature) return;
  panel.dataset.entries = signature;
  panel.replaceChildren();
  if (!entries.length) {
    panel.append(element('p', 'dore-redesign-muted', 'Open My classes to see your enrolled schedule.'));
    return;
  }

  const meetings = entries.flatMap(({ label, meetings }) => meetings.map((meeting) => ({ ...meeting, label })));
  const days = meetings.some(({ days }) => days.some((day) => day >= 5)) ? 7 : 5;
  const start = Math.floor(Math.min(480, ...meetings.map((meeting) => meeting.start)) / 60) * 60;
  const end = Math.ceil(Math.max(960, ...meetings.map((meeting) => meeting.end)) / 60) * 60;
  const calendar = element('div', 'dore-week-grid');
  calendar.style.setProperty('--dore-week-days', String(days));
  const clock = element('div', 'dore-week-clock');
  for (let hour = start; hour < end; hour += 120) {
    const label = element('span', '', formatTime(hour).replace(':00 ', ' ').toLowerCase());
    label.style.insetBlockStart = (hour - start) / (end - start) * 100 + '%';
    clock.append(label);
  }
  calendar.append(clock);
  const conflicts = new Set<string>();
  for (let day = 0; day < days; day += 1) {
    const column = element('div', 'dore-week-column');
    column.append(element('strong', '', DAY_NAMES[day]));
    const well = element('div', 'dore-week-well');
    const dayMeetings = meetings.filter((meeting) => meeting.days.includes(day));
    dayMeetings.forEach((meeting, index) => {
      const overlaps = dayMeetings.filter((other) => other.start < meeting.end && meeting.start < other.end);
      const block = element('span', 'dore-week-block', meeting.label.split(' · ')[0]);
      block.title = meeting.label + ', ' + DAYS[day] + ' ' + formatTime(meeting.start) + '–' + formatTime(meeting.end);
      block.style.insetBlockStart = (meeting.start - start) / (end - start) * 100 + '%';
      block.style.blockSize = (meeting.end - meeting.start) / (end - start) * 100 + '%';
      if (overlaps.length > 1) {
        block.classList.add('dore-week-conflict');
        const laneWidth = 100 / overlaps.length;
        block.style.insetInlineStart = overlaps.indexOf(meeting) * laneWidth + '%';
        block.style.inlineSize = laneWidth + '%';
        const remaining = dayMeetings.slice(index + 1);
        for (const other of overlaps.filter((item) => remaining.includes(item))) conflicts.add(meeting.label + ' overlaps with ' + other.label + '.');
      }
      well.append(block);
    });
    column.append(well);
    calendar.append(column);
  }

  if (meetings.length) panel.append(calendar);
  for (const conflict of conflicts) {
    const alert = element('p', 'dore-week-alert', conflict);
    alert.setAttribute('role', 'status');
    panel.append(alert);
  }
  const list = element('ul', 'dore-week-list');
  for (const entry of entries) {
    const meeting = entry.meetings[0];
    const message = meeting ? meeting.days.map((day) => DAY_NAMES[day]).join('') + ' ' + formatTime(meeting.start) : 'Time to be announced';
    const item = element('li');
    item.append(element('strong', '', entry.label), element('span', '', message));
    list.append(item);
  }
  panel.append(list);
}

export function createRedesign() {
  for (const [family, file, weight] of [
    ['Inter', 'inter.woff2', '400 700'], ['Space Grotesk', 'space-grotesk.woff2', '500 700'],
  ]) {
    const url = chrome.runtime.getURL('fonts/' + file);
    document.fonts.add(new FontFace(family, 'url("' + url + '")', { weight, display: 'swap' }));
  }
  const wordmark = element('a', 'dore-redesign-wordmark', 'Vanderbilt ');
  wordmark.href = 'SearchClasses!input.action';
  wordmark.append(element('span', '', 'YES'));
  const cartBadge = element('span', 'dore-signed-cart-count');
  const registrationLinks = [
    { label: 'Cart', index: 1, shortcut: 'savedClassesContextMenuItem', element: element('a') },
    { label: 'My classes', index: 2, shortcut: 'enrolledClassesContextMenuItem', element: element('a') },
  ];
  for (const link of registrationLinks) {
    link.element.href = 'SearchClasses!input.action?carouselPanelIndex=' + link.index;
    link.element.textContent = link.label;
    link.element.addEventListener('click', (event) => {
      const shortcut = document.getElementById(link.shortcut);
      if (!shortcut || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      activateYesControl(shortcut);
    });
  }
  registrationLinks[0].element.append(cartBadge);
  const title = element('h1', 'dore-redesign-title', 'Find your classes');
  const shortcuts = element('div', 'dore-redesign-shortcuts');
  const layout = element('div', 'dore-redesign-columns');
  const resultsColumn = element('section', 'dore-redesign-results');
  const filters = element('aside', 'dore-redesign-panel dore-filter-panel');
  const week = element('aside', 'dore-redesign-panel dore-week-panel');
  const weekBody = element('div', 'dore-week-content');
  const mobile = element('div', 'dore-redesign-mobile');
  const filterDialog = element('dialog', 'dore-redesign-sheet');
  const weekDialog = element('dialog', 'dore-redesign-sheet');
  const summary = element('h2', '', 'Classes');
  const context = element('p', 'dore-redesign-muted');
  const weekCount = element('p', 'dore-redesign-muted');
  const mobileWeekCount = element('span');
  const statusChecks = new Map<string, HTMLInputElement>();
  const chosenDays = new Set<number>();
  let results: HTMLElement | null = null;
  let marker: Comment | null = null;
  let titleHost: HTMLElement | null = null;
  let expandedCarousel: HTMLElement | null = null;
  let expandedSlide: Element | null = null;
  const registrationLists = new Set<HTMLElement>();
  const registrationDashboards = new Map<HTMLElement, NonNullable<ReturnType<typeof createRegistrationDashboard>>>();
  let originalCards = new WeakMap<HTMLTableElement, number>();
  let cardSequence = 0;
  let submittedQuery = '';
  let savedSearches: string[] = [];
  let returnFocus: HTMLElement | null = null;

  const order = element('select');
  order.setAttribute('aria-label', 'Sort courses');
  order.append(new Option('YES order', 'default'), new Option('Course number', 'course'),
    new Option('Most open seats', 'seats'), new Option('Start time', 'time'));
  order.addEventListener('change', refreshResults);
  const resultHeading = element('header', 'dore-results-heading');
  const resultText = element('div');
  resultText.append(summary, context);
  const settings = button('Appearance', () => {
    void chrome.runtime.sendMessage({ type: 'OPEN_APPEARANCE' }).catch(() => {});
  });
  const listWeek = element('div', 'dore-results-view');
  const listMode = button('List', () => setResultsView(false));
  const weekMode = button('Week', () => setResultsView(true));
  listWeek.append(listMode, weekMode);
  resultHeading.append(resultText, order, listWeek, settings);
  setResultsView(false);
  resultsColumn.append(resultHeading);

  const filtersHeading = element('header');
  function clearFilters() {
    for (const checkbox of statusChecks.values()) checkbox.checked = true;
    for (const control of days.querySelectorAll('button')) control.setAttribute('aria-pressed', 'false');
    chosenDays.clear();
    delete dayGroup.dataset.noFriday;
    earliest.value = '';
    latest.value = '';
    credits.value = '';
    subject.value = '';
  }
  const reset = button('Reset all', () => { clearFilters(); refreshResults(); });
  const showAll = button('Show all sections', () => { clearFilters(); refreshResults(); });
  showAll.hidden = true;
  resultText.append(showAll);
  filtersHeading.append(element('h2', '', 'Filters'), reset);
  filters.append(filtersHeading);
  const statusGroup = element('fieldset');
  statusGroup.append(element('legend', '', 'Seat status'));
  for (const [value, name] of STATUS) {
    const label = element('label', 'dore-status-option');
    const input = element('input');
    input.type = 'checkbox';
    input.checked = true;
    input.addEventListener('change', refreshResults);
    statusChecks.set(value, input);
    label.append(input, element('span', '', name), element('small'));
    statusGroup.append(label);
  }
  const dayGroup = element('fieldset');
  dayGroup.append(element('legend', '', 'Days'));
  const days = element('div', 'dore-filter-days');
  DAY_NAMES.slice(0, 5).forEach((name, index) => {
    const control = button(name, () => {
      if (chosenDays.has(index)) chosenDays.delete(index);
      else chosenDays.add(index);
      control.setAttribute('aria-pressed', String(chosenDays.has(index)));
      refreshResults();
    });
    control.setAttribute('aria-label', DAYS[index]);
    control.setAttribute('aria-pressed', 'false');
    days.append(control);
  });
  dayGroup.append(days);
  const openAdvanced = button('More filters', () => {
    filterDialog.close();
    activateYesControl(document.querySelector<HTMLElement>('#advancedSearchLink'));
  });
  const timeGroup = element('fieldset');
  timeGroup.append(element('legend', '', 'Time of day'));
  const range = element('div', 'dore-time-range');
  const earliest = element('select');
  const latest = element('select');
  earliest.setAttribute('aria-label', 'Earliest start');
  latest.setAttribute('aria-label', 'Latest end');
  earliest.append(new Option('Any start', ''));
  latest.append(new Option('Any end', ''));
  for (let hour = 7; hour <= 21; hour += 1) {
    earliest.append(new Option(formatTime(hour * 60), String(hour * 60)));
    latest.append(new Option(formatTime(hour * 60), String(hour * 60)));
  }
  range.append(earliest, element('span', '', 'to'), latest);
  timeGroup.append(range);
  const creditGroup = element('fieldset');
  creditGroup.append(element('legend', '', 'Credit hours'));
  const credits = element('select');
  credits.setAttribute('aria-label', 'Credit hours');
  credits.append(new Option('Any credits', ''));
  for (let credit = 1; credit <= 6; credit += 1) credits.append(new Option(String(credit), String(credit)));
  creditGroup.append(credits);
  const subjectGroup = element('fieldset');
  subjectGroup.append(element('legend', '', 'Subject'));
  const subject = element('select');
  subject.setAttribute('aria-label', 'Subject');
  subject.append(new Option('Any subject', ''));
  for (const select of [earliest, latest, credits, subject]) select.addEventListener('change', refreshResults);
  filters.append(statusGroup, dayGroup, timeGroup, creditGroup, subjectGroup, openAdvanced);

  const weekRail = element('div', 'dore-week-rail');
  const savedPanel = element('section', 'dore-redesign-panel dore-saved-searches');
  const savedList = element('ul', 'dore-week-list');
  const saveSearch = button('Save search', () => {
    const query = submittedQuery.trim();
    if (!query || savedSearches.includes(query)) return;
    savedSearches = [query, ...savedSearches].slice(0, 8);
    renderSavedSearches();
    void chrome.storage.local.set({ [SAVED_SEARCHES_KEY]: savedSearches }).catch(() => {});
  });
  saveSearch.disabled = true;
  savedPanel.append(element('h2', '', 'Saved searches'), savedList, saveSearch);
  weekRail.append(week, savedPanel);
  void chrome.storage.local.get(SAVED_SEARCHES_KEY).then((stored) => {
    const value: unknown = stored[SAVED_SEARCHES_KEY];
    if (Array.isArray(value)) savedSearches = value.filter((item): item is string => typeof item === 'string').slice(0, 8);
    renderSavedSearches();
  }).catch(() => {});
  week.append(element('h2', '', 'Your week'), weekCount, weekBody, button('Open registration cart', () => {
    if (weekDialog.open) weekDialog.close();
    openCart();
  }));
  const mobileFilters = button('Filters', () => showSheet(filterDialog, filters, mobileFilters));
  mobileFilters.className = 'dore-mobile-filters';
  const mobileWeek = button('View', () => showSheet(weekDialog, week, mobileWeek));
  const weekBar = element('div', 'dore-week-bar');
  const weekBarText = element('div');
  weekBarText.append(element('strong', '', 'Your week'), mobileWeekCount);
  weekBar.append(weekBarText, mobileWeek);
  mobile.append(weekBar);
  shortcuts.append(mobileFilters);
  layout.append(filters, resultsColumn, weekRail);

  for (const [dialog, panel, name] of [[filterDialog, filters, 'Filters'], [weekDialog, week, 'Your week']] as const) {
    dialog.setAttribute('aria-label', name);
    const close = button('Close', () => dialog.close());
    dialog.append(close);
    dialog.addEventListener('close', () => {
      if (panel === filters) layout.prepend(panel);
      else weekRail.prepend(panel);
      returnFocus?.focus();
    });
  }

  function setResultsView(weekly: boolean) {
    layout.toggleAttribute('data-dore-week-view', weekly);
    listMode.setAttribute('aria-pressed', String(!weekly));
    weekMode.setAttribute('aria-pressed', String(weekly));
    if (results) results.toggleAttribute('data-dore-results-week', weekly);
  }

  function renderSavedSearches() {
    savedList.replaceChildren();
    if (!savedSearches.length) {
      const empty = element('li', '', 'No saved searches');
      savedList.append(empty);
    }
    for (const query of savedSearches) {
      const item = element('li');
      const run = button(query, () => {
        const input = document.querySelector<HTMLInputElement>('#searchClassSectionsInput');
        if (!input) return;
        input.focus();
        input.value = query;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        activateYesControl(document.querySelector<HTMLElement>('#searchClassesButton-button, button#searchClassesButton'));
      });
      const remove = button('Remove', () => {
        savedSearches = savedSearches.filter((entry) => entry !== query);
        renderSavedSearches();
        void chrome.storage.local.set({ [SAVED_SEARCHES_KEY]: savedSearches }).catch(() => {});
      });
      remove.setAttribute('aria-label', 'Remove saved search ' + query);
      item.append(run, remove);
      savedList.append(item);
    }
    saveSearch.disabled = !submittedQuery || savedSearches.includes(submittedQuery);
  }

  function showSheet(dialog: HTMLDialogElement, panel: HTMLElement, trigger: HTMLElement) {
    returnFocus = trigger;
    dialog.append(panel);
    dialog.showModal();
  }

  for (const [label, apply] of [
    ['Open seats', () => {
      const onlyOpen = statusChecks.get('open')!.checked && !statusChecks.get('wait')!.checked && !statusChecks.get('closed')!.checked;
      for (const [value, input] of statusChecks) input.checked = onlyOpen || value === 'open';
    }],
    ['Include wait lists', () => { const wait = statusChecks.get('wait')!; wait.checked = !wait.checked; }],
    ['No Friday classes', () => {
      for (const control of days.querySelectorAll('button')) control.setAttribute('aria-pressed', 'false');
      chosenDays.clear();
      dayGroup.dataset.noFriday = dayGroup.dataset.noFriday ? '' : 'true';
    }],
    ['After 10 AM', () => { earliest.value = earliest.value === '600' ? '' : '600'; }],
    ['3 credits', () => { credits.value = credits.value === '3' ? '' : '3'; }],
  ] as const) {
    const chip = button(label, () => { apply(); refreshResults(); });
    shortcuts.append(chip);
  }

  function refreshResults() {
    if (!results) return;
    const cards = [...results.querySelectorAll<HTMLTableElement>('table.classTable')];
    const counts = new Map<string, number>();
    const prefixes = [...new Set(cards.flatMap((card) => {
      const label = card.querySelector('.classAbbreviation')?.textContent?.trim();
      const prefix = label?.split(/\s+/)[0];
      return prefix ? [prefix] : [];
    }))].sort();
    if ([...subject.options].slice(1).map((option) => option.value).join() !== prefixes.join()) {
      const selection = subject.value;
      subject.replaceChildren(new Option('Any subject', ''), ...prefixes.map((prefix) => new Option(prefix, prefix)));
      if (prefixes.includes(selection)) subject.value = selection;
    }
    let courses = 0;
    let sections = 0;
    const statistics = cards.map((card) => {
      if (!originalCards.has(card)) originalCards.set(card, cardSequence++);
      const course = card.querySelector('.classAbbreviation')?.textContent?.trim() ?? '';
      const matchesSubject = !subject.value || course.split(/\s+/)[0] === subject.value;
      let visible = 0;
      let seats = -1;
      let start = Infinity;
      const rows = [...card.querySelectorAll<HTMLTableRowElement>('tr.classRow')];
      decorateCourseCard(card, rows);
      for (const row of rows) {
        const status = statusFor(row);
        const available = decorateAvailability(row, status);
        const meetings: Meeting[] = readMeetings(row);
        decorateSectionCard(row, meetings);
        counts.set(status, (counts.get(status) ?? 0) + 1);
        const matchesDays = !chosenDays.size || meetings.some(({ days }) => days.some((day) => chosenDays.has(day)));
        const matchesFriday = !dayGroup.dataset.noFriday || meetings.every(({ days }) => !days.includes(4));
        const matchesTime = !(earliest.value || latest.value) || (meetings.length > 0
          && meetings.every(({ start, end }) => (!earliest.value || start >= Number(earliest.value))
            && (!latest.value || end <= Number(latest.value))));
        const hours = parseFloat(row.querySelector('.classHours')?.textContent ?? '');
        const matchesCredits = !credits.value || hours === Number(credits.value);
        const show = !row.hidden && row.style.display !== 'none' && matchesSubject && matchesCredits && matchesTime
          && (statusChecks.get(status)?.checked ?? true) && matchesDays && matchesFriday;
        row.toggleAttribute('data-dore-filtered', !show);
        const note = row.nextElementSibling;
        if (note?.matches('tr:not(.classRow, .classTableShim):not(:has(.classHeader))')) {
          note.toggleAttribute('data-dore-filtered', !show);
        }
        if (!show) continue;
        visible += 1;
        seats = Math.max(seats, available);
        start = Math.min(start, ...meetings.map((meeting) => meeting.start));
      }
      card.toggleAttribute('data-dore-filtered', visible === 0 && Boolean(card.querySelector('tr.classRow')));
      if (visible) courses += 1;
      sections += visible;
      return { card, seats, start, course };
    });
    for (const [value, checkbox] of statusChecks) {
      const count = checkbox.parentElement?.querySelector('small');
      const next = String(counts.get(value) ?? 0);
      if (count && count.textContent !== next) count.textContent = next;
    }
    const byOrder = {
      course: (a: typeof statistics[number], b: typeof statistics[number]) => a.course.localeCompare(b.course, undefined, { numeric: true }),
      seats: (a: typeof statistics[number], b: typeof statistics[number]) => b.seats - a.seats,
      time: (a: typeof statistics[number], b: typeof statistics[number]) => a.start - b.start,
    }[order.value as 'course' | 'seats' | 'time'];
    const parents = new Set(cards.map((card) => card.parentElement));
    for (const parent of parents) {
      const group = statistics.filter(({ card }) => card.parentElement === parent);
      const sorted = group.slice().sort((a, b) => (byOrder?.(a, b) || 0) || originalCards.get(a.card)! - originalCards.get(b.card)!);
      sorted.forEach(({ card }, index) => {
        const current = parent?.querySelectorAll(':scope > table.classTable')[index];
        if (current && current !== card) current.before(card);
      });
    }
    const label = cards.length
      ? sections + (sections === 1 ? ' section in ' : ' sections in ') + courses + (courses === 1 ? ' course' : ' courses')
      : 'Class results';
    if (summary.textContent !== label) summary.textContent = label;
    const term = document.querySelector<HTMLSelectElement>('#selectedTerm')?.selectedOptions[0]?.textContent?.trim();
    const text = [term, submittedQuery].filter(Boolean).join(' · ');
    if (context.textContent !== text) context.textContent = text;
    saveSearch.disabled = !submittedQuery || savedSearches.includes(submittedQuery);
    const active = [...statusChecks.values()].filter((input) => !input.checked).length + chosenDays.size
      + [dayGroup.dataset.noFriday, earliest.value, latest.value, credits.value, subject.value].filter(Boolean).length;
    const filterLabel = active ? 'Filters · ' + active : 'Filters';
    if (mobileFilters.textContent !== filterLabel) mobileFilters.textContent = filterLabel;
    if (showAll.hidden !== (active === 0)) showAll.hidden = active === 0;
    const activeChips = [
      statusChecks.get('open')!.checked && !statusChecks.get('wait')!.checked && !statusChecks.get('closed')!.checked,
      statusChecks.get('wait')!.checked,
      Boolean(dayGroup.dataset.noFriday),
      earliest.value === '600',
      credits.value === '3',
    ];
    shortcuts.querySelectorAll('button:not(.dore-mobile-filters)').forEach((chip, index) => chip.setAttribute('aria-pressed', String(activeChips[index])));
  }

  function detachResults() {
    if (results && marker?.parentNode) {
      order.value = 'default';
      setResultsView(false);
      refreshResults();
      for (const row of results.querySelectorAll('[data-dore-filtered]')) row.removeAttribute('data-dore-filtered');
      marker.replaceWith(results);
    } else marker?.remove();
    if (results) removeCourseCardParts(results);
    layout.remove();
    originalCards = new WeakMap();
    cardSequence = 0;
    marker = null;
    results = null;
  }

  document.addEventListener('keydown', (event) => {
    if (document.documentElement.dataset.doreLook !== 'redesign' || event.key !== '/' || event.defaultPrevented
      || event.altKey || event.ctrlKey || event.metaKey || filterDialog.open || weekDialog.open
      || (event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable]'))) return;
    const field = document.querySelector<HTMLInputElement>('#searchClassSectionsInput, #searchCoursesInput');
    if (!field?.getClientRects().length) return;
    event.preventDefault();
    field.focus();
  });

  return {
    refresh() {
      const menu = document.querySelector('#subheader #menuBar > .bd > ul');
      for (const link of menu?.querySelectorAll(':scope > li > a') ?? []) {
        if (link.textContent?.trim() === 'Schedule') link.parentElement?.setAttribute('data-dore-hide-schedule', '');
      }
      refreshCatalogRedesign();
      const swap = document.querySelector<HTMLElement>('#swapClassDialog');
      if (menu && !wordmark.isConnected) {
        const item = element('li', 'dore-redesign-brand');
        item.append(wordmark);
        menu.prepend(item);
        if (swap || document.querySelector('#carousel #searchClassSectionsInput, #searchCoursesInput')) {
          const search = [...menu.querySelectorAll<HTMLAnchorElement>(':scope > li > a')]
            .find((link) => link.textContent?.trim() === 'Class Search');
          let after = search?.parentElement ?? item;
          for (const link of registrationLinks) {
            const navItem = element('li', 'dore-signed-nav');
            navItem.append(link.element);
            after.after(navItem);
            after = navItem;
          }
        }
      }
      const field = document.querySelector<HTMLInputElement>('#searchClassSectionsInput');
      const band = field?.closest<HTMLElement>('#searchClassInput');
      if (band && titleHost !== band) {
        titleHost = band;
        band.before(title);
        band.after(shortcuts);
        shortcuts.after(mobile);
        document.body.append(filterDialog, weekDialog);
        const rememberQuery = () => {
          const query = field?.value.trim() ?? '';
          if (query !== submittedQuery) clearFilters();
          submittedQuery = query;
          refreshResults();
        };
        band.addEventListener('click', (event) => {
          if (event.target instanceof Element && event.target.closest('#searchClassesButton, #searchClassesButton-button')) rememberQuery();
        });
        field?.addEventListener('keydown', (event) => { if (event.key === 'Enter') rememberQuery(); });
      }
      const carousel = band?.closest<HTMLElement>('#carousel')
        ?? document.querySelector<HTMLElement>(swap ? '#carousel' : '#carousel:has(#searchCoursesInput)');
      const slide = band?.closest('.yui-carousel-element > li');
      const track = carousel?.querySelector<HTMLElement>('.yui-carousel-element');
      const trackLeft = track ? parseFloat(getComputedStyle(track).left) || 0 : 0;
      const currentSlide = track && [...track.querySelectorAll<HTMLElement>(':scope > li')]
        .find((panel) => Math.abs(panel.offsetLeft + trackLeft) <= 8);
      if (expandedSlide !== currentSlide) expandedSlide?.removeAttribute('data-dore-expanded-slide');
      expandedSlide = currentSlide || null;
      expandedSlide?.setAttribute('data-dore-expanded-slide', '');
      if (expandedCarousel !== carousel) expandedCarousel?.removeAttribute('data-dore-wide-view');
      expandedCarousel = carousel ?? null;
      expandedCarousel?.toggleAttribute('data-dore-wide-view', Boolean(expandedSlide));
      if (swap) {
        refreshSwapRedesign(swap, carousel);
        return;
      }
      if (band && carousel && registrationLinks[0].element.isConnected) {
        const cartList = document.getElementById('StudentCartList_div');
        const view = expandedSlide?.querySelector('#StudentCartList_div') ? 1
          : expandedSlide?.querySelector('#enrolledCheckBox') ? 2 : 0;
        const search = [...(menu?.querySelectorAll<HTMLAnchorElement>(':scope > li > a') ?? [])]
          .find((link) => link.textContent?.trim() === 'Class Search');
        for (const [index, link] of [search, ...registrationLinks.map(({ element }) => element)].entries()) {
          if (index === view) {
            if (link?.getAttribute('aria-current') !== 'page') link?.setAttribute('aria-current', 'page');
          } else link?.removeAttribute('aria-current');
        }
        const count = cartList ? String(cartList.querySelectorAll('tr.classRow').length) : '';
        if (cartBadge.textContent !== count) cartBadge.textContent = count;
      }
      for (const [selector, kind] of [
        ['#StudentCartList_div', 'cart'], ['#carousel li:has(.carouselPanelHeader #enrolledCheckBox)', 'enrolled'],
      ] as const) {
        const list = document.querySelector<HTMLElement>(selector);
        if (!list) continue;
        registrationLists.add(list);
        decorateRegistrationCards(list, kind, readMeetings);
        if (kind === 'cart') {
          for (const row of list.querySelectorAll('tr.classRow')) decorateAvailability(row, statusFor(row));
        }
        const panel = list.closest<HTMLElement>('.carouselPanelBody') ?? list.querySelector<HTMLElement>('.carouselPanelBody');
        if (panel && !registrationDashboards.has(panel)) {
          const dashboard = createRegistrationDashboard(list, kind);
          if (dashboard) registrationDashboards.set(panel, dashboard);
        }
      }
      for (const list of registrationLists) {
        if (!list.isConnected) registrationLists.delete(list);
      }
      for (const [panel, dashboard] of registrationDashboards) {
        if (panel.isConnected) dashboard.refresh();
        else {
          dashboard.remove();
          registrationDashboards.delete(panel);
        }
      }
      const position = band?.getBoundingClientRect();
      const hideMobile = !position?.width || position.right <= 0 || position.left >= innerWidth
        || Boolean(slide && expandedSlide !== slide);
      if (mobile.hidden !== hideMobile) mobile.hidden = hideMobile;
      const current = document.querySelector<HTMLElement>(YES_CONFIG.resultsContainer);
      if (current && current !== results) {
        detachResults();
        results = current;
        marker = document.createComment('YES class results');
        results.before(marker, layout);
        resultsColumn.append(results);
        setResultsView(false);
      }
      refreshResults();
      const nativeRows = [...document.querySelectorAll<HTMLTableRowElement>('#carousel li:has(#enrolledCheckBox) tr.classRow')]
        .filter((row) => !row.hidden && row.style.display !== 'none'
          && row.querySelector('.dore-registration-status[data-status="enrolled"]'));
      renderWeek(weekBody, nativeRows);
      const hours = Number(document.getElementById('enrolledHours')?.textContent?.trim())
        || nativeRows.reduce((sum, row) => sum + (parseFloat(row.querySelector('.classHours')?.textContent ?? '') || 0), 0);
      const text = !nativeRows.length && hours ? hours + ' enrolled hrs'
        : nativeRows.length + (nativeRows.length === 1 ? ' class' : ' classes') + ' · ' + hours + ' hrs';
      if (weekCount.textContent !== text) weekCount.textContent = text;
      if (mobileWeekCount.textContent !== text) mobileWeekCount.textContent = text;
    },
    remove() {
      if (filterDialog.open) filterDialog.close();
      if (weekDialog.open) weekDialog.close();
      detachResults();
      clearFilters();
      submittedQuery = '';
      expandedCarousel?.removeAttribute('data-dore-wide-view');
      expandedCarousel = null;
      expandedSlide?.removeAttribute('data-dore-expanded-slide');
      expandedSlide = null;
      for (const dashboard of registrationDashboards.values()) dashboard.remove();
      registrationDashboards.clear();
      for (const list of registrationLists) removeCourseCardParts(list);
      registrationLists.clear();
      removeSwapRedesign();
      removeCatalogRedesign();
      for (const item of document.querySelectorAll('[data-dore-hide-schedule]')) item.removeAttribute('data-dore-hide-schedule');
      wordmark.parentElement?.remove();
      for (const link of registrationLinks) link.element.parentElement?.remove();
      title.remove();
      shortcuts.remove();
      mobile.remove();
      filterDialog.remove();
      weekDialog.remove();
      titleHost = null;
    },
  };
}

