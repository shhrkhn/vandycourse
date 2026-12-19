import './appearance.css';
import { readYesAppearance, YES_APPEARANCE_KEY, YES_SAVED_PALETTES_KEY, type YesAppearance } from '../shared/appearance';
import { contrastRatio, paletteTokens, readHex, readYesColors, TEXT_CONTRAST_MINIMUM, YES_PALETTES, type YesColors, type YesPalette } from '../shared/yes-palette';

const roles = ['background', 'main', 'accent'] as const;
const modes = { original: 'Original', minimal: 'Minimal', redesign: 'Redesign' };
type SavedPalette = { id: string; name: string; palette: YesPalette; colors: YesColors };

function readLibrary(value: unknown): SavedPalette[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item: Partial<SavedPalette> | null) => {
    const colors = readYesColors(item?.colors);
    if (!colors || typeof item?.id !== 'string' || typeof item.name !== 'string' || !item.name.trim()) return [];
    const palette = item.palette && Object.prototype.hasOwnProperty.call(YES_PALETTES, item.palette) ? item.palette : 'yes';
    return [{ id: item.id, name: item.name, palette, colors }];
  });
}

function values(appearance: YesAppearance): YesColors {
  const { background, main, accent } = appearance.colors ?? YES_PALETTES[appearance.palette];
  return { background, main, accent };
}

export function mountAppearanceSettings(): void {
  const form = document.querySelector<HTMLFormElement>('#appearance-form')!;
  const controls = document.querySelector<HTMLFieldSetElement>('#appearance-controls')!;
  const presets = document.querySelector<HTMLElement>('#appearance-presets')!;
  const preview = document.querySelector<HTMLElement>('#appearance-preview')!;
  const previewLabel = document.querySelector<HTMLElement>('#appearance-preview-label')!;
  const contrast = document.querySelector<HTMLElement>('#palette-contrast-values')!;
  const contrastNote = document.querySelector<HTMLElement>('#palette-contrast-note')!;
  const library = document.querySelector<HTMLElement>('#palette-library')!;
  const savedSelect = document.querySelector<HTMLSelectElement>('#saved-palettes')!;
  const name = document.querySelector<HTMLInputElement>('#palette-name')!;
  const store = document.querySelector<HTMLButtonElement>('#save-palette')!;
  const remove = document.querySelector<HTMLButtonElement>('#delete-palette')!;
  const reset = document.querySelector<HTMLButtonElement>('#reset-palette')!;
  const apply = document.querySelector<HTMLButtonElement>('#apply-appearance')!;
  const status = document.querySelector<HTMLElement>('#appearance-status')!;
  const hexError = document.querySelector<HTMLElement>('#palette-hex-error')!;
  const fields = roles.map((role) => ({
    role,
    picker: form.querySelector<HTMLInputElement>('[data-color-pick="' + role + '"]')!,
    hex: form.querySelector<HTMLInputElement>('[data-color-text="' + role + '"]')!,
  }));
  let current = readYesAppearance(undefined);
  let draft = current;
  let saved: SavedPalette[] = [];
  let applying = false;
  let saving = false;
  let receivedTheme = false;
  let receivedLibrary = false;

  function renderButtons() {
    const invalid = fields.some(({ hex }) => hex.getAttribute('aria-invalid') === 'true');
    apply.disabled = applying || invalid || JSON.stringify(readYesAppearance(draft)) === JSON.stringify(current);
    store.disabled = saving || invalid || !name.value.trim();
    remove.disabled = saving || !savedSelect.value;
    reset.disabled = !draft.colors && !invalid;
    hexError.hidden = !invalid;
  }

  function loadDraft(next: YesAppearance) {
    draft = next;
    for (const { role, picker, hex } of fields) {
      picker.value = values(draft)[role];
      hex.value = picker.value;
      hex.removeAttribute('aria-invalid');
    }
    for (const radio of form.querySelectorAll<HTMLInputElement>('input[name="yes-look"]')) {
      radio.checked = radio.value === draft.look;
    }
    renderPreview();
  }

  function renderPreview() {
    const colors = values(draft);
    const tokens = paletteTokens(colors);
    for (const [key, value] of Object.entries(tokens)) preview.style.setProperty(key, value);
    preview.dataset.look = draft.look;
    previewLabel.textContent = modes[draft.look];
    for (const button of presets.querySelectorAll('button')) {
      button.setAttribute('aria-pressed', String(button.dataset.palette === draft.palette && !draft.colors));
    }
    const pairs = [
      [tokens['--dore-canvas-ink'], colors.background],
      [tokens['--dore-ink'], colors.main, tokens['--dore-tint']],
      [tokens['--dore-muted'], colors.main, tokens['--dore-tint']],
      [tokens['--dore-accent-ink'], colors.accent],
      [tokens['--dore-link-ink'], colors.main, tokens['--dore-tint']],
    ];
    for (const [index, [foreground, ...backgrounds]] of pairs.entries()) {
      const score = Math.min(...backgrounds.map((background) => contrastRatio(foreground, background)));
      const result = contrast.children[index].querySelector('dd')!;
      result.textContent = score.toFixed(2) + ':1';
      result.toggleAttribute('data-below-target', score < TEXT_CONTRAST_MINIMUM);
    }
    const raw = contrastRatio(colors.accent, colors.main);
    contrastNote.textContent = raw < TEXT_CONTRAST_MINIMUM
      ? 'Accent on Main is ' + raw.toFixed(2) + ':1. VandyCourse shades it for links and keeps your chosen color for button fills.'
      : 'Accent on Main is ' + raw.toFixed(2) + ':1. VandyCourse also checks it against tinted panels.';
    renderButtons();
  }

  function renderLibrary(id = savedSelect.value) {
    library.hidden = saved.length === 0;
    savedSelect.replaceChildren(new Option('Choose a saved palette', ''), ...saved.map((item) => new Option(item.name, item.id)));
    if (saved.some((item) => item.id === id)) savedSelect.value = id;
    renderButtons();
  }

  function editColor(role: keyof YesColors, color: string) {
    draft = readYesAppearance({ ...draft, colors: { ...values(draft), [role]: color } });
    renderPreview();
  }

  for (const [id, entry] of Object.entries(YES_PALETTES)) {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.palette = id;
    const strip = document.createElement('span');
    strip.className = 'preset-strip';
    strip.setAttribute('aria-hidden', 'true');
    for (const role of roles) {
      const swatch = document.createElement('span');
      swatch.style.backgroundColor = entry[role];
      strip.append(swatch);
    }
    const label = document.createElement('span');
    label.textContent = entry.name;
    button.append(strip, label);
    button.addEventListener('click', () => {
      savedSelect.value = '';
      loadDraft(readYesAppearance({ ...draft, palette: id as YesPalette, colors: undefined }));
    });
    presets.append(button);
  }

  for (const label of ['Page text', 'Card text', 'Secondary text', 'Button text', 'Links on cards']) {
    const item = document.createElement('div');
    const term = document.createElement('dt');
    term.textContent = label;
    item.append(term, document.createElement('dd'));
    contrast.append(item);
  }

  for (const { role, picker, hex } of fields) {
    picker.addEventListener('input', () => {
      hex.value = picker.value;
      hex.removeAttribute('aria-invalid');
      savedSelect.value = '';
      editColor(role, picker.value);
    });
    hex.addEventListener('input', () => {
      const color = readHex(hex.value);
      hex.setAttribute('aria-invalid', String(!color));
      if (color) {
        picker.value = color;
        savedSelect.value = '';
        editColor(role, color);
      } else renderButtons();
    });
    hex.addEventListener('change', () => {
      const color = readHex(hex.value);
      if (color) hex.value = color;
    });
  }

  form.addEventListener('change', (event) => {
    if (!(event.target instanceof HTMLInputElement) || event.target.name !== 'yes-look') return;
    draft = readYesAppearance({ ...draft, look: event.target.value });
    renderPreview();
  });

  reset.addEventListener('click', () => {
    savedSelect.value = '';
    loadDraft(readYesAppearance({ ...draft, colors: undefined }));
  });

  savedSelect.addEventListener('change', () => {
    const selection = saved.find(({ id }) => id === savedSelect.value);
    if (selection) loadDraft({ ...draft, palette: selection.palette, colors: selection.colors });
    else renderButtons();
  });

  name.addEventListener('input', renderButtons);
  store.addEventListener('click', async () => {
    const label = name.value.trim();
    if (!label || saving) return;
    saving = true;
    renderButtons();
    try {
      const storage = await chrome.storage.local.get(YES_SAVED_PALETTES_KEY);
      const latest = readLibrary(storage[YES_SAVED_PALETTES_KEY]);
      if (latest.some((item) => item.name.toLowerCase() === label.toLowerCase())) {
        status.textContent = 'A saved palette already has that name.';
        return;
      }
      const item = { id: crypto.randomUUID(), name: label, palette: draft.palette, colors: values(draft) };
      const next = [...latest, item];
      await chrome.storage.local.set({ [YES_SAVED_PALETTES_KEY]: next });
      saved = next;
      name.value = '';
      renderLibrary(item.id);
      status.textContent = 'Palette saved.';
    } catch {
      status.textContent = 'Could not save this palette. Try again.';
    } finally {
      saving = false;
      renderButtons();
    }
  });

  remove.addEventListener('click', async () => {
    const id = savedSelect.value;
    if (!id || saving) return;
    saving = true;
    renderButtons();
    try {
      const storage = await chrome.storage.local.get(YES_SAVED_PALETTES_KEY);
      const next = readLibrary(storage[YES_SAVED_PALETTES_KEY]).filter((item) => item.id !== id);
      await chrome.storage.local.set({ [YES_SAVED_PALETTES_KEY]: next });
      saved = next;
      renderLibrary('');
      status.textContent = 'Saved palette deleted.';
    } catch {
      status.textContent = 'Could not delete this palette. Try again.';
    } finally {
      saving = false;
      renderButtons();
    }
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (apply.disabled) return;
    applying = true;
    const next = readYesAppearance(draft);
    renderButtons();
    try {
      await chrome.storage.local.set({ [YES_APPEARANCE_KEY]: next });
      current = next;
      status.textContent = 'Appearance applied to open YES tabs.';
    } catch {
      status.textContent = 'Could not apply your appearance. Try again.';
    } finally {
      applying = false;
      renderButtons();
    }
  });

  function receiveAppearance(newValue: unknown) {
    const unchanged = JSON.stringify(readYesAppearance(draft)) === JSON.stringify(current);
    current = readYesAppearance(newValue);
    if (unchanged && !applying) loadDraft(current);
    else renderButtons();
  }

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (YES_APPEARANCE_KEY in changes) {
      receivedTheme = true;
      receiveAppearance(changes[YES_APPEARANCE_KEY].newValue);
    }
    if (YES_SAVED_PALETTES_KEY in changes) {
      receivedLibrary = true;
      saved = readLibrary(changes[YES_SAVED_PALETTES_KEY].newValue);
      renderLibrary();
    }
  });

  loadDraft(current);
  void chrome.storage.local.get([YES_APPEARANCE_KEY, YES_SAVED_PALETTES_KEY]).then((stored) => {
    if (!receivedTheme) receiveAppearance(stored[YES_APPEARANCE_KEY]);
    if (!receivedLibrary) saved = readLibrary(stored[YES_SAVED_PALETTES_KEY]);
    renderLibrary();
    controls.disabled = false;
  }).catch(() => {
    status.textContent = 'Could not load your appearance. Reload VandyCourse to try again.';
  });
}

