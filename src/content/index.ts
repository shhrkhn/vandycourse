import { injectStyles, createBadge, createLoadingBadge } from './badge';
import { observeResults } from './observer';
import { YES_CONFIG, extractInstructorName, readCatalog } from './yes-selectors';
import { isPlaceholder } from '../shared/nameNormalize';
import type { MessageToSW, RMPResult } from '../shared/types';

import { mountEnrollment } from './registration';
import { mountYesAppearance } from './appearance';

if (document.documentElement) mountYesAppearance();
else {
  const rootObserver = new MutationObserver(() => {
    if (!document.documentElement) return;
    rootObserver.disconnect();
    mountYesAppearance();
  });
  rootObserver.observe(document, { childList: true });
}

function getProfessor(name: string): Promise<RMPResult | null> {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage({ type: 'GET_PROFESSOR', name } satisfies MessageToSW, (response) => {
      if (chrome.runtime.lastError) {
        resolve(null);
        return;
      }
      resolve((response as { result: RMPResult | null } | undefined)?.result ?? null);
    });
  });
}

async function processElement(el: Element): Promise<void> {
  const name = extractInstructorName(el);
  if (!name || isPlaceholder(name)) return;

  el.setAttribute(YES_CONFIG.processedAttr, 'true');

  const loading = createLoadingBadge();
  el.appendChild(loading);

  const result = await getProfessor(name);
  loading.replaceWith(createBadge(result));
}

function processAll(): void {
  const unprocessed = document.querySelectorAll(
    `${YES_CONFIG.instructorCell}:not([${YES_CONFIG.processedAttr}])`,
  );
  unprocessed.forEach((el) => void processElement(el));

  const results = document.querySelector(YES_CONFIG.resultsContainer);
  if (!results || document.getElementById('rmp-planner-import')) return;

  const button = document.createElement('button');
  button.type = 'button';
  button.id = 'rmp-planner-import';
  button.textContent = 'Save to Chart';
  const status = document.createElement('span');
  status.setAttribute('role', 'status');
  const toolbar = document.createElement('div');
  toolbar.className = 'rmp-planner-toolbar';
  toolbar.append(button, status);
  results.before(toolbar);

  button.addEventListener('click', async () => {
    const currentResults = document.querySelector(YES_CONFIG.resultsContainer);
    const catalog = currentResults && readCatalog(currentResults);
    if (!catalog?.sections.length) {
      status.textContent = 'Run a class search with sections first.';
      return;
    }
    button.disabled = true;
    status.textContent = 'Saving sections…';
    try {
      const response = await chrome.runtime.sendMessage({ type: 'IMPORT_SECTIONS', catalog } satisfies MessageToSW);
      status.textContent = response?.ok
        ? 'Sections saved. Click the Chrome extension icon to open Chart.'
        : 'Could not save these sections. Try again.';
    } catch {
      status.textContent = 'Reload YES and try again.';
    } finally {
      button.disabled = false;
    }
  });
}

function mountTools() {
  injectStyles();
  processAll();
  observeResults('#content', processAll);
  mountEnrollment();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => window.setTimeout(mountTools, 0), { once: true });
} else mountTools();
