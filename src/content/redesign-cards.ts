import { activateYesControl } from './yes-control';
import { readClassNumber, readEnrollmentStatus } from './yes-selectors';
import type { Meeting } from '../shared/planning';

const DAYS = 'MTWRFSU';
const COLUMN_LABELS = ['Section', 'Meets', 'Instructor', 'Availability', 'Action'];

function cardPart<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text = '') {
  const part = document.createElement(tag);
  part.className = className;
  part.dataset.doreCardPart = '';
  part.textContent = text;
  return part;
}

function cellText(row: Element, selector: string) {
  return row.querySelector(selector)?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
}

function clock(minutes: number, includePeriod: boolean) {
  const hour = Math.floor(minutes / 60);
  const minute = String(minutes % 60).padStart(2, '0');
  return (hour % 12 || 12) + ':' + minute + (includePeriod ? (hour < 12 ? ' AM' : ' PM') : '');
}

export function formatCardMeeting({ days, start, end }: Meeting) {
  return days.map((day) => DAYS[day]).join('') + ' · '
    + clock(start, (start < 720) !== (end < 720)) + '–' + clock(end, true);
}

export function decorateCourseCard(card: HTMLTableElement, rows: HTMLTableRowElement[], columns = COLUMN_LABELS) {
  const heading = card.querySelector<HTMLElement>('td.classHeader .classHeaderRounded, td.classHeader');
  if (!heading || !rows.length) return;
  const headerRow = heading.closest('tr');
  if (headerRow && !card.querySelector('.dore-card-columns')) {
    const headings = cardPart('tr', 'dore-card-columns');
    for (const title of columns) {
      const column = document.createElement('th');
      column.scope = 'col';
      column.textContent = title;
      headings.append(column);
    }
    const shim = headerRow.nextElementSibling;
    (shim?.matches('.classTableShim') ? shim : headerRow).after(headings);
  }

  const sectionDetails = card.querySelector<HTMLAnchorElement>('.classAvailability a');
  const courseDetails = heading.querySelector<HTMLAnchorElement>('a[title*="detail" i], a[href*="CourseDetail"]');
  if ((courseDetails || sectionDetails) && !heading.querySelector('.dore-card-details')) {
    const details = cardPart('button', 'dore-card-details', courseDetails ? 'Course details' : 'Section details');
    details.type = 'button';
    details.addEventListener('click', (event) => {
      event.stopPropagation();
      const current = courseDetails?.isConnected ? courseDetails : card.querySelector<HTMLAnchorElement>('.classAvailability a');
      activateYesControl(current);
    });
    heading.append(details);
  }

  const description = card.dataset.description?.trim();
  if (description && !heading.querySelector('.dore-card-description')) {
    heading.append(cardPart('p', 'dore-card-description', description));
  }

  const hours = rows.map((row) => cellText(row, '.classHours'));
  const types = rows.map((row) => cellText(row, '.classType'));
  const commonHours = hours[0] && hours.every((value) => value === hours[0]) ? hours[0] : '';
  const commonType = types[0] && types.every((value) => value === types[0]) ? types[0] : '';
  card.toggleAttribute('data-dore-common-hours', Boolean(commonHours));
  card.toggleAttribute('data-dore-common-type', Boolean(commonType));
  const metadata = [
    commonHours.replace(/^(\d+(?:\.\d+)?)\s*(?:hrs?|hours?)\.?$/i, (_, value: string) => {
      const hours = Number(value);
      return hours + (hours === 1 ? ' credit hour' : ' credit hours');
    }),
    commonType,
    card.dataset.prerequisites?.trim() ? 'Prereq: ' + card.dataset.prerequisites.trim() : '',
  ].filter(Boolean);
  const previous = heading.querySelector('.dore-card-tags');
  if (JSON.stringify(metadata) === previous?.getAttribute('data-values')) return;
  previous?.remove();
  if (!metadata.length) return;
  const tags = cardPart('div', 'dore-card-tags');
  tags.dataset.values = JSON.stringify(metadata);
  for (const value of metadata) {
    const tag = document.createElement('span');
    tag.textContent = value;
    tags.append(tag);
  }
  heading.append(tags);
}

function decorateSectionNumber(row: HTMLTableRowElement) {
  const section = row.querySelector<HTMLElement>('.classSection');
  const id = readClassNumber(row);
  if (id && section) section.dataset.doreSectionNumber = '#' + id;
}

export function decorateSectionCard(row: HTMLTableRowElement, meetings: Meeting[]) {
  decorateSectionNumber(row);
  const previous = row.querySelector('.dore-card-meeting');
  const timing = meetings.map(formatCardMeeting).join('\n');
  if (timing && previous?.textContent !== timing) {
    previous?.remove();
    row.append(cardPart('td', 'dore-card-meeting', timing));
  }

  const actionCell = row.querySelector('.classActions');
  if (!actionCell) return;
  for (const control of actionCell.querySelectorAll<HTMLElement>('button, a')) {
    const icon = control.querySelector('img');
    const previousLabel = control.querySelector('.dore-card-action-label');
    const nativeText = control.textContent?.replace(previousLabel?.textContent ?? '', '');
    const label = [control.title, control.getAttribute('aria-label'), icon?.alt, icon?.title, nativeText]
      .filter(Boolean).join(' ');
    const state = /\b(?:already in (?:the )?cart|added to (?:the )?cart)\b/i.test(label) || /^added$/i.test(label)
      ? 'added' : /\b(?:add to (?:the )?cart|save (?:this )?(?:class|section)|add)\b/i.test(label) ? 'add' : '';
    if (!state) {
      if (control.hasAttribute('data-dore-add-action')) {
        control.removeAttribute('data-dore-add-action');
        previousLabel?.remove();
      }
      continue;
    }
    if (control.dataset.doreAddAction !== state) control.dataset.doreAddAction = state;
    const text = state === 'added' ? 'Added' : '+ Add';
    if (previousLabel && previousLabel.textContent !== text) previousLabel.textContent = text;
    if (!previousLabel) control.append(cardPart('span', 'dore-card-action-label', text));
  }
}

const imageActionControls = new WeakSet<HTMLElement>();

export function decorateRegistrationActions(row: HTMLTableRowElement, waiting: boolean, swapPicker = false) {
  const actions = row.querySelector('.classActions');
  for (const control of actions?.querySelectorAll<HTMLElement>('a, button') ?? []) {
    const image = control.querySelector('img');
    if (!image) continue;
    const behavior = [control.getAttribute('onclick'), image.getAttribute('onclick'), control.getAttribute('href'), image.getAttribute('src'),
      control.id, image.id].filter(Boolean).join(' ');
    const label = [control.title, control.getAttribute('aria-label'), image.title, image.alt].filter(Boolean).join(' ');
    const hint = behavior + ' ' + label;
    const conditionalDrop = /drop[\s_-]*(?:if|upon|when)[\s_-]*enroll|SelectDropIfEnrolledClass/i.test(hint)
      || (waiting && (/showEditEnrolledClassSectionPanel|showEditEnrollment/i.test(behavior)
        || /(?:select|choose|edit|change).*(?:class|section).*to drop/i.test(label)));
    const action = conditionalDrop ? 'Drop if enrolled'
      : /swap|exchange/i.test(hint) ? (swapPicker ? 'Select' : 'Swap')
      : /removeStudentClass|removeFromCart|\bremove\b/i.test(hint) ? 'Remove'
      : /dropEnrolledClassSection|\bdrop\b/i.test(hint) ? 'Drop' : '';
    if (!action) continue;
    let displayed = control.querySelector<HTMLElement>('.dore-signed-row-action');
    if (!displayed) {
      displayed = cardPart('span', 'dore-signed-row-action');
      if (image.hasAttribute('onclick') && !control.hasAttribute('onclick') && !imageActionControls.has(control)) {
        control.addEventListener('click', (event) => {
          if (event.target === image || !control.querySelector('.dore-signed-row-action')) return;
          event.preventDefault();
          event.stopPropagation();
          activateYesControl(image);
        });
        imageActionControls.add(control);
      }
      control.append(displayed);
    }
    if (displayed.textContent !== action) displayed.textContent = action;
  }
}

const REGISTRATION_COLUMNS = ['', 'Section', 'Meets', 'Instructor', 'Status', 'Actions'];

export function decorateRegistrationCards(list: HTMLElement, kind: 'cart' | 'enrolled', readMeetings: (row: HTMLTableRowElement) => Meeting[]) {
  list.dataset.doreRegistrationList = kind;
  let rowNumber = 0;
  for (const card of list.querySelectorAll<HTMLTableElement>('table.classTable')) {
    const rows = [...card.querySelectorAll<HTMLTableRowElement>('tr.classRow')].filter((row) => row.closest('table') === card);
    if (!rows.length) continue;
    card.dataset.doreRegistrationCard = kind;
    decorateCourseCard(card, rows, REGISTRATION_COLUMNS);
    for (const row of rows) {
      const visible = !row.hidden && row.style.display !== 'none';
      const striped = visible && rowNumber++ % 2 === 1;
      row.toggleAttribute('data-dore-registration-stripe', striped);
      const noteSelector = 'tr:not(.classRow, .classTableShim, .dore-card-columns):not(:has(.classHeader))';
      for (let note = row.nextElementSibling; note?.matches(noteSelector); note = note.nextElementSibling) {
        note.toggleAttribute('data-dore-registration-stripe', striped);
      }
      decorateSectionNumber(row);
      for (const cell of row.cells) {
        const area = cell.matches('.classSection') ? 'section'
          : cell.matches('.classMeetingDays') ? 'days'
          : cell.matches('.classMeetingTimes') ? 'time'
          : cell.matches('.classBuilding') ? 'room'
          : cell.matches('.classInstructor') ? 'instructor'
          : cell.matches('.classHours') ? 'hours'
          : cell.matches('.classType') ? 'format'
          : cell.matches('.classActions') ? 'actions'
          : cell.matches('.classSelection') || cell.querySelector('.enrollmentMenuDiv, .classSelection, input[type="checkbox"]')
            || [...cell.querySelectorAll('select')].some((select) => [...select.options].some((option) => option.text.trim() === 'Do Not Enroll')) ? 'choice'
          : cell.matches('.classAvailability, .classStatus') || (kind === 'enrolled' && cell.querySelector('img[alt], img[title]')) ? 'status'
          : '';
        if (area && cell.dataset.doreRegistrationCell !== area) cell.dataset.doreRegistrationCell = area;
      }

      const timeCell = row.querySelector<HTMLElement>('.classMeetingTimes');
      const timing = readMeetings(row).map(formatCardMeeting).join('\n');
      if (timing && timeCell && timeCell.dataset.doreMeetingSummary !== timing) {
        timeCell.dataset.doreMeetingSummary = timing;
      }



      let waiting = false;
      if (kind === 'enrolled') {
        const status = row.querySelector<HTMLElement>('[data-dore-registration-cell="status"]');
        const name = readEnrollmentStatus(status);
        waiting = name === 'Wait listed';
        const current = status?.querySelector('.dore-registration-status');
        if (current?.textContent !== name) {
          current?.remove();
          if (name && status) {
            const label = cardPart('span', 'dore-registration-status', name);
            label.dataset.status = name === 'Wait listed' ? 'waiting' : name.toLowerCase();
            status.append(label);
          }
        }
      }
      decorateRegistrationActions(row, waiting);
    }
  }
}

export function removeCourseCardParts(results: HTMLElement) {
  for (const part of results.querySelectorAll('[data-dore-card-part], .dore-seat-label, .dore-seat-track')) part.remove();
  for (const card of results.querySelectorAll('table.classTable')) {
    card.removeAttribute('data-dore-common-hours');
    card.removeAttribute('data-dore-common-type');
  }
  for (const attribute of ['data-dore-add-action', 'data-dore-section-number', 'data-dore-registration-card', 'data-dore-registration-cell', 'data-dore-meeting-summary', 'data-dore-seat', 'data-dore-registration-stripe']) {
    for (const node of results.querySelectorAll('[' + attribute + ']')) node.removeAttribute(attribute);
  }
  results.removeAttribute('data-dore-registration-list');
}

