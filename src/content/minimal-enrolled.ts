import { findEnrollmentDrop, readEnrollmentStatus } from './yes-selectors';

function alignColumns(table: HTMLTableElement, rows: HTMLTableRowElement[]) {
  if (!rows.length || rows.some((row) => row.cells.length !== 10) || table.querySelector(':scope > colgroup')) return;
  const columns = document.createElement('colgroup');
  columns.dataset.doreEnrolledColumns = '';
  for (let index = 0; index < 10; index += 1) columns.append(document.createElement('col'));
  if (table.caption) table.caption.after(columns);
  else table.prepend(columns);
}

function styleStatus(row: HTMLTableRowElement) {
  const cell = row.querySelector('.classStatus') ?? (row.cells.length === 10 ? row.cells[4] : null);
  const image = cell?.querySelector('img');
  if (!image) return;
  const status = readEnrollmentStatus(cell);
  const existing = image.nextElementSibling;
  let icon = existing?.matches('[data-dore-minimal-status]') ? existing as HTMLElement : null;
  if (status !== 'Enrolled' && status !== 'Wait listed') {
    icon?.remove();
    image.removeAttribute('data-dore-minimal-status-source');
    return;
  }
  if (!icon) {
    icon = document.createElement('span');
    icon.setAttribute('role', 'img');
    image.after(icon);
    image.setAttribute('data-dore-minimal-status-source', '');
  }
  if (icon.getAttribute('aria-label') !== status) {
    icon.dataset.doreMinimalStatus = status === 'Enrolled' ? 'enrolled' : 'waiting';
    icon.setAttribute('aria-label', status);
    icon.title = status;
  }
}

export function refreshMinimalEnrollment() {
  const panel = document.querySelector('#carousel li:has(.carouselPanelHeader #enrolledCheckBox) .carouselPanelBody');
  if (!panel) return;
  for (const table of panel.querySelectorAll<HTMLTableElement>('table.classTable')) {
    const rows = [...table.rows].filter((row) => row.classList.contains('classRow'));
    alignColumns(table, rows);
    rows.forEach(styleStatus);
  }
  const drop = findEnrollmentDrop(panel);
  const previous = panel.querySelector('[data-dore-minimal-drop]');
  if (previous !== drop) {
    previous?.removeAttribute('data-dore-minimal-drop');
    drop?.setAttribute('data-dore-minimal-drop', '');
  }
}

export function removeMinimalEnrollment() {
  document.querySelectorAll('[data-dore-enrolled-columns], [data-dore-minimal-status]').forEach((element) => element.remove());
  document.querySelectorAll('[data-dore-minimal-status-source]').forEach((image) => image.removeAttribute('data-dore-minimal-status-source'));
  document.querySelectorAll('[data-dore-minimal-drop]').forEach((button) => button.removeAttribute('data-dore-minimal-drop'));
}

