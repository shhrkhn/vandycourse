import type { Meeting } from '../shared/planning';
import { readClassNumber, readMeetingLocation, readMeetingPattern } from './yes-selectors';

type ExportSection = {
  row: HTMLTableRowElement;
  course: string;
  title: string;
  meetings: Meeting[];
};

type DatedMeeting = Meeting & { first: number; last: number; location: string };

const DAY = 86_400_000;
const campusTime = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', timeZoneName: 'longOffset' });

function readDate(value: string) {
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  const local = /^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/.exec(value);
  if (!iso && !local) return null;
  const [yearText, monthText, dayText] = iso ? iso.slice(1) : [local![3], local![1], local![2]];
  const year = Number(yearText) + (yearText.length === 2 ? 2000 : 0);
  const month = Number(monthText) - 1;
  const day = Number(dayText);
  const date = new Date(Date.UTC(year, month, day));
  return date.getUTCMonth() === month && date.getUTCDate() === day ? date.getTime() : null;
}

function matchingLocation(section: ExportSection, meeting: Meeting) {
  const index = section.meetings.findIndex(({ days, start, end }) => start === meeting.start && end === meeting.end
    && days.length === meeting.days.length && days.every((day) => meeting.days.includes(day)));
  return readMeetingLocation(section.row, index);
}

async function readDatedMeetings(section: ExportSection, term: string): Promise<DatedMeeting[]> {
  const number = readClassNumber(section.row);
  if (number && term) {
    const params = new URLSearchParams({ classNumber: number, termCode: term, hideAddToCartButton: 'true' });
    const response = await fetch('/more/GetClassSectionDetail.action?' + params);
    if (!response.ok) return [];
    const details = new DOMParser().parseFromString(await response.text(), 'text/html');
    const meetings = [...details.querySelectorAll<HTMLTableRowElement>('table.meetingPatternTable tr')].flatMap((row) => {
      const [days, times, location, dates] = [...row.cells].map((cell) => cell.textContent?.trim() ?? '');
      if (!dates) return [];
      const meeting = readMeetingPattern(days, times);
      const [start, end] = dates.split(/\s*[-–—]\s*/).map(readDate);
      const last = end === undefined ? start : end;
      if (!meeting || start == null || last == null || start > last) return [];
      return [{ ...meeting, first: start, last, location: location || matchingLocation(section, meeting) }];
    });
    if (meetings.length) return meetings;
  }
  const start = readDate(section.row.dataset.startDate ?? '');
  const end = readDate(section.row.dataset.endDate ?? '');
  if (start == null || end == null || start > end) return [];
  return section.meetings.map((meeting, index) => ({
    ...meeting, first: start, last: end, location: readMeetingLocation(section.row, index),
  }));
}

function formatDate(timestamp: number) {
  return new Date(timestamp).toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
}

function toCampusUtc(date: number, minutes: number) {
  const wallTime = date + minutes * 60_000;
  const offset = (timestamp: number) => {
    const zone = campusTime.formatToParts(timestamp).find(({ type }) => type === 'timeZoneName')?.value ?? '';
    const parts = /GMT([+-])(\d{2}):(\d{2})/.exec(zone);
    if (!parts) throw new Error('Could not read the Nashville time offset.');
    return (parts[1] === '-' ? -1 : 1) * (Number(parts[2]) * 60 + Number(parts[3])) * 60_000;
  };
  const estimate = wallTime - offset(wallTime);
  return wallTime - offset(estimate);
}

function escapeText(value: string) {
  return value.replace(/[\\;,]/g, '\\$&').replace(/\r?\n/g, '\\n');
}

const encoder = new TextEncoder();

function foldLine(line: string) {
  let result = '';
  let bytes = 0;
  for (const character of line) {
    const size = encoder.encode(character).length;
    if (bytes + size > 75) {
      result += '\r\n ';
      bytes = 1;
    }
    result += character;
    bytes += size;
  }
  return result;
}

export async function buildScheduleCalendar(sections: ExportSection[], term: string) {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//VandyCourse//YES weekly schedule//EN', 'CALSCALE:GREGORIAN'];
  const stamp = formatDate(Date.now());
  const included = new Set<string>();
  let skipped = 0;
  const dated = await Promise.all(sections.map((section) => readDatedMeetings(section, term).catch(() => [])));

  for (const [index, { row, course, title }] of sections.entries()) {
    const id = readClassNumber(row) ?? index;
    let added = false;
    for (const { first, last, days, start, end, location } of dated[index]) {
      for (let date = first; date <= last; date += DAY) {
        const day = (new Date(date).getUTCDay() + 6) % 7;
        if (!days.includes(day)) continue;
        const begins = formatDate(toCampusUtc(date, start));
        const finishes = formatDate(toCampusUtc(date, end));
        const key = [term, id, begins, finishes].join('-');
        added = true;
        if (included.has(key)) continue;
        included.add(key);
        lines.push('BEGIN:VEVENT', 'UID:' + key + '@vandycourse', 'DTSTAMP:' + stamp, 'DTSTART:' + begins, 'DTEND:' + finishes,
          'SUMMARY:' + escapeText(course + ' · ' + title));
        if (location) lines.push('LOCATION:' + escapeText(location));
        lines.push('END:VEVENT');
      }
    }
    if (!added) skipped += 1;
  }

  return { calendar: included.size ? [...lines, 'END:VCALENDAR', ''].map(foldLine).join('\r\n') : '', skipped };
}

