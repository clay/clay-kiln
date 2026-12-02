import * as api from '../core-data/api';
import * as queue from '../core-data/queue';
import * as lib from './actions';

jest.mock('../core-data/api');
jest.mock('../core-data/queue');

const uri = 'domain.com/_pages/foo',
  layout = 'domain.com/_layouts/l/instances/a';

/**
 * a store with the given draft page data, whose commit and dispatch are spies
 * @param {object} data
 * @returns {object}
 */
function makeStore(data) {
  return {
    state: {
      page: { uri, data, state: {} }, site: { prefix: 'domain.com' }, ui: {}
    },
    commit: jest.fn(),
    dispatch: jest.fn(() => Promise.resolve())
  };
}

/**
 * every api.save call made to the given uri
 * @param {string} saveUri
 * @returns {array}
 */
function savesTo(saveUri) {
  return api.save.mock.calls.filter(([callUri]) => callUri === saveUri);
}

/**
 * the uris api.save was called with, in order
 * @returns {array}
 */
function savedUris() {
  return api.save.mock.calls.map(([callUri]) => callUri);
}

/**
 * an api.getObject stand-in that returns the composed page for .json and the stored page otherwise
 * @param {object} stored
 * @param {object} composed
 * @returns {function}
 */
function servePage(stored, composed) {
  return objectUri => Promise.resolve(objectUri.endsWith('.json') ? composed : stored);
}

/**
 * the actions the store dispatched, in order, with the restoring flag's value spelled out
 * @param {object} store
 * @returns {array}
 */
function dispatchedActions(store) {
  return store.dispatch.mock.calls.map(([action, payload]) => action === 'currentlyRestoring' ? `currentlyRestoring:${payload}` : action);
}

describe('page-data actions', () => {
  beforeEach(() => {
    jest.resetAllMocks();
    queue.add.mockImplementation((fn, args) => fn(...args));
    api.save.mockResolvedValue({});
    api.getHTML.mockResolvedValue('<html></html>');
  });

  describe('savePage', () => {
    const fn = lib.savePage;

    test('saves the page, re-renders the changed area and resolves true', () => {
      const store = makeStore({ layout, main: ['domain.com/_components/a/instances/1'] }),
        main = ['domain.com/_components/b/instances/1'];

      return fn(store, { main }).then((saved) => {
        expect(saved).toBe(true);
        expect(api.save).toHaveBeenCalledWith(uri, { layout, main }, true);
        expect(store.commit).toHaveBeenCalledWith('UPDATE_PAGE', { layout, main });
        expect(store.dispatch).toHaveBeenCalledWith('render', {
          uri, html: '<html></html>', snapshot: undefined, paths: ['main']
        });
      });
    });

    test('does not fetch the page html when nothing needs re-rendering', () => {
      const store = makeStore({ layout, main: [] });

      return fn(store, { url: 'http://domain.com/foo' }).then((saved) => {
        expect(saved).toBe(true);
        expect(api.getHTML).not.toHaveBeenCalled();
      });
    });

    test('reverts the page and resolves false when the save fails', () => {
      const store = makeStore({ layout, main: [] });

      api.save.mockRejectedValue(new Error('nope'));

      return fn(store, { main: ['domain.com/_components/b/instances/1'] }).then((saved) => {
        expect(saved).toBe(false);
        expect(store.commit).toHaveBeenCalledWith('REVERT_PAGE', { layout, main: [] });
        expect(store.commit).not.toHaveBeenCalledWith('UPDATE_PAGE', expect.anything());
      });
    });

    test('keeps the saved data when only re-rendering fails', () => {
      const store = makeStore({ layout, main: [] }),
        main = ['domain.com/_components/b/instances/1'];

      api.getHTML.mockRejectedValue(new Error('timed out'));

      return fn(store, { main }).then((saved) => {
        expect(saved).toBe(true);
        expect(store.commit).toHaveBeenCalledWith('UPDATE_PAGE', { layout, main });
        expect(store.commit).not.toHaveBeenCalledWith('REVERT_PAGE', expect.anything());
      });
    });
  });

  describe('publishPage', () => {
    const fn = lib.publishPage;

    test('re-enables publishing and shows the real page state when the publish fails', () => {
      const store = makeStore({ layout }),
        pageState = { published: false, scheduled: false };

      api.save.mockRejectedValue(new Error('nope'));
      api.getMeta.mockResolvedValue(pageState);

      return fn(store, uri).then(() => {
        throw new Error('should have rejected');
      }, (e) => {
        expect(e.message).toBe('nope');
        expect(store.dispatch).toHaveBeenCalledWith('isPublishing', false);
        expect(store.commit).toHaveBeenCalledWith('UPDATE_PAGE_STATE', pageState);
      });
    });
  });

  describe('restorePage', () => {
    const fn = lib.restorePage,
      meta = 'domain.com/_components/meta/instances/a',
      article = 'domain.com/_components/x/instances/1',
      child = 'domain.com/_components/y/instances/1',
      nav = 'domain.com/_components/nav/instances/a',
      added = 'domain.com/_components/new/instances/2',
      extra = 'domain.com/_components/e/instances/1',
      draftPage = {
        layout,
        head: [],
        main: [article, added],
        top: [nav],
        extra: [extra],
        urlHistory: ['http://domain.com/old']
      },
      publishedPage = {
        layout: `${layout}@published`,
        head: [`${meta}@published`],
        main: [`${article}@published`],
        top: [`${nav}@published`],
        urlHistory: ['http://domain.com/old'],
        customUrl: 'http://domain.com/'
      },
      composedPage = {
        _ref: `${layout}@published`,
        head: [{ _ref: `${meta}@published`, title: 'Title', pageUri: `${uri}@published` }],
        main: [{
          _ref: `${article}@published`, text: 'hi', caption: 'by @published', child: { _ref: `${child}@published`, a: 1 }
        }],
        top: [{ _ref: `${nav}@published`, b: 2 }],
        headLayout: [{ _ref: 'domain.com/_components/gtm/instances/a@published' }]
      };

    beforeEach(() => {
      api.getObject.mockImplementation(servePage(publishedPage, composedPage));
    });

    test('saves every component, then the page once, with every area restored', () => {
      const store = makeStore(draftPage);

      return fn(store).then(() => {
        expect(savedUris()).toEqual([meta, article, nav, uri]);
        expect(api.save).toHaveBeenCalledWith(article, { text: 'hi', caption: 'by @published', child: { _ref: child, a: 1 } }, false);
        expect(api.save).toHaveBeenCalledWith(meta, { title: 'Title', pageUri: uri }, false);
        expect(savesTo(uri)).toEqual([[uri, {
          layout,
          head: [meta],
          main: [article],
          top: [nav],
          extra: [],
          urlHistory: ['http://domain.com/old']
        }, true]]);
      });
    });

    test('puts the restored data in the store, child components included', () => {
      const store = makeStore(draftPage);

      return fn(store).then(() => {
        expect(store.commit).toHaveBeenCalledWith('UPDATE_COMPONENT', { uri: article, data: expect.objectContaining({ text: 'hi' }) });
        expect(store.commit).toHaveBeenCalledWith('UPDATE_COMPONENT', { uri: child, data: { _ref: child, a: 1 } });
        expect(store.commit).toHaveBeenCalledWith('UPDATE_COMPONENT', { uri: nav, data: { _ref: nav, b: 2 } });
      });
    });

    test('logs the restore in the page history and clears the restoring flag', () => {
      const store = makeStore(draftPage);

      return fn(store).then(() => {
        const actions = dispatchedActions(store);

        expect(actions[0]).toBe('currentlyRestoring:true');
        expect(actions.indexOf('updatePageList')).toBeLessThan(actions.indexOf('currentlyRestoring:false'));
        expect(actions[actions.length - 1]).toBe('currentlyRestoring:false');
      });
    });

    test('never saves the page when a component fails to save, and stops there', () => {
      const store = makeStore(draftPage);

      api.save.mockImplementation(saveUri => saveUri === article ? Promise.reject(new Error('nope')) : Promise.resolve({}));

      return fn(store).then(() => {
        throw new Error('should have rejected');
      }, () => {
        expect(savesTo(uri)).toEqual([]);
        expect(savesTo(nav)).toEqual([]);
        expect(store.dispatch).toHaveBeenCalledWith('currentlyRestoring', false);
        expect(store.dispatch).not.toHaveBeenCalledWith('updatePageList');
      });
    });

    test('rejects and clears the restoring flag when the page fails to save', () => {
      const store = makeStore(draftPage);

      api.save.mockImplementation(saveUri => saveUri === uri ? Promise.reject(new Error('nope')) : Promise.resolve({}));

      return fn(store).then(() => {
        throw new Error('should have rejected');
      }, () => {
        expect(store.commit).toHaveBeenCalledWith('REVERT_PAGE', draftPage);
        expect(store.dispatch).toHaveBeenCalledWith('currentlyRestoring', false);
        expect(store.dispatch).not.toHaveBeenCalledWith('updatePageList');
      });
    });

    test('saves nothing when the published page cannot be read', () => {
      const store = makeStore(draftPage);

      api.getObject.mockRejectedValue(new Error('Not Found'));

      return fn(store).then(() => {
        throw new Error('should have rejected');
      }, () => {
        expect(api.save).not.toHaveBeenCalled();
        expect(store.dispatch).toHaveBeenCalledWith('currentlyRestoring', false);
      });
    });
  });
});
