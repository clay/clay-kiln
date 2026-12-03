import * as lib from './actions';
import * as deferred from './deferred';

jest.mock('./deferred');
jest.mock('./select');
jest.mock('../utils/component-elements');

describe('decorator actions', () => {
  describe('select', () => {
    test('decorates a component that is still waiting before selecting it', () => {
      const el = document.createElement('div'),
        store = { commit: jest.fn(), state: { ui: {} } },
        order = [];

      el.setAttribute('data-uri', 'domain.com/_components/foo/instances/1');
      deferred.decoratePendingAncestors.mockImplementation(() => order.push('decorate'));
      store.commit.mockImplementation(type => order.push(type));
      lib.select(store, el);

      expect(deferred.decoratePendingAncestors).toHaveBeenCalledWith(el);
      expect(order).toEqual(['decorate', 'SELECT']);
    });
  });

  describe('focus', () => {
    test('decorates the component around the field before opening its form', () => {
      const field = document.createElement('p'),
        order = [],
        store = {
          state: { ui: {} },
          commit: jest.fn(),
          dispatch: jest.fn((name) => {
            order.push(name);

            return Promise.resolve();
          })
        };

      document.body.appendChild(field);
      deferred.decoratePendingAncestors.mockImplementation(() => order.push('decorate'));

      return lib.focus(store, { uri: 'domain.com/_components/foo/instances/1', path: 'text', el: field })
        .then(() => new Promise(resolve => setTimeout(resolve, 0)))
        .then(() => {
          expect(deferred.decoratePendingAncestors).toHaveBeenCalledWith(field);
          expect(order).toEqual(['unfocus', 'decorate', 'setHash', 'openForm']);
        });
    });
  });

  describe('unselect', () => {
    const fn = lib.unselect;

    test('does not unselect if nothing selected', () => {
      const store = {
        commit: jest.fn()
      };

      store.state = { ui: { currentSelection: {} } };

      return fn(store);
      expect(store.commit.called).toBe(false);
    });

    test('unselects if something is selected', () => {
      const el = document.createElement('div'),
        store = {
          commit: jest.fn()
        };

      el.classList.add('selected');
      store.state = { ui: { currentSelection: { el } } };

      return fn(store);
      expect(store.commit).to.have.been.calledWith('UN_SELECT');
      expect(el.classList.contains('selected')).toBe(false);
    });
  });
});
