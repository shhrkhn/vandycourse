/* docs/demo/demo.js
 *
 * Renders the mock YES results table, and drives the "simulate the extension"
 * toggle: injecting / removing the RMP badges with a staggered entrance and
 * publishing the machine-readable state signal the GIF recorder waits on.
 *
 * Contracts implemented here (SPEC.md):
 *   4   -- row + cell structure, badge is always the LAST child of .instructor-cell
 *   5   -- badge markup
 *   6   -- toggle + state model on document.body.dataset.extension
 *   7   -- animation contract + document.body.dataset.demoState
 *   8   -- data comes from the global SEED_COURSES (seed-data.js, loaded first)
 *
 * Classic script. No modules, no bundler, no dependencies, no network calls.
 * State is in memory only -- deliberately no localStorage / sessionStorage.
 */

(function () {
  'use strict';

  /* ---------------------------------------------------------------- *
   * Timing. ENTER_MS must stay in sync with the transition duration
   * declared for .rmp-badge.rmp-anim in styles.css.
   *
   * Entrance budget (SPEC 7): first badge start -> last badge settled must
   * land in 900-1300 ms. With the 8 rows of rev 3 seed data that is:
   *     (8 - 1) * 110 + 300 = 1070 ms,
   * which sits near the middle of the window rather than against either
   * edge, leaving headroom for scheduling jitter on a loaded machine.
   * If a row is ever added or removed, re-check that
   *     (SEED_COURSES.length - 1) * ENTER_STAGGER_MS + ENTER_MS
   * still lands inside the window.
   * ---------------------------------------------------------------- */
  var ENTER_MS = 300;        // must equal the CSS transition duration
  var ENTER_STAGGER_MS = 110;
  var ENTER_SAFETY_MS = 2000; // SPEC 7: safety net if transitionend never fires

  var EXIT_MS = 160;
  var EXIT_STAGGER_MS = 30;
  var EXIT_SAFETY_MS = 1200;

  var STATE_PLAIN = 'plain';
  var STATE_ANIMATING = 'animating';
  var STATE_INJECTED = 'injected';

  var LABEL_OFF = 'Simulate extension';
  var LABEL_ON = 'Disable';

  var toggleEl = null;
  var tbodyEl = null;

  /* ---------------------------------------------------------------- *
   * State signals
   * ---------------------------------------------------------------- */

  function demoState() {
    return document.body.dataset.demoState;
  }

  function setDemoState(value) {
    document.body.dataset.demoState = value;
  }

  function extensionOn() {
    return document.body.dataset.extension === 'on';
  }

  function setExtension(on) {
    document.body.dataset.extension = on ? 'on' : 'off';
    if (toggleEl) {
      toggleEl.textContent = on ? LABEL_ON : LABEL_OFF;
      toggleEl.setAttribute('aria-pressed', on ? 'true' : 'false');
    }
  }

  function prefersReducedMotion() {
    return (
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    );
  }

  /* ---------------------------------------------------------------- *
   * Small DOM helpers
   * ---------------------------------------------------------------- */

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function decorative(node) {
    node.setAttribute('aria-hidden', 'true');
    return node;
  }

  function field(className, fieldName, text) {
    var node = el('span', className, text);
    node.setAttribute('data-field', fieldName);
    return node;
  }

  function oneDecimal(n) {
    return Number(n).toFixed(1);
  }

  /* Fires cb exactly once: on the element's transitionend, or on the safety
   * timeout, whichever comes first (SPEC 7 -- never a bare timer alone). */
  function settleOnce(node, timeoutMs, cb) {
    var done = false;
    var timer = null;

    function finish() {
      if (done) return;
      done = true;
      if (timer !== null) window.clearTimeout(timer);
      node.removeEventListener('transitionend', onEvent);
      node.removeEventListener('animationend', onEvent);
      cb();
    }

    function onEvent(event) {
      // Ignore bubbled events from anything but the watched element.
      if (event.target !== node) return;
      finish();
    }

    node.addEventListener('transitionend', onEvent);
    node.addEventListener('animationend', onEvent);
    timer = window.setTimeout(finish, timeoutMs);
  }

  /* ---------------------------------------------------------------- *
   * Table rendering (SPEC 4)
   * ---------------------------------------------------------------- */

  function renderRow(course) {
    var tr = el('tr', 'course-row');
    tr.setAttribute('data-course-id', course.id);

    tr.appendChild(el('td', 'col-class', course.code));
    tr.appendChild(el('td', 'col-section', course.section));
    tr.appendChild(el('td', 'col-title', course.title));

    var instructorCell = el('td', 'instructor-cell');
    instructorCell.appendChild(el('span', 'instructor-name', course.instructor));
    tr.appendChild(instructorCell);

    tr.appendChild(el('td', 'col-times', course.times));
    tr.appendChild(el('td', 'col-room', course.room));
    tr.appendChild(el('td', 'col-hours', course.hours));

    return tr;
  }

  function renderTable() {
    var frag = document.createDocumentFragment();
    for (var i = 0; i < SEED_COURSES.length; i++) {
      frag.appendChild(renderRow(SEED_COURSES[i]));
    }
    tbodyEl.textContent = '';
    tbodyEl.appendChild(frag);
  }

  /* ---------------------------------------------------------------- *
   * Badge construction (SPEC 5 / 5.1)
   * ---------------------------------------------------------------- */

  function tierClass(rating) {
    if (rating >= 4.0) return 'rmp-high';
    if (rating >= 3.0) return 'rmp-mid';
    return 'rmp-low';
  }

  function badgeLabel(rmp) {
    return (
      'Simulated Rate My Professors data: rating ' +
      oneDecimal(rmp.rating) +
      ' of 5, difficulty ' +
      oneDecimal(rmp.difficulty) +
      ', ' +
      rmp.count +
      ' ratings'
    );
  }

  /* SPEC 5.2: a seed row with `rmp: null` renders the honest "no profile
   * found" state the real extension shows when a lookup misses. Simplified
   * markup -- no rating / difficulty / count spans, text is exactly `No RMP`
   * (matching src/content/badge.ts). It animates in and out with the rest. */
  function createNoneBadge(course) {
    var badge = el('span', 'rmp-badge rmp-none', 'No RMP');
    badge.setAttribute('data-rmp-for', course.id);
    badge.setAttribute('role', 'group');
    badge.setAttribute('aria-label', 'Simulated Rate My Professors data: no profile found');
    return badge;
  }

  function createBadge(course) {
    var rmp = course.rmp;
    if (!rmp) return createNoneBadge(course);

    var badge = el('span', 'rmp-badge ' + tierClass(rmp.rating));
    badge.setAttribute('data-rmp-for', course.id);
    badge.setAttribute('role', 'group');
    badge.setAttribute('aria-label', badgeLabel(rmp));

    badge.appendChild(decorative(el('span', 'rmp-star', '★')));
    badge.appendChild(field('rmp-rating', 'rating', oneDecimal(rmp.rating)));
    badge.appendChild(el('span', 'rmp-rating-max', '/5'));
    badge.appendChild(decorative(el('span', 'rmp-sep', '·')));
    badge.appendChild(field('rmp-difficulty', 'difficulty', 'Diff ' + oneDecimal(rmp.difficulty)));
    badge.appendChild(decorative(el('span', 'rmp-sep', '·')));
    badge.appendChild(field('rmp-count', 'count', '(' + rmp.count + ')'));

    return badge;
  }

  function currentBadges() {
    return Array.prototype.slice.call(document.querySelectorAll('.rmp-badge'));
  }

  /* ---------------------------------------------------------------- *
   * Inject (off -> on)
   * ---------------------------------------------------------------- */

  function injectBadges() {
    setDemoState(STATE_ANIMATING);

    var reduced = prefersReducedMotion();
    var badges = [];

    for (var i = 0; i < SEED_COURSES.length; i++) {
      var course = SEED_COURSES[i];
      var row = tbodyEl.querySelector('tr[data-course-id="' + course.id + '"]');
      if (!row) continue;
      var cell = row.querySelector('.instructor-cell');
      if (!cell) continue;

      var badge = createBadge(course);
      if (!reduced) {
        badge.classList.add('rmp-anim', 'rmp-enter');
        badge.style.transitionDelay = i * ENTER_STAGGER_MS + 'ms';
      }
      // Always appended as the LAST child of .instructor-cell (SPEC 4).
      cell.appendChild(badge);
      badges.push(badge);
    }

    if (!badges.length) {
      setDemoState(STATE_INJECTED);
      return;
    }

    var last = badges[badges.length - 1];

    if (reduced) {
      // Skip the motion, but still cycle the signal so the recorder and any
      // test harness see the identical animating -> injected sequence.
      window.setTimeout(function () {
        setDemoState(STATE_INJECTED);
      }, 20);
      return;
    }

    // Completion is driven by the LAST badge's transitionend, with a
    // setTimeout safety net (SPEC 7).
    settleOnce(last, ENTER_SAFETY_MS, function () {
      for (var j = 0; j < badges.length; j++) {
        badges[j].classList.remove('rmp-anim');
        badges[j].style.transitionDelay = '';
      }
      setDemoState(STATE_INJECTED);
    });

    // Force layout so the browser has a start value to transition from,
    // then flip to the visible end state on the next frame.
    void last.offsetWidth;
    window.requestAnimationFrame(function () {
      for (var k = 0; k < badges.length; k++) {
        badges[k].classList.remove('rmp-enter');
      }
    });
  }

  /* ---------------------------------------------------------------- *
   * Remove (on -> off)
   * ---------------------------------------------------------------- */

  function removeBadges() {
    setDemoState(STATE_ANIMATING);

    var badges = currentBadges();

    if (!badges.length) {
      setDemoState(STATE_PLAIN);
      return;
    }

    function drop() {
      var live = currentBadges();
      for (var j = 0; j < live.length; j++) {
        if (live[j].parentNode) live[j].parentNode.removeChild(live[j]);
      }
      setDemoState(STATE_PLAIN);
    }

    if (prefersReducedMotion()) {
      window.setTimeout(drop, 20);
      return;
    }

    var last = badges[badges.length - 1];
    settleOnce(last, EXIT_SAFETY_MS, drop);

    for (var i = 0; i < badges.length; i++) {
      badges[i].classList.add('rmp-anim');
      badges[i].style.transitionDuration = EXIT_MS + 'ms';
      badges[i].style.transitionDelay = i * EXIT_STAGGER_MS + 'ms';
    }
    void last.offsetWidth;
    window.requestAnimationFrame(function () {
      for (var k = 0; k < badges.length; k++) {
        badges[k].classList.add('rmp-enter');
      }
    });
  }

  /* ---------------------------------------------------------------- *
   * Toggle (SPEC 6)
   * ---------------------------------------------------------------- */

  function onToggleClick() {
    // Guard against double-fire while an entrance/exit is in flight.
    if (demoState() === STATE_ANIMATING) return;

    if (extensionOn()) {
      setExtension(false);
      removeBadges();
    } else {
      setExtension(true);
      injectBadges();
    }
  }

  /* ---------------------------------------------------------------- *
   * Boot
   * ---------------------------------------------------------------- */

  function init() {
    toggleEl = document.getElementById('demo-toggle');
    tbodyEl = document.getElementById('yes-course-body');

    if (!toggleEl || !tbodyEl || typeof SEED_COURSES === 'undefined') {
      return;
    }

    renderTable();
    setExtension(false);
    setDemoState(STATE_PLAIN);

    toggleEl.addEventListener('click', onToggleClick);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
