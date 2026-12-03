/**
 * IntersectionObserver stand-in that lets tests say when an element comes near the viewport
 */
class FakeObserver {
  constructor(callback, options) {
    this.callback = callback;
    this.options = options;
    this.observed = new Set();
    FakeObserver.instances.push(this);
  }

  observe(el) {
    this.observed.add(el);
  }

  unobserve(el) {
    this.observed.delete(el);
  }

  disconnect() {
    this.observed.clear();
    this.disconnected = true;
  }

  enter(el) {
    this.callback([{ target: el, isIntersecting: true }]);
  }
}

FakeObserver.instances = [];

/**
 * load a fresh copy of the module, so each test starts with nothing waiting
 * @return {object}
 */
function loadDeferred() {
  let lib;

  jest.isolateModules(() => {
    lib = require('./deferred');
  });

  return lib;
}

/**
 * add component elements to the page
 * @param  {number} count
 * @return {object[]} `{ uri, el }`
 */
function addComponents(count) {
  return Array.from({ length: count }, (item, i) => {
    const el = document.createElement('div'),
      uri = `domain.com/_components/foo/instances/${i}`;

    el.setAttribute('data-uri', uri);
    document.body.appendChild(el);

    return { uri, el };
  });
}

describe('deferred decoration', () => {
  let decorate;

  beforeEach(() => {
    document.body.innerHTML = '';
    FakeObserver.instances = [];
    window.IntersectionObserver = FakeObserver;
    decorate = jest.fn();
  });

  afterEach(() => {
    delete window.IntersectionObserver;
    delete window.requestIdleCallback;
    jest.useRealTimers();
  });

  test('canDefer is true only where IntersectionObserver exists', () => {
    const lib = loadDeferred();

    expect(lib.canDefer()).toBe(true);
    delete window.IntersectionObserver;
    expect(lib.canDefer()).toBe(false);
  });

  test('waits instead of decorating, and watches each element with the given margin', () => {
    const lib = loadDeferred(),
      entries = addComponents(2);

    window.requestIdleCallback = jest.fn();
    lib.deferDecoration(entries, decorate, 900);

    expect(decorate).not.toHaveBeenCalled();
    expect(lib.isPending(entries[0].el)).toBe(true);
    expect(FakeObserver.instances[0].options).toEqual({ rootMargin: '900px 0px' });
    expect([...FakeObserver.instances[0].observed]).toEqual([entries[0].el, entries[1].el]);
  });

  test('decorates an element once it comes near the viewport', () => {
    const lib = loadDeferred(),
      entries = addComponents(2);

    window.requestIdleCallback = jest.fn();
    lib.deferDecoration(entries, decorate, 900);

    const [observer] = FakeObserver.instances;

    observer.enter(entries[1].el);

    expect(decorate).toHaveBeenCalledTimes(1);
    expect(decorate).toHaveBeenCalledWith(entries[1].uri, entries[1].el);
    expect(lib.isPending(entries[1].el)).toBe(false);
    expect(observer.observed.has(entries[1].el)).toBe(false);

    observer.enter(entries[1].el);
    expect(decorate).toHaveBeenCalledTimes(1);
  });

  test('decorates waiting ancestors of a node, the innermost first', () => {
    const lib = loadDeferred(),
      [outer, inner, other] = addComponents(3),
      field = document.createElement('p');

    outer.el.appendChild(inner.el);
    inner.el.appendChild(field);
    window.requestIdleCallback = jest.fn();
    lib.deferDecoration([outer, inner, other], decorate, 900);
    lib.decoratePendingAncestors(field);

    expect(decorate.mock.calls).toEqual([[inner.uri, inner.el], [outer.uri, outer.el]]);
    expect(lib.isPending(other.el)).toBe(true);
  });

  test('decorates a waiting component before handlers on the body see a click in it', () => {
    const lib = loadDeferred(),
      [entry] = addComponents(1),
      child = document.createElement('span'),
      order = [];

    entry.el.appendChild(child);
    window.requestIdleCallback = jest.fn();
    decorate.mockImplementation(() => order.push('decorate'));
    lib.deferDecoration([entry], decorate, 900);
    document.body.addEventListener('click', () => order.push('body handler'));
    child.click();

    expect(order).toEqual(['decorate', 'body handler']);
  });

  test('decorates everything while idle, in document order, then stops watching', () => {
    const lib = loadDeferred(),
      entries = addComponents(3),
      callbacks = [];

    window.requestIdleCallback = jest.fn(cb => callbacks.push(cb));
    lib.deferDecoration(entries, decorate, 900);
    // no idle time left: one element per callback
    callbacks.shift()({ timeRemaining: () => 0 });
    expect(decorate.mock.calls).toEqual([[entries[0].uri, entries[0].el]]);

    callbacks.shift()({ timeRemaining: () => 50 });
    expect(decorate.mock.calls.map(call => call[1])).toEqual(entries.map(entry => entry.el));
    expect(callbacks.length).toBe(0);
    expect(FakeObserver.instances[0].disconnected).toBe(true);

    decorate.mockClear();
    entries[0].el.click();
    expect(decorate).not.toHaveBeenCalled();
  });

  test('falls back to short timeouts where requestIdleCallback is missing', () => {
    const lib = loadDeferred(),
      entries = addComponents(3);

    jest.useFakeTimers();
    lib.deferDecoration(entries, decorate, 900);
    expect(decorate).not.toHaveBeenCalled();

    jest.runAllTimers();
    expect(decorate).toHaveBeenCalledTimes(3);
  });

  test('skips an element a re-render has already removed from the page', () => {
    const lib = loadDeferred(),
      entries = addComponents(2);

    window.requestIdleCallback = jest.fn();
    lib.deferDecoration(entries, decorate, 900);
    entries[0].el.remove();
    FakeObserver.instances[0].enter(entries[0].el);

    expect(decorate).not.toHaveBeenCalled();
    expect(lib.isPending(entries[0].el)).toBe(false);
  });

  test('forget takes an element off the list without decorating it', () => {
    const lib = loadDeferred(),
      entries = addComponents(2);

    window.requestIdleCallback = jest.fn();
    lib.deferDecoration(entries, decorate, 900);
    lib.forget(entries[0].el);

    expect(lib.isPending(entries[0].el)).toBe(false);
    expect(FakeObserver.instances[0].observed.has(entries[0].el)).toBe(false);
    expect(FakeObserver.instances[0].disconnected).toBeUndefined();

    lib.forget(entries[1].el);
    expect(FakeObserver.instances[0].disconnected).toBe(true);
    expect(decorate).not.toHaveBeenCalled();
  });

  test('does nothing when there is nothing to defer', () => {
    const lib = loadDeferred();

    window.requestIdleCallback = jest.fn();
    lib.deferDecoration([], decorate, 900);

    expect(FakeObserver.instances.length).toBe(0);
    expect(window.requestIdleCallback).not.toHaveBeenCalled();
  });
});
