import { activateYesControl } from './yes-control';
import { DAYS, type Meeting } from '../shared/planning';
import { findSubmit, openCart, readCartSelection, setCartSelection } from './registration';
import { extractInstructorName, findEnrollmentDrop, readMeetingLocation, readMeetings, readSectionText } from './yes-selectors';
import { buildScheduleCalendar } from './yes-calendar';

type Kind = 'cart' | 'enrolled';
type CourseRow = {
  row: HTMLTableRowElement;
  title: string;
  course: string;
  credits: number | null;
  meetings: Meeting[];
  status: string;
  wait: boolean;
};

function node<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', value = '') {
  const result = document.createElement(tag);
  result.className = className;
  result.textContent = value;
  return result;
}

function action(label: string, run: () => void) {
  const control = node('button', '', label);
  control.type = 'button';
  control.addEventListener('click', run);
  return control;
}

function text(element: Element | null | undefined) {
  return element?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
}

function update(element: Element, value: string) {
  if (element.textContent !== value) element.textContent = value;
}

function amount(value: string | undefined) {
  const number = value?.trim().match(/^\d+(?:\.\d+)?/);
  return number ? Number(number[0]) : null;
}

function yesHours(id: string) {
  return amount(text(document.getElementById(id)));
}

function readRows(list: HTMLElement | null): CourseRow[] {
  if (!list) return [];
  return [...list.querySelectorAll<HTMLTableRowElement>('table.classTable tr.classRow')]
    .filter((row) => !row.hidden && row.style.display !== 'none')
    .map((row) => {
      const table = row.closest('table.classTable');
      const number = readSectionText(row.querySelector('.classSection'));
      const code = text(table?.querySelector('.classAbbreviation')).replace(/:$/, '');
      const course = [code, number].filter(Boolean).join('–') || 'Section';
      const label = text(row.querySelector('.dore-registration-status'));
      const status = label || row.dataset.status || '';
      return {
        row, course, title: text(table?.querySelector('.classDescription')) || code || course,
        credits: amount(row.querySelector<HTMLSelectElement>('select[name*="credit" i], select[name*="unit" i]')?.selectedOptions[0]?.textContent
          ?? text(row.querySelector('.classHours'))),
        meetings: readMeetings(row), status, wait: /wait/i.test(status),
      };
    });
}

function overlaps(a: CourseRow, b: CourseRow) {
  return a.meetings.some((first) => b.meetings.some((second) =>
    first.start < second.end && second.start < first.end && first.days.some((day) => second.days.includes(day))));
}

function findClasses() {
  const search = document.getElementById('searchClassesContextMenuItem');
  if (search) activateYesControl(search);
  else activateYesControl(document.querySelector<HTMLAnchorElement>('#menuBar a[href*="SearchClasses"]'));
}

function clock(minutes: number) {
  const hours = Math.floor(minutes / 60);
  return (hours % 12 || 12) + ':' + String(minutes % 60).padStart(2, '0') + (hours < 12 ? ' AM' : ' PM');
}

function makePanel(title: string) {
  const panel = node('section', 'dore-signed-panel');
  panel.append(node('h2', '', title));
  return panel;
}

function makeTile(label: string) {
  const tile = node('div', 'dore-signed-tile');
  const value = node('strong');
  const note = node('span', 'dore-signed-muted');
  tile.append(node('span', 'dore-signed-label', label), value, note);
  return {
    tile,
    refresh(primary: string, secondary = '', attention = false) {
      update(value, primary);
      update(note, secondary);
      tile.toggleAttribute('data-attention', attention);
    },
  };
}

function makeCalendar(title: string) {
  const panel = makePanel(title);
  const content = node('div', 'dore-signed-calendar');
  const legend = node('div', 'dore-signed-legend');
  legend.append(node('span', '', 'Scheduled'), node('span', 'dore-signed-wait-key', 'Wait listed'));
  panel.append(legend, content);
  let oldSignature = '';
  let current: CourseRow[] = [];

  return {
    panel,
    refresh(rows: CourseRow[]) {
      current = rows;
      const blocks = rows.flatMap((entry) => entry.meetings.map((meeting, index) => ({
        entry, ...meeting, location: readMeetingLocation(entry.row, index),
      })));
      const signature = JSON.stringify([rows.map(({ course, title, wait }) => [course, title, wait]),
        blocks.map(({ days, start, end, location }) => [days, start, end, location])]);
      if (signature === oldSignature) return;
      oldSignature = signature;
      content.replaceChildren();
      if (!blocks.length) {
        content.append(node('p', 'dore-signed-muted', rows.length ? 'These classes have no scheduled meeting times.' : 'No scheduled classes to display.'));
        return;
      }
      const days = blocks.some((block) => block.days.some((day) => day >= 5)) ? 7 : 5;
      const first = Math.floor(Math.min(480, ...blocks.map((block) => block.start)) / 60) * 60;
      const last = Math.ceil(Math.max(960, ...blocks.map((block) => block.end)) / 60) * 60;
      const grid = node('div', 'dore-signed-calendar-grid');
      grid.style.setProperty('--dore-days', String(days));
      grid.style.setProperty('--dore-calendar-hours', String((last - first) / 60));
      const times = node('div', 'dore-signed-calendar-times');
      for (let time = first; time < last; time += 120) {
        const tick = node('span', '', clock(time).replace(':00', ''));
        tick.style.top = (time - first) / (last - first) * 100 + '%';
        times.append(tick);
      }
      grid.append(times);
      for (let day = 0; day < days; day += 1) {
        const column = node('div', 'dore-signed-calendar-day');
        const well = node('div', 'dore-signed-calendar-well');
        column.append(node('strong', '', DAYS[day].slice(0, 3)), well);
        const entries = blocks.filter((entry) => entry.days.includes(day)).sort((a, b) => a.start - b.start || a.end - b.end);
        const groups: { end: number; lanes: number[]; blocks: { entry: typeof entries[number]; lane: number }[] }[] = [];
        for (const entry of entries) {
          let group = groups[groups.length - 1];
          if (!group || entry.start >= group.end) {
            group = { end: entry.end, lanes: [], blocks: [] };
            groups.push(group);
          }
          const available = group.lanes.findIndex((end) => end <= entry.start);
          const lane = available === -1 ? group.lanes.length : available;
          group.lanes[lane] = entry.end;
          group.end = Math.max(group.end, entry.end);
          group.blocks.push({ entry, lane });
        }
        for (const { lanes, blocks: assigned } of groups) for (const { entry, lane } of assigned) {
          const rowIndex = rows.indexOf(entry.entry);
          const classBlock = action(entry.entry.course, () => {
            const row = current[rowIndex]?.row;
            if (!row) return;
            row.scrollIntoView({ block: 'center' });
            const prior = panel.closest('.dore-signed-dashboard')?.querySelector('[data-dore-schedule-highlight]');
            prior?.removeAttribute('data-dore-schedule-highlight');
            row.setAttribute('data-dore-schedule-highlight', '');
            row.querySelector<HTMLElement>('a, button, input, select')?.focus({ preventScroll: true });
          });
          classBlock.className = 'dore-signed-calendar-block';
          classBlock.title = entry.entry.title + ' · ' + DAYS[day] + ' ' + clock(entry.start) + '–' + clock(entry.end);
          if (entry.location) classBlock.dataset.doreLocation = entry.location;
          classBlock.append(node('span', '', entry.entry.wait ? 'Wait listed' : clock(entry.start)));
          classBlock.style.top = (entry.start - first) / (last - first) * 100 + '%';
          classBlock.style.height = (entry.end - entry.start) / (last - first) * 100 + '%';
          const overlaps = entries.filter((other) => !other.entry.wait && !entry.entry.wait && entry.start < other.end && other.start < entry.end);
          if (overlaps.length > 1) classBlock.dataset.conflict = '';
          if (lanes.length > 1) {
            classBlock.style.insetInlineStart = lane * 100 / lanes.length + '%';
            classBlock.style.insetInlineEnd = (lanes.length - lane - 1) * 100 / lanes.length + '%';
          }
          classBlock.toggleAttribute('data-wait', entry.entry.wait);
          well.append(classBlock);
        }
        grid.append(column);
      }
      content.append(grid);
      const unscheduled = rows.filter(({ meetings }) => !meetings.length).map(({ course }) => course);
      if (unscheduled.length) content.append(node('p', 'dore-signed-muted', 'No set time · ' + unscheduled.join(', ')));
    },
  };
}

function downloadCalendar(calendar: string) {
  const url = URL.createObjectURL(new Blob([calendar], { type: 'text/calendar;charset=utf-8' }));
  const download = document.createElement('a');
  download.href = url;
  download.download = 'yes-weekly-schedule.ics';
  download.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function printSchedule(panel: HTMLElement, term: string) {
  const schedule = panel.cloneNode(true) as HTMLElement;
  schedule.className = 'dore-schedule-print';
  if (term) schedule.querySelector('h2')?.after(node('p', '', term));
  for (const block of schedule.querySelectorAll<HTMLElement>('.dore-signed-calendar-block[data-dore-location]')) {
    block.append(node('span', 'dore-schedule-print-location', block.dataset.doreLocation));
  }
  document.body.append(schedule);
  window.addEventListener('afterprint', () => schedule.remove(), { once: true });
  window.print();
}

function readEnrollmentDate() {
  const container = document.getElementById('enrollmentClosestDate');
  if (!container) return '';
  const visibleMarkup = container.cloneNode(true) as HTMLElement;
  visibleMarkup.querySelectorAll('script, style, template, [hidden]').forEach((element) => element.remove());
  const scope = container.closest('#appointmentsContextMenuItem') ?? container;
  const year = text(scope.querySelector('.enrollmentYear')).match(/^\d{4}$/)?.[0];
  const date = /\b(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s*(0?[1-9]|[12]\d|3[01])(?:\s*,?\s*(\d{4}))?(?!\d)/i.exec(text(visibleMarkup));
  if (!date) return '';
  const month = date[1].slice(0, 3).toLowerCase();
  const label = month[0].toUpperCase() + month.slice(1) + ' ' + Number(date[2]);
  const displayYear = year ?? date[3];
  return displayYear ? label + ', ' + displayYear : label;
}

function createEnrollmentDatesDialog() {
  const dialog = node('dialog', 'dore-signed-dates-dialog');
  const header = node('header');
  const heading = node('h2', '', 'Enrollment dates');
  heading.id = 'dore-signed-dates-heading';
  dialog.setAttribute('aria-labelledby', heading.id);
  header.append(heading, action('Close', () => dialog.close()));
  const body = node('div', 'dore-signed-dates-body');
  body.setAttribute('aria-live', 'polite');
  dialog.append(header, body);
  let previous = '';
  let timeout: number | undefined;
  let trigger: HTMLElement | null = null;
  const observer = new MutationObserver(render);

  function render() {
    const source = document.getElementById('enrollmentDatesContainer');
    const tables = [...(source?.querySelectorAll('table') ?? [])]
      .filter((table) => !table.querySelector('table'))
      .map((table) => [...table.rows].map((row) => [...row.cells].map((cell) => {
        const copy = cell.cloneNode(true) as HTMLElement;
        copy.querySelectorAll('script, style, template, [hidden]').forEach((element) => element.remove());
        return { label: text(copy), span: cell.colSpan, head: cell.tagName === 'TH', tone: cell.className };
      })));
    const message = text(source?.querySelector('#enrollmentDatesMessage, #noResults'));
    const signature = JSON.stringify([tables, message]);
    if (signature === previous) return;
    previous = signature;
    if (!tables.length) {
      update(body, message || 'Loading enrollment dates…');
      return;
    }
    body.replaceChildren(...tables.map((rows) => {
      const table = node('table');
      const tbody = table.createTBody();
      for (const cells of rows) {
        const row = tbody.insertRow();
        for (const { label, span, head, tone } of cells) {
          const cell = node(head ? 'th' : 'td', tone, label);
          if (head) cell.scope = 'col';
          cell.colSpan = span;
          row.append(cell);
        }
      }
      return table;
    }));
  }

  function close() {
    observer.disconnect();
    if (timeout !== undefined) window.clearTimeout(timeout);
    timeout = undefined;
    trigger?.focus();
  }

  dialog.addEventListener('close', close);
  return {
    open(control: HTMLElement) {
      trigger = control;
      previous = '';
      if (!dialog.isConnected) document.body.append(dialog);
      if (!dialog.open) dialog.showModal();
      render();
      observer.observe(document.body, { childList: true, characterData: true, subtree: true });
      if (!body.querySelector('table')) {
        const native = document.querySelector<HTMLElement>('#enrollmentDatesLink, #appointmentsContextMenuItem .contextItemBody');
        activateYesControl(native);
        timeout = window.setTimeout(() => {
          if (!body.querySelector('table') && body.textContent === 'Loading enrollment dates…') {
            update(body, 'YES did not provide enrollment dates for this term.');
          }
        }, 7000);
      }
    },
    remove() {
      close();
      dialog.remove();
    },
  };
}

export function createRegistrationDashboard(list: HTMLElement, kind: Kind) {
  const isCart = kind === 'cart';
  const panelBody = list.closest<HTMLElement>('.carouselPanelBody') ?? list.querySelector<HTMLElement>('.carouselPanelBody');
  const slide = list.closest('.yui-carousel-element > li');
  if (!panelBody || !slide) return null;
  const nativeBody: HTMLElement = panelBody;
  const dashboard = node('div', 'dore-signed-dashboard');
  dashboard.dataset.kind = kind;
  const marker = document.createComment('Native YES panel');
  nativeBody.before(marker, dashboard);

  const band = node('section', 'dore-signed-band');
  const titles = node('div');
  const term = node('p', 'dore-signed-label');
  const title = node('h1', '', isCart ? 'Registration cart' : 'My classes');
  const termSelect = node('select');
  termSelect.setAttribute('aria-label', 'Term');
  titles.append(isCart ? term : termSelect, title);
  const bandActions = node('div', 'dore-signed-actions');
  const enrollmentWindow = node('p', 'dore-signed-window');
  const feedback = node('p', 'dore-signed-feedback');
  feedback.setAttribute('role', 'status');
  let loaded: CourseRow[] = [];
  const displayedBadges = new WeakMap<HTMLElement, Element>();
  if (isCart) {
    bandActions.append(enrollmentWindow);
  } else {
    const calendar = action('Add to calendar (.ics)', () => { void exportSchedule(); });
    async function exportSchedule() {
      const termCode = document.querySelector<HTMLSelectElement>('#selectedTerm')?.value ?? '';
      const enrolled = loaded.filter(({ status }) => /^enrolled$/i.test(status));
      if (!enrolled.length) {
        update(feedback, 'There are no enrolled classes to export.');
        return;
      }
      calendar.disabled = true;
      update(feedback, 'Reading meeting dates from YES…');
      try {
        const result = await buildScheduleCalendar(enrolled, termCode);
        if (!dashboard.isConnected || termCode !== (document.querySelector<HTMLSelectElement>('#selectedTerm')?.value ?? '')) {
          update(feedback, '');
          return;
        }
        if (!result.calendar) {
          update(feedback, 'YES did not provide dated meetings for these classes.');
          return;
        }
        downloadCalendar(result.calendar);
        update(feedback, result.skipped ? 'Calendar downloaded. ' + result.skipped
          + (result.skipped === 1 ? ' class had no dated meetings.' : ' classes had no dated meetings.') : 'Calendar downloaded.');
      } catch {
        update(feedback, 'Could not create the calendar file.');
      } finally {
        calendar.disabled = false;
      }
    }
    const print = action('Print', () => printSchedule(schedule.panel, text(termSelect.selectedOptions[0])));
    const share = action('Share link', () => {
      const url = new URL(location.href);
      url.search = '';
      url.searchParams.set('carouselPanelIndex', '2');
      url.hash = '';
      void navigator.clipboard.writeText(url.href).then(
        () => update(feedback, 'Link to My classes copied. It opens the viewer’s own YES page.'),
        () => update(feedback, 'Could not copy the link.'),
      );
    });
    bandActions.append(calendar, print, share);
  }
  band.append(titles, bandActions);

  const tileRow = node('div', 'dore-signed-stats');
  const fields = (isCart ? ['Holds', 'Credit hours', 'Needs attention', 'Ready to enroll']
    : ['Enrolled', 'Credit hours', 'Wait list', 'Next deadline']).map(makeTile);
  tileRow.append(...fields.map(({ tile }) => tile));
  const columns = node('div', 'dore-signed-columns');
  const main = node('section', 'dore-signed-main');
  const rail = node('aside', 'dore-signed-rail');
  const toolbar = node('header', 'dore-signed-toolbar');
  const heading = node('h2');
  const schedule = makeCalendar(isCart ? 'Your week' : 'Weekly schedule');
  if (isCart) schedule.panel.querySelector('.dore-signed-legend')?.remove();
  const empty = makePanel(isCart ? 'Your cart is empty.' : 'You’re not enrolled in any classes for this term.');
  empty.append(action('Find classes', findClasses));
  if (!isCart) empty.append(action('Go to cart', () => { openCart(); }));

  const tableLabels = node('div', 'dore-signed-table-labels');
  for (const label of isCart ? ['', 'Class', 'Meets', 'Credits', 'Check', 'Actions']
    : ['', 'Class', 'Meets', 'Credits', 'Status', 'Actions']) {
    tableLabels.append(node('span', '', label));
  }
  tableLabels.setAttribute('aria-hidden', 'true');
  toolbar.append(heading);
  const selectAll = document.createElement('input');
  selectAll.type = 'checkbox';
  const selectLabel = node('label', 'dore-signed-select-all');
  selectLabel.append(selectAll, node('span', '', 'Select eligible sections'));
  let pending = false;
  let validated = false;
  let eligible: CourseRow[] = [];
  let selected: CourseRow[] = [];
  let blocking = false;
  let sourceCart = list;
  const boxes = new Map<HTMLTableRowElement, HTMLInputElement>();

  async function applySelection(entries: CourseRow[], choose: boolean) {
    if (pending) return;
    pending = true;
    refresh();
    let failed = 0;
    try {
      for (const entry of entries) {
        const choice = choose ? entry.row.querySelector('.waitlistStatus') ? 'Waitlist If Full' : 'Enroll' : 'Do Not Enroll';
        if (!await setCartSelection(entry.row, choice)) failed += 1;
      }
    } finally {
      pending = false;
      if (failed) update(feedback, 'Review the YES enrollment menus for ' + failed + (failed === 1 ? ' section.' : ' sections.'));
      refresh();
    }
  }

  const validate = action('Validate all', () => {
    validated = true;
    refresh();
  });
  selectAll.addEventListener('change', () => { void applySelection(eligible, selectAll.checked); });
  if (isCart) toolbar.append(selectLabel, validate, action('+ Find more classes', findClasses));

  const commit = makePanel('Enroll');
  const commitRows = node('dl', 'dore-signed-facts');
  const commitValues = ['Enroll now', 'Join wait list', 'Credit hours after'].map((label) => {
    const value = node('dd');
    const entry = node('div');
    entry.append(node('dt', '', label), value);
    commitRows.append(entry);
    return value;
  });
  const enroll = action('Enroll', () => {
    refresh();
    const nativeSubmit = findSubmit(sourceCart);
    if (!selected.length || blocking || pending || !nativeSubmit) return;
    activateYesControl(nativeSubmit);
  });
  enroll.className = 'dore-signed-primary';
  commit.append(commitRows, enroll, node('p', 'dore-signed-muted', 'Unselected sections stay in your cart. YES confirms the result of each request.'));

  const keyDates = makePanel('Key dates');
  const dateList = node('dl', 'dore-signed-facts');
  const datesDialog = isCart ? null : createEnrollmentDatesDialog();
  const dateButton = (label: string) => {
    const control = action(label, () => datesDialog?.open(control));
    control.className = 'dore-signed-date-trigger';
    control.setAttribute('aria-haspopup', 'dialog');
    return control;
  };
  if (!isCart) fields[3].tile.append(dateButton('Enrollment dates'));
  keyDates.append(dateList, dateButton('View enrollment dates'));
  const requirements = makePanel('Counts toward');
  const requirementList = node('dl', 'dore-signed-facts');
  const audit = node('a', 'dore-signed-audit-link', 'Open degree audit');
  audit.href = 'https://sam.app.vanderbilt.edu/sam/degree-audit';
  audit.target = '_blank';
  audit.rel = 'noopener';
  requirements.append(requirementList, audit);
  const guidance = makePanel('Thinking about a change?');
  guidance.append(node('p', '', 'Use YES Swap to keep your current seat while YES checks the new section.'), action('Go to cart', () => { openCart(); }));
  const nativeActions = node('div', 'dore-enrolled-native-actions');
  const actionSlots = new Map<HTMLElement, Comment>();

  function arrangeEnrolledActions() {
    const books = nativeBody.querySelector<HTMLElement>('#bookNowIndicator');
    const drop = findEnrollmentDrop(nativeBody);
    if (!books || !drop || books.closest('form') !== drop.closest('form')) return;
    if (!nativeActions.isConnected) books.before(nativeActions);

    for (const control of [books, drop.closest<HTMLElement>('.yui-button') ?? drop]) {
      if (control.parentElement === nativeActions || !control.parentNode) continue;
      const slot = document.createComment('Native enrollment action');
      control.before(slot);
      actionSlots.set(control, slot);
      nativeActions.append(control);
    }
  }

  const waiting = makePanel('Wait list');
  const waitRows = node('ul', 'dore-signed-wait-list');
  waiting.append(waitRows);

  if (isCart) {
    main.append(toolbar, empty, tableLabels, nativeBody);
    rail.append(schedule.panel, commit);
  } else {
    main.append(schedule.panel, toolbar, empty, tableLabels, nativeBody, waiting);
    rail.append(keyDates, requirements, guidance);
  }
  columns.append(main, rail);
  dashboard.append(band, tileRow, feedback, columns);

  function updateFacts(parent: HTMLElement, data: [string, string][]) {
    const signature = JSON.stringify(data);
    if (parent.dataset.entries === signature) return;
    parent.dataset.entries = signature;
    parent.replaceChildren(...data.map(([label, value]) => {
      const row = node('div');
      row.append(node('dt', '', label), node('dd', '', value));
      return row;
    }));
  }

  function refresh() {
    sourceCart = (isCart ? nativeBody.querySelector<HTMLElement>('#StudentCartList_div') : document.querySelector<HTMLElement>('#StudentCartList_div')) ?? list;
    const memberList = document.querySelector<HTMLElement>('#carousel li:has(#enrolledCheckBox)');
    const source = isCart ? sourceCart : nativeBody;
    loaded = readRows(source);
    const memberRows = isCart ? readRows(memberList) : loaded;
    const enrolled = memberRows.filter(({ status }) => /^enrolled$/i.test(status));
    const wait = memberRows.filter((entry) => entry.wait);
    const nativeTerm = document.querySelector<HTMLSelectElement>('#selectedTerm');
    const termLabel = text(nativeTerm?.selectedOptions[0]);
    const enrolledHours = yesHours('enrolledHours');
    const waitingHours = yesHours('waitingHours');
    update(term, termLabel);
    if (!isCart && nativeTerm) {
      const termOptions = [...nativeTerm.options].map((option) => [option.value, text(option)] as const);
      const signature = JSON.stringify(termOptions);
      if (termSelect.dataset.options !== signature) {
        termSelect.dataset.options = signature;
        termSelect.replaceChildren(...termOptions.map(([value, label]) => new Option(label, value)));
      }
      termSelect.value = nativeTerm.value;
      termSelect.disabled = nativeTerm.disabled;
    }
    empty.hidden = loaded.length > 0;
    tableLabels.hidden = !loaded.length;
    for (const entry of loaded) {
      const classCell = entry.row.querySelector<HTMLElement>('.classSection');
      if (!classCell) continue;
      let display = classCell.querySelector<HTMLElement>('.dore-signed-class');
      if (!display) {
        display = node('span', 'dore-signed-class');
        display.dataset.doreCardPart = '';
        display.append(node('strong'), node('span'), node('small'));
        classCell.append(display);
      }
      update(display.children[0], [entry.course, classCell.dataset.doreSectionNumber].filter(Boolean).join(' · '));
      update(display.children[1], entry.title);
      const instructor = entry.row.querySelector('.classInstructor');
      update(display.children[2], [instructor && extractInstructorName(instructor), text(entry.row.querySelector('.classType'))]
        .filter(Boolean).join(' · '));
      const badge = instructor?.querySelector('.rmp-badge');
      if (displayedBadges.get(display) !== badge) {
        display.querySelector('.rmp-badge')?.remove();
        if (badge) {
          display.append(badge.cloneNode(true));
          displayedBadges.set(display, badge);
        } else displayedBadges.delete(display);
      }
    }

    if (!isCart) {
      arrangeEnrolledActions();
      const nextDeadline = document.querySelector<HTMLElement>('[data-next-deadline]')?.dataset.nextDeadline;
      const nextDate = readEnrollmentDate();
      const best = wait.map(({ row, course }) => ({ place: amount(row.dataset.waitlistPosition), course }))
        .filter((entry) => entry.place !== null).sort((a, b) => a.place! - b.place!)[0];
      fields[0].refresh(String(enrolled.length), 'Confirmed in YES');
      fields[1].refresh(enrolledHours === null ? '—' : String(enrolledHours), waitingHours ? '+ ' + waitingHours + ' on wait list' : '');
      fields[2].tile.hidden = !wait.length && !waitingHours;
      fields[2].refresh(best ? '#' + best.place : String(wait.length), best?.course || 'Sections on the wait list', true);
      fields[3].refresh(nextDeadline || nextDate || 'See YES', nextDeadline ? 'Academic deadline' : '');
      update(heading, 'Enrolled sections');
      schedule.refresh([...enrolled, ...wait]);
      updateFacts(dateList, [nextDeadline ? ['Next deadline', nextDeadline] : nextDate ? ['Enrollment dates', nextDate] : ['Term calendar', 'View in YES']]);
      const counts = enrolled.flatMap(({ row, course }) => row.dataset.requirement ? [[row.dataset.requirement, course] as [string, string]] : []);
      updateFacts(requirementList, counts.length ? counts : [['Requirement mapping', 'See Degree Audit']]);
      waiting.hidden = !wait.length;
      const signature = JSON.stringify(wait.map(({ course, title, row }) => [course, title, row.dataset.waitlistPosition]));
      if (waitRows.dataset.entries !== signature) {
        waitRows.dataset.entries = signature;
        waitRows.replaceChildren(...wait.map(({ course, title, row }) => {
          const item = node('li');
          const position = row.dataset.waitlistPosition;
          const identity = node('div', 'dore-signed-wait-identity');
          identity.append(node('strong', '', course), node('span', '', title));
          const controls = node('div', 'dore-signed-wait-actions');
          controls.append(node('span', 'dore-signed-pill', position ? 'Position ' + position : 'Wait listed'));
          controls.append(action('View section', () => {
            row.scrollIntoView({ block: 'center' });
            row.setAttribute('data-dore-schedule-highlight', '');
          }));
          item.append(identity, controls);
          return item;
        }));
      }
      return;
    }

    const nativeSubmit = findSubmit(sourceCart);
    const holdCount = amount(sourceCart.dataset.holdCount ?? document.querySelector<HTMLElement>('[data-hold-count]')?.dataset.holdCount);
    const maxCredits = amount(sourceCart.dataset.creditLimit ?? document.querySelector<HTMLElement>('[data-credit-limit]')?.dataset.creditLimit);
    const appointment = readEnrollmentDate();
    update(enrollmentWindow, nativeSubmit ? 'YES enrollment controls are available.' : appointment ? 'Enrollment dates · ' + appointment : 'Check your enrollment window in YES.');
    enrollmentWindow.toggleAttribute('data-open', Boolean(nativeSubmit));
    update(heading, loaded.length + (loaded.length === 1 ? ' class in your cart' : ' classes in your cart'));
    selected = loaded.filter(({ row }) => /^(?:Enroll|Waitlist If Full)$/.test(readCartSelection(row) ?? ''));
    const currentRows = new Set(loaded.map(({ row }) => row));
    for (const [row, box] of boxes) {
      if (!currentRows.has(row)) {
        box.remove();
        boxes.delete(row);
      }
    }
    const selectedCredits = selected.reduce((total, entry) => total + (entry.credits ?? 0), 0);
    const after = enrolledHours === null || selected.some(({ credits }) => credits === null) ? null : enrolledHours + selectedCredits;
    const overLimit = maxCredits !== null && after !== null && after > maxCredits;
    fields[0].refresh(holdCount === null ? 'Check YES' : holdCount === 0 ? 'None' : String(holdCount), holdCount ? 'Resolve holds in YES before enrolling' : 'Account holds', Boolean(holdCount));
    fields[1].refresh(after === null ? '—' : String(after), maxCredits === null ? 'Enrolled and selected' : 'of ' + maxCredits + ' max', overLimit);
    eligible = [];
    let ready = 0;
    let issues = 0;
    blocking = Boolean(holdCount) || overLimit;
    for (const entry of loaded) {
      const { row, course } = entry;
      const nativeChoice = readCartSelection(row);
      const active = selected.includes(entry);
      const consent = row.dataset.consentRequired;
      const prerequisite = row.dataset.prerequisiteMissing;
      const conflict = [...enrolled, ...selected].find((other) => other !== entry && overlaps(entry, other));
      const closed = Boolean(row.querySelector('.closedStatus, .cancelledStatus'));
      const waitOnly = Boolean(row.querySelector('.waitlistStatus'));
      const open = Boolean(row.querySelector('.availableStatus'));
      const firmBlock = Boolean(holdCount || consent || prerequisite || closed);
      const waitingSelected = nativeChoice === 'Waitlist If Full' && waitOnly;
      const isBlocking = firmBlock || Boolean(conflict && !waitingSelected) || Boolean(waitOnly && nativeChoice === 'Enroll');
      const caption = holdCount ? 'Account hold' : consent ? 'Needs permission' : prerequisite ? 'Prerequisite missing'
        : conflict && !waitingSelected ? 'Time conflict' : active && overLimit ? 'Over credit limit'
        : waitOnly ? 'Wait list' : closed ? 'Closed' : open ? 'Ready' : 'Check in YES';
      const detail = holdCount ? 'Resolve holds in YES.' : consent ? (consent === 'true' ? 'Consent required.' : consent)
        : prerequisite ? (prerequisite === 'true' ? 'Prerequisite required.' : prerequisite) : conflict && !waitingSelected ? 'Overlaps ' + conflict.course
        : active && overLimit ? 'Review the credit limit in YES.' : waitOnly ? 'Use Waitlist If Full to join the wait list.'
        : closed ? 'No open seats.' : open ? text(row.querySelector('.dore-seat-label')) : 'YES checks eligibility when you submit.';
      const statusCell = row.querySelector<HTMLElement>('[data-dore-registration-cell="status"]');
      if (statusCell) {
        let check = statusCell.querySelector<HTMLElement>('.dore-signed-check');
        if (!check) {
          check = node('div', 'dore-signed-check');
          check.dataset.doreCardPart = '';
          check.append(node('span', 'dore-signed-pill'), node('small'));
          statusCell.append(check);
        }
        update(check.firstElementChild!, caption);
        update(check.lastElementChild!, detail);
        check.toggleAttribute('data-attention', isBlocking || waitOnly || active && overLimit);
      }
      if (isBlocking) issues += 1;
      if (active && isBlocking) blocking = true;
      if (open && !isBlocking) ready += 1;
      const choiceCell = row.querySelector<HTMLElement>('[data-dore-registration-cell="choice"]');
      let checkbox = boxes.get(row);
      if (choiceCell && nativeChoice !== null && !checkbox) {
        checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.className = 'dore-signed-row-select';
        checkbox.dataset.doreCardPart = '';
        checkbox.setAttribute('aria-label', 'Select ' + course);
        const control = checkbox;
        checkbox.addEventListener('change', () => {
          const current = loaded.find((item) => item.row === row);
          if (current) void applySelection([current], control.checked);
        });
        choiceCell.append(checkbox);
        boxes.set(row, checkbox);
      }
      if (checkbox) {
        checkbox.checked = active;
        checkbox.disabled = pending || nativeChoice === null || firmBlock && !active;
      }
      if (choiceCell && nativeChoice !== null && (!isBlocking || active)) eligible.push(entry);
    }
    selectAll.disabled = pending || !eligible.length;
    selectAll.checked = eligible.length > 0 && eligible.every((entry) => selected.includes(entry));
    selectAll.indeterminate = selected.length > 0 && !selectAll.checked;
    fields[2].refresh(String(issues), issues ? 'Review the checks below' : 'No issues detected in the cart', issues > 0);
    fields[3].refresh(ready + ' of ' + loaded.length, 'Based on available seats and visible checks');
    const join = selected.filter(({ row }) => row.querySelector('.waitlistStatus') && readCartSelection(row) === 'Waitlist If Full');
    update(commitValues[0], String(selected.length - join.length));
    update(commitValues[1], String(join.length));
    update(commitValues[2], after === null ? '—' : String(after));
    enroll.disabled = pending || !nativeSubmit || !selected.length || blocking;
    update(enroll, !nativeSubmit ? 'Enrollment unavailable' : 'Enroll in ' + selected.length + ' selected');
    if (validated) update(feedback, issues ? issues + (issues === 1 ? ' section needs review.' : ' sections need review.')
      : 'No issues found in the available YES information.');
    schedule.refresh(enrolled);
  }

  termSelect.addEventListener('change', () => {
    const native = document.querySelector<HTMLSelectElement>('#selectedTerm');
    if (!native || native.disabled) return;
    native.value = termSelect.value;
    native.dispatchEvent(new Event('change', { bubbles: true }));
  });

  dashboard.addEventListener('change', (event) => {
    if (event.target instanceof Element && nativeBody.contains(event.target) && !event.target.matches('.dore-signed-row-select')) refresh();
  });
  dashboard.addEventListener('click', (event) => {
    if (event.target instanceof Element && nativeBody.contains(event.target)) requestAnimationFrame(refresh);
  });

  const header = slide.querySelector('.carouselPanelHeader');
  header?.classList.add('dore-has-signed-band');

  return {
    refresh,
    remove() {
      datesDialog?.remove();
      for (const [control, slot] of actionSlots) slot.replaceWith(control);
      nativeActions.remove();
      header?.classList.remove('dore-has-signed-band');
      if (marker.parentNode) marker.replaceWith(nativeBody);
      for (const row of nativeBody.querySelectorAll('[data-dore-schedule-highlight]')) row.removeAttribute('data-dore-schedule-highlight');
      dashboard.remove();
    },
  };
}

