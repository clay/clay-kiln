// Components far from the viewport are decorated after startup: when they come within
// `margin` of the viewport, when the browser is idle, or just before kiln selects,
// focuses or clicks into them.

const pending = new Map(), // element -> uri, in document order
  CAPTURED_EVENTS = ['pointerdown', 'click'],
  FALLBACK_SLICE_MS = 8;

let decorateFn = null,
  observer = null,
  idleScheduled = false;

/**
 * whether the browser can report elements coming near the viewport
 * @returns {boolean}
 */
export function canDefer() {
  return typeof window.IntersectionObserver === 'function';
}

/**
 * whether an element is still waiting to be decorated
 * @param {Element} el
 * @returns {boolean}
 */
export function isPending(el) {
  return pending.has(el);
}

/**
 * decorate any waiting component elements that contain the event's target
 * @param {Event} e
 */
function decorateEventTarget(e) {
  decoratePendingAncestors(e.target);
}

/**
 * stop listening once nothing is waiting
 */
function stopWatching() {
  if (observer) {
    observer.disconnect();
    observer = null;
  }

  CAPTURED_EVENTS.forEach(type => document.removeEventListener(type, decorateEventTarget, true));
}

/**
 * take an element off the waiting list, e.g. because it is being decorated right now
 * @param {Element} el
 */
export function forget(el) {
  if (pending.delete(el)) {
    if (observer) {
      observer.unobserve(el);
    }

    if (!pending.size) {
      stopWatching();
    }
  }
}

/**
 * decorate one waiting element, unless a re-render has already replaced it
 * @param {Element} el
 */
function decoratePending(el) {
  const uri = pending.get(el);

  forget(el);

  if (uri && el.isConnected) {
    decorateFn(uri, el);
  }
}

/**
 * decorate the waiting component elements that contain a node, the node included
 * @param {Node} node
 */
export function decoratePendingAncestors(node) {
  let current = node;

  while (current && pending.size) {
    if (pending.has(current)) {
      decoratePending(current);
    }

    current = current.parentNode;
  }
}

/**
 * decorate elements as they come near the viewport
 * @param {IntersectionObserverEntry[]} entries
 */
function onIntersect(entries) {
  entries.forEach((entry) => {
    if (entry.isIntersecting && pending.has(entry.target)) {
      decoratePending(entry.target);
    }
  });
}

/**
 * call back when the browser is idle; Safari has no requestIdleCallback, so it gets short slices
 * @param {function} callback receives an object with timeRemaining()
 */
function whenIdle(callback) {
  if (typeof window.requestIdleCallback === 'function') {
    window.requestIdleCallback(callback, { timeout: 1000 });
  } else {
    setTimeout(() => {
      const start = Date.now();

      callback({ timeRemaining: () => Math.max(0, FALLBACK_SLICE_MS - (Date.now() - start)) });
    }, 0);
  }
}

/**
 * decorate waiting elements in document order until this idle period runs out
 * note: decorates at least one element per call, so it finishes even on a busy page
 * @param {object} deadline
 */
function decorateWhileIdle(deadline) {
  idleScheduled = false;

  if (pending.size) {
    do {
      decoratePending(pending.keys().next().value);
    } while (pending.size && deadline.timeRemaining() > 0);
  }

  scheduleIdle();
}

/**
 * ask for an idle callback if anything is waiting and none is queued
 */
function scheduleIdle() {
  if (pending.size && !idleScheduled) {
    idleScheduled = true;
    whenIdle(decorateWhileIdle);
  }
}

/**
 * decorate these elements later instead of now
 * @param {object[]} entries `{ uri, el }`, in document order
 * @param {function} decorate called as decorate(uri, el)
 * @param {number} margin pixels above and below the viewport that count as near it
 */
export function deferDecoration(entries, decorate, margin) {
  if (!entries.length) {
    return;
  }

  decorateFn = decorate;
  entries.forEach(({ uri, el }) => pending.set(el, uri));

  if (!observer) {
    observer = new window.IntersectionObserver(onIntersect, { rootMargin: `${margin}px 0px` });
  }

  entries.forEach(({ el }) => observer.observe(el));
  // decorate a waiting component before kiln's own click and drag handlers look for it
  CAPTURED_EVENTS.forEach(type => document.addEventListener(type, decorateEventTarget, true));
  scheduleIdle();
}
