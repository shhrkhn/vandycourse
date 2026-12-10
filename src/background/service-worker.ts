import { searchProfessor } from './rmpClient';
import { getCached, setCached } from '../shared/cache';
import { normalizeName } from '../shared/nameNormalize';
import { CATALOG_PREFIX, ENROLLMENT_REMINDER, YES_SEARCH_URL } from '../shared/planning';
import type { Catalog } from '../shared/planning';
import type { MessageToSW, RMPResult } from '../shared/types';

import { registerEnrollment } from './registration';

const MAX_CONCURRENT = 3;
let active = 0;
const pending: Array<() => void> = [];
const lookups = new Map<string, Promise<RMPResult | null>>();
let imports: Promise<void> = Promise.resolve();

function drainQueue() {
  while (pending.length > 0 && active < MAX_CONCURRENT) {
    const next = pending.shift()!;
    next();
  }
}

async function lookup(rawName: string, cacheKey: string) {
  const cached = await getCached(cacheKey);
  if (cached !== undefined) return cached;

  const result = await searchProfessor(rawName);
  await setCached(cacheKey, result);
  return result;
}

async function enqueuedLookup(rawName: string): Promise<RMPResult | null> {
  const normalized = normalizeName(rawName);
  if (!normalized) return null;
  const cacheKey = `${normalized.last}_${normalized.first}`;
  const existing = lookups.get(cacheKey);
  if (existing) return existing;

  const request = new Promise<RMPResult | null>((resolve, reject) => {
    pending.push(() => {
      active++;
      void lookup(rawName, cacheKey).then(resolve, reject).finally(() => {
        lookups.delete(cacheKey);
        active--;
        drainQueue();
      });
    });
  });
  lookups.set(cacheKey, request);
  drainQueue();
  return request;
}

async function mergeCatalog(catalog: Catalog) {
  const key = CATALOG_PREFIX + catalog.term;
  const previous = (await chrome.storage.local.get(key))[key] as Catalog | undefined;
  const sections = new Map(previous?.sections.map((section) => [section.id, section]));
  for (const section of catalog.sections) sections.set(section.id, section);
  await chrome.storage.local.set({ [key]: { ...catalog, sections: [...sections.values()] } });
}

chrome.runtime.onMessage.addListener((message: MessageToSW, _sender, sendResponse) => {
  if (message.type === 'OPEN_APPEARANCE') {
    void chrome.tabs.create({ url: chrome.runtime.getURL('planner.html#appearance') })
      .then(() => sendResponse({ ok: true }), () => sendResponse({ ok: false }));
    return true;
  }
  if (message.type === 'IMPORT_SECTIONS') {
    const operation = imports.then(() => mergeCatalog(message.catalog));
    imports = operation.catch(() => {});
    void operation.then(() => sendResponse({ ok: true }), () => sendResponse({ ok: false }));
    return true;
  }
  if (message.type !== 'GET_PROFESSOR') return false;

  enqueuedLookup(message.name)
    .then((result) => sendResponse({ type: 'PROFESSOR_RESULT', name: message.name, result }))
    .catch((err) =>
      sendResponse({ type: 'PROFESSOR_RESULT', name: message.name, result: null, error: String(err) }),
    );

  return true; // keep message channel open for async response
});

chrome.action.onClicked.addListener(() => {
  void chrome.tabs.create({ url: chrome.runtime.getURL('planner.html') });
});

chrome.alarms.onAlarm.addListener(async ({ name }) => {
  if (name !== ENROLLMENT_REMINDER) return;
  const stored = (await chrome.storage.local.get(name))[name];
  if (typeof stored !== 'number' || stored > Date.now()) return;
  await chrome.notifications.create(name, {
    type: 'basic',
    iconUrl: chrome.runtime.getURL('icons/icon128.png'),
    title: 'Vanderbilt enrollment reminder',
    message: 'Open YES to review your cart and enroll.',
    priority: 2,
  });
  const latest = (await chrome.storage.local.get(name))[name];
  if (latest === stored) await chrome.storage.local.remove(name);
});

chrome.runtime.onStartup.addListener(async () => {
  const when = (await chrome.storage.local.get(ENROLLMENT_REMINDER))[ENROLLMENT_REMINDER];
  if (typeof when === 'number' && !await chrome.alarms.get(ENROLLMENT_REMINDER)) {
    await chrome.alarms.create(ENROLLMENT_REMINDER, { when: Math.max(Date.now(), when) });
  }
});

chrome.notifications.onClicked.addListener((id) => {
  if (id !== ENROLLMENT_REMINDER) return;
  void chrome.tabs.create({ url: YES_SEARCH_URL });
  void chrome.notifications.clear(id);
});
registerEnrollment();
