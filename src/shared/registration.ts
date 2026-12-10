export const REGISTRATION_KEY = 'scheduled-registration';
export const SHOW_ENROLLMENT_KEY = 'show-yes-enrollment';
export const REGISTRATION_PREPARE = 'registration-prepare';
export const REGISTRATION_DOCUMENT = 'registration-document';
export const REGISTRATION_OPEN_CART = 'registration-open-cart';
export const CENTRAL_TIME = 'America/Chicago';
export const SUBMISSION_GRACE_MS = 90_000;

export const CART_ACTIONS = ['Do Not Enroll', 'Enroll', 'Waitlist If Full'] as const;
export type CartAction = typeof CART_ACTIONS[number];

export interface CartSection {
  id: string;
  label: string;
  course?: string;
}

export interface CartSnapshot {
  term: string;
  sections: CartSection[];
}

export type RegistrationOutcome = 'enrolled' | 'waitlisted' | 'review' | 'failed' | 'cancelled';

export interface RegistrationPlan {
  id: string;
  tabId: number;
  cart: CartSnapshot;
  choices: CartAction[];
  when: number;
  stage: 'armed' | 'opening' | 'selecting' | 'submitting' | 'finished';
  beforeReload?: string;
  document?: string;
  result?: string;
  outcome?: RegistrationOutcome;
}

export type RegistrationMessage =
  | { type: 'REGISTRATION_STATE' }
  | { type: 'REGISTRATION_ARM'; cart: CartSnapshot; choices: CartAction[]; when: number }
  | { type: 'REGISTRATION_NOW'; cart: CartSnapshot; choices: CartAction[]; document: string }
  | { type: 'REGISTRATION_APPLY_SCHEDULE'; tabId: number; selection: import('./planning').ChartSelection }
  | { type: 'REGISTRATION_CANCEL' }
  | { type: 'REGISTRATION_FOCUS' }
  | { type: 'REGISTRATION_READY'; cart: CartSnapshot; document: string }
  | { type: 'REGISTRATION_SUBMIT'; cart: CartSnapshot; document: string; id: string }
  | { type: 'REGISTRATION_RESULT'; id: string; result: string; document: string; outcome?: RegistrationOutcome };

export function anchorStatus(plan?: RegistrationPlan): string {
  if (plan?.stage === 'armed') return 'Anchor Ready';
  if (plan?.stage === 'opening' || plan?.stage === 'selecting') return 'Preparing cart';
  if (plan?.stage === 'submitting') return 'Standing By';
  if (plan?.outcome === 'enrolled') return 'Anchored';
  if (plan?.outcome === 'waitlisted') return 'Waitlisted';
  if (plan?.outcome === 'failed') return 'Anchor Dragged';
  return plan?.stage === 'finished' && plan.outcome !== 'cancelled' ? 'Check YES' : 'Drop Anchor';
}

export function cartMatches(a: CartSnapshot, b: CartSnapshot): boolean {
  return a.term === b.term && a.sections.length === b.sections.length
    && a.sections.every((section, index) => section.id === b.sections[index].id);
}

const clock = new Intl.DateTimeFormat('en-CA', {
  timeZone: CENTRAL_TIME, year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

export function centralDateTime(value: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null;
  const wallTime = Date.parse(value + ':00Z');
  if (!Number.isFinite(wallTime)) return null;
  // Both offsets are possible during a fall-back hour. Require an unambiguous time.
  const candidates = [300, 360].map((offset) => wallTime + offset * 60_000).filter((epoch) => {
    const parts = Object.fromEntries(clock.formatToParts(epoch).map(({ type, value: part }) => [type, part]));
    return [parts.year, parts.month, parts.day].join('-') + 'T' + parts.hour + ':' + parts.minute === value;
  });
  return candidates.length === 1 ? candidates[0] : null;
}

