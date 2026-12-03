const layoutURI = 'domain.com/_layouts/layout/instances/1',
  mockStoreState = { components: {}, layout: { data: { main: [] } } };

jest.mock('../core-data/store', () => ({ state: mockStoreState, commit: jest.fn() }));
jest.mock('../core-data/components', () => ({ getData: jest.fn(() => ({})) }));
jest.mock('../utils/component-elements', () => ({ getLayout: jest.fn() }));
jest.mock('./select', () => ({ addSelector: jest.fn() }));
jest.mock('./placeholders', () => ({ __esModule: true, default: jest.fn() }));
jest.mock('./component-list', () => ({ __esModule: true, default: jest.fn() }));
jest.mock('./component-prop', () => ({ __esModule: true, default: jest.fn() }));
jest.mock('./complex-list', () => ({ __esModule: true, default: jest.fn() }));
jest.mock('./focus', () => ({ __esModule: true, default: jest.fn() }));
jest.mock('delegate', () => jest.fn());

/**
 * IntersectionObserver stand-in that lets tests say when an element comes near the viewport
 */
class FakeObserver {
  constructor(callback) {
    this.callback = callback;
    FakeObserver.instances.push(this);
  }

  observe() {}

  unobserve() {}

  disconnect() {}

  enter(el) {
    this.callback([{ target: el, isIntersecting: true }]);
  }
}

FakeObserver.instances = [];

/**
 * load fresh copies of the decorators and their mocks, so no element is left waiting from another test
 * @return {object}
 */
function load() {
  let modules;

  jest.isolateModules(() => {
    modules = {
      lib: require('./index'),
      addSelector: require('./select').addSelector,
      delegate: require('delegate'),
      store: require('../core-data/store'),
      getLayout: require('../utils/component-elements').getLayout
    };
  });
  modules.getLayout.mockReturnValue({ uri: layoutURI, el: document.documentElement });

  return modules;
}

/**
 * add a component element at a position relative to the viewport
 * @param  {string} name
 * @param  {number} top
 * @return {object} `{ uri, el }`
 */
function addComponent(name, top) {
  const uri = `domain.com/_components/${name}/instances/1`,
    el = document.createElement('div');

  el.setAttribute('data-uri', uri);
  el.getBoundingClientRect = () => ({ top, bottom: top + 100 });
  document.body.appendChild(el);
  mockStoreState.components[uri] = { text: name };

  return { uri, el };
}

/**
 * elements addSelector was called with
 * @param  {function} addSelector mock
 * @return {Element[]}
 */
function decoratedEls(addSelector) {
  return addSelector.mock.calls.map(call => call[1]).filter(el => el !== document.documentElement);
}

/**
 * selectors delegate was called with for a component's link killers
 * @param  {function} delegate mock
 * @param  {string} uri
 * @return {string[]}
 */
function linkKillerSelectors(delegate, uri) {
  return delegate.mock.calls.map(call => call[1]).filter(selector => selector.includes(uri));
}

describe('decorators', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    mockStoreState.components = {};
    FakeObserver.instances = [];
  });

  afterEach(() => {
    delete window.IntersectionObserver;
    delete window.requestIdleCallback;
  });

  describe('decorateAll', () => {
    test('decorates the layout and every component at once where IntersectionObserver is missing', () => {
      const { lib, addSelector } = load(),
        near = addComponent('near', 10),
        far = addComponent('far', 5000);

      lib.decorateAll();

      expect(addSelector).toHaveBeenCalledWith(layoutURI, document.documentElement);
      expect(decoratedEls(addSelector)).toEqual([near.el, far.el]);
    });

    test('skips elements that are not in the store, and kiln itself', () => {
      const { lib, addSelector } = load(),
        kiln = document.createElement('div'),
        unknown = document.createElement('div');

      kiln.setAttribute('data-uri', 'domain.com/_components/clay-kiln/instances/edit');
      mockStoreState.components['domain.com/_components/clay-kiln/instances/edit'] = {};
      unknown.setAttribute('data-uri', 'domain.com/_components/unknown/instances/1');
      document.body.appendChild(kiln);
      document.body.appendChild(unknown);
      lib.decorateAll();

      expect(decoratedEls(addSelector)).toEqual([]);
    });

    test('commits FINISHED_DECORATING after decorating', () => {
      const { lib, store } = load();

      addComponent('near', 10);
      lib.decorateAll();

      return Promise.resolve().then(() => {
        expect(store.commit).toHaveBeenCalledWith('FINISHED_DECORATING');
      });
    });

    describe('where IntersectionObserver exists', () => {
      beforeEach(() => {
        window.IntersectionObserver = FakeObserver;
        window.requestIdleCallback = jest.fn();
      });

      test('decorates components within a screen of the viewport now and the rest later', () => {
        const { lib, addSelector } = load(),
          above = addComponent('above', -500),
          visible = addComponent('visible', 300),
          below = addComponent('below', window.innerHeight * 1.5),
          far = addComponent('far', window.innerHeight * 3);

        lib.decorateAll();

        expect(decoratedEls(addSelector)).toEqual([above.el, visible.el, below.el]);

        FakeObserver.instances[0].enter(far.el);
        expect(decoratedEls(addSelector)).toEqual([above.el, visible.el, below.el, far.el]);
      });

      test('gives waiting components the editing styles and link killers right away, once', () => {
        const { lib, delegate } = load(),
          far = addComponent('far', 5000);

        lib.decorateAll();

        expect(far.el.classList.contains('component-selector-wrapper')).toBe(true);
        expect(linkKillerSelectors(delegate, far.uri)).toEqual([`[data-uri="${far.uri}"] a`, `a[data-uri="${far.uri}"]`]);

        FakeObserver.instances[0].enter(far.el);
        expect(linkKillerSelectors(delegate, far.uri).length).toBe(2);
      });

      test('a re-render that decorates a waiting element takes it off the waiting list', () => {
        const { lib, addSelector } = load(),
          far = addComponent('far', 5000);

        lib.decorateAll();
        lib.decorate(far.uri, far.el);
        FakeObserver.instances[0].enter(far.el);

        expect(decoratedEls(addSelector)).toEqual([far.el]);
      });
    });
  });
});
