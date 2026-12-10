let field: HTMLInputElement | null = null;
let header: HTMLElement | undefined;
let resultsHeading: HTMLElement | undefined;
let shortcuts: HTMLElement | undefined;
const addedInputAttributes = new Set<string>();

export function refreshCatalogRedesign() {
  const input = document.querySelector<HTMLInputElement>('#courseSearchInputTable #searchCoursesInput');
  if (!input) return;

  if (field !== input) {
    removeCatalogRedesign();
    field = input;
    for (const [attribute, value] of [
      ['aria-label', 'Search the course catalog'],
      ['placeholder', 'Course code, title, or keyword'],
    ]) {
      if (input.hasAttribute(attribute)) continue;
      input.setAttribute(attribute, value);
      addedInputAttributes.add(attribute);
    }

    header = document.createElement('header');
    header.className = 'dore-catalog-header';
    const title = document.createElement('h1');
    title.textContent = 'Course Search';
    const description = document.createElement('p');
    const classSearch = document.createElement('a');
    classSearch.href = 'SearchClasses!input.action';
    classSearch.textContent = 'Class Search';
    description.append('Browse approved Vanderbilt courses. For sections offered in a specific term, use ', classSearch, '.');
    header.append(title, description);
    if (!input.closest('.carouselPanelHeader')) input.closest('#content')?.prepend(header);
  }

  const plannerTile = document.getElementById('plannerCount')?.closest('.contextMenuItem');
  const menu = plannerTile?.parentElement;
  if (menu !== shortcuts) {
    shortcuts?.removeAttribute('data-dore-catalog-shortcuts');
    shortcuts = menu ?? undefined;
    shortcuts?.setAttribute('data-dore-catalog-shortcuts', '');
  }

  const results = document.getElementById('searchCoursesResults');
  if (!results) return;

  if (resultsHeading?.nextElementSibling !== results) {
    resultsHeading?.remove();
    resultsHeading = document.createElement('h2');
    resultsHeading.className = 'dore-catalog-results-heading';
    resultsHeading.setAttribute('aria-live', 'polite');
    results.before(resultsHeading);
  }

  const rows = results.querySelectorAll<HTMLTableRowElement>('#courseSearchResultTable tr.classRow');
  const label = rows.length ? rows.length + (rows.length === 1 ? ' course found' : ' courses found') : '';
  if (resultsHeading.textContent !== label) resultsHeading.textContent = label;
  for (const row of rows) {
    const title = row.cells[3];
    if (!title?.hasAttribute('onclick') || title.querySelector('.dore-catalog-course-title')) continue;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'dore-catalog-course-title';
    button.append(...title.childNodes);
    title.append(button);
  }
}

export function removeCatalogRedesign() {
  for (const name of addedInputAttributes) field?.removeAttribute(name);
  for (const button of document.querySelectorAll('.dore-catalog-course-title')) button.replaceWith(...button.childNodes);
  addedInputAttributes.clear();
  shortcuts?.removeAttribute('data-dore-catalog-shortcuts');
  shortcuts = undefined;
  field = null;
  header?.remove();
  header = undefined;
  resultsHeading?.remove();
  resultsHeading = undefined;
}

