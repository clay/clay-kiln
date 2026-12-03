import lib from './mutations';
import { SET_CURSOR, UNDO, REDO } from './mutationTypes';

describe('undo mutations', () => {
  describe(SET_CURSOR, () => {
    const fn = lib[SET_CURSOR];

    test(
      'sets the cursor',
      () => expect(fn({ undo: {} }, { cursor: 0, end: 0 }).undo.cursor).toBe(0)
    );
    test(
      'sets atStart true if cursor is 0',
      () => expect(fn({ undo: {} }, { cursor: 0, end: 0 }).undo.atStart).toBe(true)
    );
    test(
      'sets atStart false if cursor is not 0',
      () => expect(fn({ undo: {} }, { cursor: 1, end: 1 }).undo.atStart).toBe(false)
    );
    test(
      'sets atEnd true if cursor is at end',
      () => expect(fn({ undo: {} }, { cursor: 1, end: 1 }).undo.atEnd).toBe(true)
    );
    test(
      'sets atEnd false if cursor is not at end',
      () => expect(fn({ undo: {} }, { cursor: 0, end: 1 }).undo.atEnd).toBe(false)
    );
  });

  describe(UNDO, () => {
    const fn = lib[UNDO],
      pageData = { a: 'b' },
      history = [{ components: { foo: 'bar' }, pageData }, { components: { baz: 'qux' }, pageData }, { components: { quux: 'quuux' }, pageData }];

    test(
      'sets the cursor',
      () => expect(fn({ undo: { cursor: 1 } }, history).undo.cursor).toBe(0)
    );
    test(
      'sets atStart true if cursor is 0',
      () => expect(fn({ undo: { cursor: 1 } }, history).undo.atStart).toBe(true)
    );
    test(
      'sets atStart false if cursor is not 0',
      () => expect(fn({ undo: { cursor: 2 } }, history).undo.atStart).toBe(false)
    );
    // note: atEnd will never be true when undoing
    test(
      'sets atEnd false',
      () => expect(fn({ undo: { cursor: 1 } }, history).undo.atEnd).toBe(false)
    );
    test('clones components and pageData into store', () => {
      const state = {
        components: null,
        page: {
          data: null
        },
        undo: {
          cursor: 1
        }
      };

      fn(state, history);
      expect(state.components).toEqual(history[0].components);
      expect(state.page.data).toEqual(history[0].pageData);
    });
  });

  describe(REDO, () => {
    const fn = lib[REDO],
      pageData = { a: 'b' },
      history = [{ components: { foo: 'bar' }, pageData }, { components: { baz: 'qux' }, pageData }, { components: { quux: 'quuux' }, pageData }];

    test(
      'sets the cursor',
      () => expect(fn({ undo: { cursor: 0 } }, history).undo.cursor).toBe(1)
    );
    // note: atStart will never be true when redoing
    test(
      'sets atStart false',
      () => expect(fn({ undo: { cursor: 0 } }, history).undo.atStart).toBe(false)
    );
    test(
      'sets atEnd true if cursor is at end of history',
      () => expect(fn({ undo: { cursor: 1 } }, history).undo.atEnd).toBe(true)
    );
    test(
      'sets atEnd false if cursor is not at end of history',
      () => expect(fn({ undo: { cursor: 0 } }, history).undo.atEnd).toBe(false)
    );
    test('clones components and pageData into store', () => {
      const state = {
        components: null,
        page: {
          data: null
        },
        undo: {
          cursor: 1
        }
      };

      fn(state, history);
      expect(state.components).toEqual(history[2].components);
      expect(state.page.data).toEqual(history[2].pageData);
    });
  });

  describe('restoring a snapshot', () => {
    const uriA = 'domain.com/_components/a/instances/1',
      uriB = 'domain.com/_components/b/instances/1',
      uriC = 'domain.com/_components/c/instances/1',
      history = [
        { components: { [uriB]: { text: 'old b' }, [uriA]: { text: 'a' } }, pageData: { main: [uriA] } },
        { components: { [uriA]: { text: 'a' }, [uriB]: { text: 'new b' }, [uriC]: { text: 'c' } }, pageData: { main: [uriA, uriC] } }
      ];

    test('keeps the store\'s objects for components that already match', () => {
      const keptA = { text: 'a' },
        state = { components: { [uriA]: keptA, [uriB]: { text: 'new b' }, [uriC]: { text: 'c' } }, page: { data: { main: [uriA, uriC] } }, undo: { cursor: 1 } };

      lib[UNDO](state, history);
      expect(state.components[uriA]).toBe(keptA);
    });

    test('copies changed components from the snapshot instead of sharing its objects', () => {
      const state = { components: { [uriA]: { text: 'a' }, [uriB]: { text: 'new b' }, [uriC]: { text: 'c' } }, page: { data: { main: [uriA, uriC] } }, undo: { cursor: 1 } };

      lib[UNDO](state, history);
      expect(state.components[uriB]).toEqual({ text: 'old b' });
      expect(state.components[uriB]).not.toBe(history[0].components[uriB]);
    });

    test('drops components the snapshot lacks and follows its key order', () => {
      const state = { components: { [uriA]: { text: 'a' }, [uriB]: { text: 'new b' }, [uriC]: { text: 'c' } }, page: { data: { main: [uriA, uriC] } }, undo: { cursor: 1 } };

      lib[UNDO](state, history);
      expect(Object.keys(state.components)).toEqual([uriB, uriA]);
    });

    test('adds components the store lacks when redoing', () => {
      const state = { components: { [uriB]: { text: 'old b' }, [uriA]: { text: 'a' } }, page: { data: { main: [uriA] } }, undo: { cursor: 0 } };

      lib[REDO](state, history);
      expect(Object.keys(state.components)).toEqual([uriA, uriB, uriC]);
      expect(state.components[uriC]).toEqual({ text: 'c' });
      expect(state.components[uriC]).not.toBe(history[1].components[uriC]);
    });

    test('keeps the page data object when it matches and copies it when it differs', () => {
      const matching = { main: [uriA] },
        state = { components: {}, page: { data: matching }, undo: { cursor: 1 } };

      lib[UNDO](state, history);
      expect(state.page.data).toBe(matching);

      state.undo.cursor = 0;
      lib[REDO](state, history);
      expect(state.page.data).toEqual({ main: [uriA, uriC] });
      expect(state.page.data).not.toBe(history[1].pageData);
    });
  });
});
