/* docs/demo/seed-data.js
 *
 * Fabricated course + Rate My Professors data for the static demo page.
 * Loaded as a classic <script> (no modules, no bundler) and exposes the
 * global `SEED_COURSES`. See SPEC.md section 8.
 *
 * EVERY instructor name below is invented. None of them is a real Vanderbilt
 * instructor, and every rating / difficulty / count figure is made up for
 * demonstration only. Building and room names are real campus buildings,
 * which is fine -- only *people* must be fictional. Do not "improve" realism
 * by substituting real faculty names (SPEC.md section 9).
 */

/* eslint-disable no-unused-vars */
const SEED_COURSES = [
  { id: "c1", code: "CS 3251",  section: "01", title: "Intermediate Software Design",
    instructor: "Dr. Marlowe Ashfield",  times: "MWF 10:10–11:00a", room: "Featheringill 134", hours: 3,
    rmp: { rating: 4.4, difficulty: 3.2, count: 118 } },

  { id: "c2", code: "CS 4260",  section: "01", title: "Artificial Intelligence",
    instructor: "Dr. Priya Venkatraman-Hale", times: "TR 1:15–2:30p", room: "FGH 236", hours: 3,
    rmp: { rating: 3.6, difficulty: 4.1, count: 74 } },

  { id: "c3", code: "MATH 2410", section: "02", title: "Methods of Linear Algebra",
    instructor: "Dr. Oswin Beckett",  times: "MWF 9:05–9:55a",  room: "Stevenson 1206", hours: 3,
    rmp: { rating: 2.8, difficulty: 3.9, count: 203 } },

  { id: "c4", code: "CS 2201",  section: "03", title: "Program Design and Data Structures",
    instructor: "Dr. Talia Nordgren",  times: "TR 9:30–10:45a", room: "Featheringill 129", hours: 3,
    rmp: { rating: 4.9, difficulty: 2.7, count: 156 } },

  { id: "c5", code: "PHYS 1601", section: "01", title: "General Physics I",
    instructor: "Dr. Ignatius Cravenhurst", times: "MWF 11:15–12:05p", room: "Stevenson 4309", hours: 3,
    rmp: { rating: 3.1, difficulty: 4.4, count: 91 } },

  { id: "c6", code: "CS 3270",  section: "01", title: "Principles of Operating Systems",
    instructor: "Dr. Suri Adewale",   times: "TR 2:45–4:00p",  room: "FGH 134", hours: 3,
    rmp: { rating: 4.0, difficulty: 3.8, count: 62 } },

  { id: "c7", code: "ECON 1010", section: "05", title: "Principles of Macroeconomics",
    instructor: "Prof. Delphine Q. Waybright", times: "MW 3:10–4:25p", room: "Calhoun 105", hours: 3,
    rmp: { rating: 3.4, difficulty: 3.0, count: 240 } },

  // rev 3: no RMP profile found -> renders the rmp-none "No RMP" badge (SPEC 5.2).
  // Keep this row. The demo must show the failure state, not only the happy path.
  { id: "c8", code: "CS 1101",  section: "07", title: "Programming and Problem Solving",
    instructor: "Dr. Wendell Okonkwo-Bly", times: "TR 11:00–12:15p", room: "Featheringill room 118", hours: 3,
    rmp: null },
];
