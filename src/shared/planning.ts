import type { CartSnapshot } from './registration';

export const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const;
export const YES_SEARCH_URL = 'https://more.app.vanderbilt.edu/more/SearchClasses!input.action';
export const CATALOG_PREFIX = 'plan_term_';
export const ENROLLMENT_REMINDER = 'enrollment-reminder';

export interface Meeting {
  days: number[];
  start: number;
  end: number;
}

export interface Section {
  id: string;
  course: string;
  title: string;
  section: string;
  type: string;
  instructor: string;
  meetings: Meeting[];
}

export interface Catalog {
  term: string;
  label: string;
  sections: Section[];
}

export const CHART_READ_CART = 'chart-read-cart';
export const CHART_APPLY_SCHEDULE = 'chart-apply-schedule';

export interface ChartCart {
  document: string;
  snapshot: CartSnapshot;
  catalog: Catalog;
}

export interface ChartSelection {
  document: string;
  snapshot: CartSnapshot;
  keep: string[];
}

export type ChartCartResponse = { cart: ChartCart } | { error: string };
export type ChartApplyResponse = { removed: number; error?: string };

export interface RatedSection extends Section {
  rating: number | null;
}

export type Availability = Array<{ start: number; end: number } | null>;

export interface ScheduleRequest {
  sections: RatedSection[];
  availability: Availability;
  count: number;
}

export interface ScheduleResult {
  schedules: RatedSection[][];
  eligibleCourses: number;
  exhaustive: boolean;
}

