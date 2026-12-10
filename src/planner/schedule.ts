import type { Meeting, RatedSection, ScheduleRequest, ScheduleResult } from '../shared/planning';

const NEUTRAL_RATING = 3;
const MAX_RESULTS = 3;
const SEARCH_LIMIT = 200_000;

function points(section: RatedSection): number {
  return Math.round((section.rating ?? NEUTRAL_RATING) * 100);
}

function overlaps(a: Meeting, b: Meeting): boolean {
  return a.start < b.end && b.start < a.end && a.days.some((day) => b.days.includes(day));
}

export function buildSchedules({ sections, availability, count }: ScheduleRequest): ScheduleResult {
  const byCourse = new Map<string, RatedSection[]>();
  for (const section of sections) {
    if (!section.meetings.length || !section.meetings.every((meeting) => meeting.days.every((day) => {
      const window = availability[day];
      return window && meeting.start >= window.start && meeting.end <= window.end;
    }))) continue;
    const group = byCourse.get(section.course) ?? [];
    group.push(section);
    byCourse.set(section.course, group);
  }

  const courses = [...byCourse.values()]
    .map((group) => group.sort((a, b) => points(b) - points(a) || a.id.localeCompare(b.id)))
    .sort((a, b) => points(b[0]) - points(a[0]) || a.length - b.length || a[0].course.localeCompare(b[0].course));
  const bestScores = [0];
  for (const course of courses) bestScores.push(bestScores[bestScores.length - 1] + points(course[0]));

  const chosen: RatedSection[] = [];
  const ranked: { sections: RatedSection[]; score: number; rated: number }[] = [];
  let steps = 0;
  let exhaustive = true;

  function search(index: number, score: number, rated: number) {
    if (++steps > SEARCH_LIMIT) {
      exhaustive = false;
      return;
    }
    const remaining = count - chosen.length;
    if (remaining === 0) {
      ranked.push({ sections: [...chosen], score, rated });
      ranked.sort((a, b) => b.score - a.score || b.rated - a.rated);
      if (ranked.length > MAX_RESULTS) ranked.pop();
      return;
    }
    if (courses.length - index < remaining) return;
    const cutoff = ranked[MAX_RESULTS - 1];
    const ceiling = score + bestScores[index + remaining] - bestScores[index];
    if (cutoff && (ceiling < cutoff.score || (ceiling === cutoff.score && rated + remaining <= cutoff.rated))) return;

    for (const candidate of courses[index]) {
      if (chosen.some((section) => section.meetings.some((a) => candidate.meetings.some((b) => overlaps(a, b))))) {
        continue;
      }
      chosen.push(candidate);
      search(index + 1, score + points(candidate), rated + Number(candidate.rating !== null));
      chosen.pop();
      if (!exhaustive) return;
    }
    search(index + 1, score, rated);
  }

  if (Number.isInteger(count) && count > 0) search(0, 0, 0);
  return { schedules: ranked.map((result) => result.sections), eligibleCourses: courses.length, exhaustive };
}
