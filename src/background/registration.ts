import {
  CART_ACTIONS, REGISTRATION_DOCUMENT, REGISTRATION_OPEN_CART, REGISTRATION_KEY, REGISTRATION_PREPARE, SUBMISSION_GRACE_MS, anchorStatus, cartMatches,
} from '../shared/registration';
import type { RegistrationMessage, RegistrationOutcome, RegistrationPlan } from '../shared/registration';
import { CHART_APPLY_SCHEDULE } from '../shared/planning';

const DEADLINE = 'registration-deadline';
const FOREGROUND = 'registration-foreground';
const YES_ORIGIN = 'https://more.app.vanderbilt.edu';
const NOTIFICATION = 'registration-status';
let queue: Promise<unknown> = Promise.resolve();

function serialize<T>(work: () => Promise<T>): Promise<T> {
  const next = queue.then(work);
  queue = next.catch(() => {});
  return next;
}

async function getPlan(): Promise<RegistrationPlan | undefined> {
  return (await chrome.storage.session.get(REGISTRATION_KEY))[REGISTRATION_KEY];
}

async function save(plan: RegistrationPlan): Promise<void> {
  await chrome.storage.session.set({ [REGISTRATION_KEY]: plan });
  const badges = { enrolled: 'OK', waitlisted: 'WL', review: '?', failed: '!', cancelled: '' };
  const text = plan.stage === 'finished' ? badges[plan.outcome ?? 'review'] : plan.stage === 'armed' ? 'ARM' : '…';
  await chrome.action.setBadgeText({ text });
  await chrome.action.setTitle({ title: 'VandyCourse · Anchor · ' + anchorStatus(plan) });
}

async function notify(message: string): Promise<void> {
  try {
    await chrome.notifications.create(NOTIFICATION, {
      type: 'basic', iconUrl: chrome.runtime.getURL('icons/icon128.png'),
      title: 'VandyCourse · Anchor', message,
    });
  } catch {
    // The cart and toolbar still show status when desktop notifications are disabled.
  }
}

async function finish(plan: RegistrationPlan, result: string, outcome: RegistrationOutcome = 'failed'): Promise<void> {
  chrome.power.releaseKeepAwake();
  await save({ ...plan, stage: 'finished', result, outcome });
  await Promise.all([REGISTRATION_KEY, REGISTRATION_PREPARE, FOREGROUND, DEADLINE].map((name) => chrome.alarms.clear(name)));
  await notify(result.startsWith('Submitted once') ? 'Cart submitted. Open YES to verify the result.' : result);
}

async function bringToCart(plan: RegistrationPlan): Promise<void> {
  const tab = await chrome.tabs.get(plan.tabId);
  if (!tab.url?.startsWith(YES_ORIGIN + '/')) throw new Error('YES tab unavailable');
  await chrome.tabs.update(plan.tabId, { active: true });
  await chrome.windows.update(tab.windowId, { focused: true });
}

async function handle(message: RegistrationMessage, sender: chrome.runtime.MessageSender) {
  const current = await getPlan();
  const tabId = sender.tab?.id;
  const inYesCart = tabId !== undefined && sender.frameId === 0 && sender.origin === YES_ORIGIN;
  const inPlanner = sender.url?.split('#')[0] === chrome.runtime.getURL('planner.html');
  if (inPlanner && message.type === 'REGISTRATION_APPLY_SCHEDULE') {
    if (current && current.stage !== 'finished') {
      return { removed: 0, error: 'Cancel the active Anchor or wait for it to finish before changing the cart.' };
    }
    try {
      const tab = await chrome.tabs.get(message.tabId);
      if (!tab.url?.startsWith(YES_ORIGIN + '/')) throw new Error('YES tab unavailable');
      return await chrome.tabs.sendMessage(message.tabId, {
        type: CHART_APPLY_SCHEDULE, selection: message.selection,
      }, { frameId: 0 });
    } catch {
      return { error: 'Lost the connection to the YES cart. Check YES and reload the cart in Chart.' };
    }
  }
  if (message.type === 'REGISTRATION_STATE') return { plan: inPlanner || (inYesCart && current?.tabId === tabId) ? current : undefined };
  if (inPlanner && current && message.type === 'REGISTRATION_FOCUS') {
    await bringToCart(current);
    return {};
  }
  if (inPlanner && current && message.type === 'REGISTRATION_CANCEL' && ['armed', 'opening', 'selecting'].includes(current.stage)) {
    await finish(current, 'Enrollment cancelled.', 'cancelled');
    return {};
  }
  if (!inYesCart) return { error: 'Open the signed-in YES cart first.' };
  if (message.type === 'REGISTRATION_ARM' || message.type === 'REGISTRATION_NOW') {
    if (current?.stage === 'submitting') return { error: 'Wait for the current YES submission to finish.' };
    if (message.type === 'REGISTRATION_ARM' && (!Number.isFinite(message.when) || message.when < Date.now() + 45_000)) {
      return { error: 'Choose a start time at least 45 seconds away.' };
    }
    if (!message.cart.term || !message.cart.sections.length
      || message.choices.length !== message.cart.sections.length
      || message.choices.some((choice) => !CART_ACTIONS.includes(choice))
      || !message.choices.some((choice) => choice !== 'Do Not Enroll')) {
      return { error: 'Review your cart and select a section to enroll in or waitlist.' };
    }
    if (message.type === 'REGISTRATION_NOW') {
      if (current && current.stage !== 'finished') return { error: 'Cancel the active Anchor first.' };
      if (!message.document) return { error: 'Reload YES to reconnect VandyCourse.' };
      const plan: RegistrationPlan = {
        id: crypto.randomUUID(), tabId, cart: message.cart, choices: message.choices,
        when: Date.now(), document: message.document, stage: 'selecting',
      };
      try {
        await chrome.alarms.create(DEADLINE, { when: plan.when + SUBMISSION_GRACE_MS });
        await save(plan);
      } catch {
        await finish(plan, 'Could not start enrollment. Check YES.');
        return { error: 'Could not start enrollment.' };
      }
      return { plan };
    }
    if (current && current.stage !== 'finished') await finish(current, 'The previous timer was replaced.', 'cancelled');
    const plan: RegistrationPlan = {
      id: crypto.randomUUID(), tabId, cart: message.cart, choices: message.choices,
      when: message.when, stage: 'armed',
    };
    try {
      await save(plan);
      chrome.power.requestKeepAwake('system');
      await chrome.alarms.create(REGISTRATION_KEY, { when: plan.when });
      if (plan.when > Date.now() + 55_000) {
        await chrome.alarms.create(FOREGROUND, { when: plan.when - 20_000 });
      }
      if (plan.when > Date.now() + 95_000) {
        await chrome.alarms.create(REGISTRATION_PREPARE, { when: plan.when - 60_000 });
      }
    } catch {
      await finish(plan, 'Could not start the timer. Enroll in YES manually.');
      return { error: 'Could not start the timer.' };
    }
    return { plan };
  }
  if (!current || current.tabId !== tabId) return {};
  if (message.type === 'REGISTRATION_CANCEL' && ['armed', 'opening', 'selecting'].includes(current.stage)) {
    await finish(current, 'Enrollment cancelled.', 'cancelled');
  }
  if (message.type === 'REGISTRATION_READY' || message.type === 'REGISTRATION_SUBMIT') {
    if (Date.now() < current.when || Date.now() > current.when + SUBMISSION_GRACE_MS) return {};
    const ready = message.type === 'REGISTRATION_READY' && current.stage === 'opening'
      && current.beforeReload && message.document !== current.beforeReload;
    const submit = message.type === 'REGISTRATION_SUBMIT' && current.stage === 'selecting'
      && current.document === message.document && current.id === message.id;
    if (!ready && !submit) return {};
    if (!cartMatches(current.cart, message.cart)) {
      await finish(current, 'The term or cart changed. Review your selections in YES.');
      return {};
    }
    const next: RegistrationPlan = {
      ...current,
      document: message.document,
      stage: ready ? 'selecting' : 'submitting',
    };
    // Save the transition before another page or duplicate message can claim it.
    await save(next);
    return { plan: next };
  }
  if (message.type === 'REGISTRATION_RESULT' && (current.stage === 'selecting' || current.stage === 'submitting')
    && current.id === message.id && current.document === message.document) {
    await finish(current, message.result, message.outcome);
  }
  return {};
}

export function registerEnrollment(): void {
  chrome.runtime.onMessage.addListener((message: RegistrationMessage, sender, respond) => {
    if (!message?.type?.startsWith('REGISTRATION_')) return false;
    void serialize(() => handle(message, sender)).then(respond, () => respond({ error: 'Enrollment status unavailable.' }));
    return true;
  });

  chrome.alarms.onAlarm.addListener(({ name }) => {
    if (![REGISTRATION_KEY, REGISTRATION_PREPARE, FOREGROUND, DEADLINE].includes(name)) return;
    void serialize(async () => {
      const plan = await getPlan();
      if (!plan || plan.stage === 'finished') return;
      if (name === FOREGROUND) {
        if (plan.stage === 'armed' && Date.now() < plan.when) await bringToCart(plan).catch(() => {});
        return;
      }
      if (name === REGISTRATION_PREPARE) {
        if (plan.stage === 'armed') await notify('Enrollment opens in about a minute. Leave your signed-in YES cart open.');
        return;
      }
      if (name === DEADLINE || Date.now() > plan.when + SUBMISSION_GRACE_MS) {
        await finish(plan, plan.stage === 'submitting'
          ? 'Check YES for the result of your submission.'
          : 'The YES cart was unavailable at your enrollment time. Open YES to enroll.',
        plan.stage === 'submitting' ? 'review' : 'failed');
        return;
      }
      if (plan.stage !== 'armed' || Date.now() < plan.when) return;

      try {
        await bringToCart(plan);
        const beforeReload = await chrome.tabs.sendMessage(plan.tabId, { type: REGISTRATION_DOCUMENT }, { frameId: 0 });
        if (typeof beforeReload !== 'string' || !beforeReload) throw new Error('YES tab is not connected');
        await save({ ...plan, stage: 'opening', beforeReload });
        await chrome.alarms.create(DEADLINE, { when: plan.when + SUBMISSION_GRACE_MS });
        await chrome.tabs.reload(plan.tabId);
      } catch {
        await finish(plan, 'Could not reopen the YES cart. Open YES to enroll.');
      }
    }).catch(() => {});
  });

  chrome.tabs.onRemoved.addListener((tabId) => {
    void serialize(async () => {
      const plan = await getPlan();
      if (plan?.tabId === tabId && plan.stage !== 'finished') {
        await finish(plan, 'The scheduled YES tab was closed. Check registration in YES.');
      }
    }).catch(() => {});
  });

  chrome.commands.onCommand.addListener((command, tab) => {
    if (command !== 'open-yes-cart' || tab?.id === undefined || !tab.url?.startsWith(YES_ORIGIN + '/')) return;
    void chrome.tabs.sendMessage(tab.id, { type: REGISTRATION_OPEN_CART }, { frameId: 0 }).catch(() => {});
  });

  chrome.notifications.onClicked.addListener((id) => {
    if (id !== NOTIFICATION) return;
    void getPlan().then((plan) => plan && bringToCart(plan)).catch(() => {});
  });
}

