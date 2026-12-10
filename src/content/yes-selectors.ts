import type { Catalog, Meeting } from '../shared/planning';

// =============================================================================
// YES-SPECIFIC SELECTORS
// All Vanderbilt YES DOM knowledge lives here. When YES changes its markup,
// update only this file.
// =============================================================================

export const YES_CONFIG = {
  /**
   * Selector for the element that wraps all course-search results.
   * The MutationObserver is anchored here.
   * UPDATE THIS when YES changes its results container.
   */
  resultsContainer: '#searchClassSectionsResults',

  /**
   * Selector for individual instructor name elements within a result row.
   * These are the elements that will receive an RMP badge.
   * UPDATE THIS when YES changes how instructor names are rendered.
   *
   * Matches: <td class="classInstructor">Last, First M.</td>
   */
  instructorCell: 'td.classInstructor',

  /** Data attribute stamped on elements we have already handled. */
  processedAttr: 'data-rmp-done',
} as const;

/**
 * Extracts the instructor's display name from an element matched by
 * YES_CONFIG.instructorCell.
 *
 * YES may wrap the name in a child <span>, <a>, or similar — adjust here.
 * Returns null if the element contains no usable text.
 */
export function extractInstructorName(el: Element): string | null {
  // YES wraps names in whitespace-heavy text nodes; collapse all whitespace.
  const original = el.cloneNode(true) as Element;
  original.querySelectorAll('.rmp-badge').forEach((badge) => badge.remove());
  const text = (original.textContent ?? '').replace(/\s+/g, ' ').trim();
  return text || null;
}

const DAY_CODES = ['M', 'T', 'W', 'R', 'F', 'S', 'U'];

function readClock(clock: string): number | null {
  const match = /^(\d{1,2}):([0-5]\d)\s*([ap])(?:\.?m\.?)?$/i.exec(clock);
  if (!match || Number(match[1]) < 1 || Number(match[1]) > 12) return null;
  return (Number(match[1]) % 12) * 60 + Number(match[2]) + (match[3].toLowerCase() === 'p' ? 720 : 0);
}

function meetingLines(cell: Element | null): string[] | undefined {
  if (!cell) return undefined;
  const copy = cell.cloneNode(true) as Element;
  for (const br of copy.querySelectorAll('br')) br.replaceWith('\n');
  for (const line of copy.querySelectorAll(':scope > div, :scope > p')) line.after('\n');
  return copy.textContent?.trim().split(/\n+/).map((line) => line.trim()).filter(Boolean);
}

export function readMeetingPattern(days: string, times: string): Meeting | null {
  const codes = days.trim().toUpperCase();
  if (!/^[MTWRFSU]+$/.test(codes)) return null;
  const [startText, endText, extra] = times.split(/\s*[-–—]\s*/);
  const start = readClock(startText.trim());
  const end = readClock(endText?.trim() ?? '');
  if (extra !== undefined || start === null || end === null || end <= start) return null;
  return { days: [...new Set([...codes].map((day) => DAY_CODES.indexOf(day)))], start, end };
}

export function readClassNumber(row: HTMLTableRowElement): string | undefined {
  return row.querySelector('.classSection')?.id.match(/^(?:classNumber_)?(\d{4,})$/i)?.[1]
    ?? row.querySelector<HTMLInputElement>('input[name$=".classNumber"]')?.value;
}

export function readMeetingLocation(row: HTMLTableRowElement, index: number): string {
  const location = meetingLines(row.querySelector('.classBuilding'))?.[index] ?? '';
  return /^TBA$|^TBD$|^To be announced$/i.test(location) ? '' : location;
}

export function readMeetings(row: HTMLTableRowElement): Meeting[] {
  const dayLines = meetingLines(row.querySelector('.classMeetingDays'));
  const timeLines = meetingLines(row.querySelector('.classMeetingTimes'));
  if (!dayLines || !timeLines || dayLines.length !== timeLines.length) return [];

  const meetings: Meeting[] = [];
  for (const [index, line] of dayLines.entries()) {
    const meeting = readMeetingPattern(line, timeLines[index]);
    if (!meeting) return [];
    meetings.push(meeting);
  }
  return meetings;
}

export function readEnrollmentStatus(cell: Element | null | undefined): 'Enrolled' | 'Wait listed' | 'Dropped' | '' {
  const image = cell?.querySelector('img');
  const hint = [image?.alt, image?.title, image?.getAttribute('src'), cell?.getAttribute('title'), cell?.getAttribute('class')]
    .filter(Boolean).join(' ');
  if (/wait[ -]?list|waiting/i.test(hint)) return 'Wait listed';
  if (/dropped|cancelled/i.test(hint)) return 'Dropped';
  return /enrolled|status[ _-]?check|check[ _-]?mark|\/check\.(?:gif|png|svg)/i.test(hint) ? 'Enrolled' : '';
}

export function findEnrollmentDrop(scope: Element): HTMLElement | undefined {
  return [...scope.querySelectorAll<HTMLElement>('button, input[type="button"], input[type="submit"], a[href]')]
    .find((control) => {
      const label = control instanceof HTMLInputElement ? control.value : control.textContent ?? '';
      return !control.closest('.classTable, .classActions') && /^drop(?: selected)?(?: classes| courses)?$/i.test(label.trim());
    });
}

export function readSectionText(cell: Element | null | undefined): string {
  const text = cell?.textContent ?? '';
  const summary = cell?.querySelector('.dore-signed-class')?.textContent;
  return (summary && text.endsWith(summary) ? text.slice(0, -summary.length) : text).trim();
}

export function readCatalog(results: Element): Catalog | null {
  const term = document.querySelector<HTMLSelectElement>('#selectedTerm');
  const label = term?.selectedOptions[0]?.textContent?.trim();
  if (!term?.value || !label) return null;

  const sections: Catalog['sections'] = [];
  for (const row of results.querySelectorAll<HTMLTableRowElement>('tr.classRow')) {
    const table = row.closest('table.classTable');
    const course = table?.querySelector('.classAbbreviation')?.textContent?.trim().replace(/:$/, '');
    const sectionCell = row.querySelector('.classSection');
    const id = sectionCell?.id;
    const section = readSectionText(sectionCell);
    if (!id || !course || !section) continue;

    const instructorCell = row.querySelector(YES_CONFIG.instructorCell);
    sections.push({
      id,
      course,
      section,
      title: table?.querySelector('.classDescription')?.textContent?.trim() ?? '',
      type: row.querySelector('.classType')?.textContent?.trim() ?? '',
      instructor: (instructorCell && extractInstructorName(instructorCell)) ?? '',
      meetings: readMeetings(row),
    });
  }
  return { term: term.value, label, sections };
}
