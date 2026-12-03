import _ from 'lodash';
import { SET_CURSOR, UNDO, REDO } from './mutationTypes';

const uriA = 'domain.com/_components/a/instances/1',
  uriB = 'domain.com/_components/b/instances/1',
  uriC = 'domain.com/_components/c/instances/1';

/**
 * load a fresh copy of the undo actions and mutations, so each test gets an empty history
 * @return {object}
 */
function loadUndo() {
  let modules;

  jest.isolateModules(() => {
    modules = { actions: require('./actions'), mutations: require('./mutations').default };
  });

  return modules;
}

/**
 * a store that applies the given undo mutations and records the saves undo and redo ask for
 * @param  {object} mutations
 * @param  {object} state
 * @return {object}
 */
function createStore(mutations, state) {
  const store = {
    state,
    saves: [],
    histories: [],
    commit: (type, payload) => {
      if (type === UNDO || type === REDO) {
        store.histories.push(payload);
      }

      mutations[type](store.state, payload);
    },
    dispatch: (name, payload) => {
      if (name === 'saveComponent') {
        store.saves.push(_.cloneDeep(payload));
      }

      return Promise.resolve();
    }
  };

  return store;
}

/**
 * the undo actions and mutations as they were before snapshots shared unchanged data,
 * kept here as the reference the current code has to match
 * @return {object} actions, mutations
 */
function createLegacyUndo() {
  let history = [];

  const position = (cursor, end) => ({ cursor, atStart: cursor === 0, atEnd: cursor === end }),
    mutations = {
      [SET_CURSOR]: (state, { cursor, end }) => {
        state.undo = _.assign({}, state.undo, position(cursor, end));
      },
      [UNDO]: (state, hist) => {
        state.undo = _.assign({}, state.undo, position(state.undo.cursor - 1, hist.length - 1));
        _.set(state, 'components', _.cloneDeep(hist[state.undo.cursor].components));
        _.set(state, 'page.data', _.cloneDeep(hist[state.undo.cursor].pageData));
      },
      [REDO]: (state, hist) => {
        state.undo = _.assign({}, state.undo, position(state.undo.cursor + 1, hist.length - 1));
        _.set(state, 'components', _.cloneDeep(hist[state.undo.cursor].components));
        _.set(state, 'page.data', _.cloneDeep(hist[state.undo.cursor].pageData));
      }
    },
    changed = (current, compare) => _.reduce(current, (result, data, uri) => {
      if (!_.isEqual(data, compare[uri])) {
        result[uri] = { data, prevData: compare[uri] };
      }

      return result;
    }, {}),
    save = (changedComponents, store) => _.forOwn(changedComponents, ({ data, prevData }, uri) => store.dispatch('saveComponent', {
      uri, data, snapshot: false, prevData
    })),
    actions = {
      createSnapshot(store) {
        if (history.length >= 50) {
          history.shift();
        }

        history.push({ components: _.cloneDeep(store.state.components), pageData: _.cloneDeep(store.state.page.data) });
        store.commit(SET_CURSOR, { cursor: history.length - 1, end: history.length - 1 });
      },
      setFixedPoint(store) {
        const { cursor, atEnd } = store.state.undo;

        if (!atEnd) {
          history = history.slice(0, cursor + 1);
          store.commit(SET_CURSOR, { cursor, end: history.length - 1 });
        }
      },
      undo(store) {
        if (!store.state.undo.atStart) {
          store.commit(UNDO, history);
          save(changed(store.state.components, history[store.state.undo.cursor + 1].components), store);
        }
      },
      redo(store) {
        if (!store.state.undo.atEnd) {
          store.commit(REDO, history);
          save(changed(store.state.components, history[store.state.undo.cursor - 1].components), store);
        }
      }
    };

  return { actions, mutations };
}

/**
 * small seeded random number generator, so a failing sequence can be replayed
 * @param  {number} seed
 * @return {function} returns numbers in [0, 1)
 */
function seededRandom(seed) {
  let value = seed;

  return () => {
    value = (value * 1103515245 + 12345) % 2147483648;

    return value / 2147483648;
  };
}

/**
 * apply one random step to a store, the same way for both implementations
 * @param  {object} store
 * @param  {object} impl undo actions
 * @param  {string} op
 * @param  {object} args `{ uri, text, newURI }`
 */
function applyStep(store, impl, op, { uri, text, newURI }) {
  const { state } = store;

  switch (op) {
    case 'edit':
      if (uri) {
        state.components[uri] = { text, tags: [{ text: `${text}-tag` }] };
      }
      break;
    case 'editInPlace':
      if (uri) {
        state.components[uri].text = text;
      }
      break;
    case 'add':
      state.components[newURI] = { text };
      state.page.data.main.push(newURI);
      break;
    case 'remove':
      if (uri) {
        delete state.components[uri];
        state.page.data.main = _.without(state.page.data.main, uri);
      }
      break;
    case 'page':
      state.page.data = _.assign({}, state.page.data, { title: text });
      break;
    case 'fixedPointEdit':
      impl.setFixedPoint(store);
      if (uri) {
        state.components[uri] = { text };
      }
      impl.createSnapshot(store);
      break;
    default:
      // 'createSnapshot', 'undo' and 'redo' are the actions themselves
      impl[op](store);
  }
}

/**
 * run one seeded sequence of edits, snapshots, undos and redos through both implementations,
 * checking after every step that the store and the saves match
 * @param  {number} seed
 */
function runRandomSequence(seed) {
  const ops = ['edit', 'edit', 'editInPlace', 'add', 'remove', 'page', 'createSnapshot', 'createSnapshot', 'undo', 'undo', 'redo', 'fixedPointEdit'],
    random = seededRandom(seed + 1),
    pick = list => list[Math.floor(random() * list.length)],
    legacy = createLegacyUndo(),
    current = loadUndo(),
    legacyStore = createStore(legacy.mutations, initialState()),
    currentStore = createStore(current.mutations, initialState());

  legacy.actions.createSnapshot(legacyStore);
  current.actions.createSnapshot(currentStore);

  _.times(120, (step) => {
    const op = pick(ops),
      uris = Object.keys(legacyStore.state.components),
      args = {
        uri: uris.length ? pick(uris) : null,
        text: `t${seed}-${step}`,
        newURI: `domain.com/_components/new/instances/${step}`
      };

    applyStep(legacyStore, legacy.actions, op, args);
    applyStep(currentStore, current.actions, op, args);

    expect(currentStore.state.components).toEqual(legacyStore.state.components);
    expect(Object.keys(currentStore.state.components)).toEqual(Object.keys(legacyStore.state.components));
    expect(currentStore.state.page.data).toEqual(legacyStore.state.page.data);
    expect(currentStore.state.undo).toEqual(legacyStore.state.undo);
    expect(currentStore.saves).toEqual(legacyStore.saves);
  });
}

/**
 * initial state for a page with three components
 * @return {object}
 */
function initialState() {
  return {
    components: {
      [uriA]: { title: 'a', content: [{ _ref: uriB }] },
      [uriB]: { text: 'b', tags: [{ text: 'x' }] },
      [uriC]: { text: 'c' }
    },
    page: { data: { main: [uriA, uriC] } },
    undo: { cursor: 0, atStart: true, atEnd: true }
  };
}

describe('undo actions', () => {
  describe('createSnapshot', () => {
    test('shares the copy of unchanged components with the previous snapshot', () => {
      const { actions, mutations } = loadUndo(),
        store = createStore(mutations, initialState());

      actions.createSnapshot(store);
      store.state.components[uriB] = { text: 'b2', tags: [{ text: 'x' }] };
      actions.createSnapshot(store);
      actions.undo(store);

      const [first, second] = store.histories[0];

      expect(second.components[uriA]).toBe(first.components[uriA]);
      expect(second.components[uriC]).toBe(first.components[uriC]);
      expect(second.pageData).toBe(first.pageData);
      expect(second.components[uriB]).not.toBe(first.components[uriB]);
      expect(second.components[uriB]).toEqual({ text: 'b2', tags: [{ text: 'x' }] });
    });

    test('copies data instead of keeping the store\'s own objects', () => {
      const { actions, mutations } = loadUndo(),
        state = initialState(),
        store = createStore(mutations, state),
        original = state.components[uriA];

      actions.createSnapshot(store);
      original.title = 'changed in place';
      actions.createSnapshot(store);
      actions.undo(store);

      expect(store.histories[0][0].components[uriA].title).toBe('a');
      expect(store.state.components[uriA].title).toBe('a');
    });

    test('keeps at most 50 snapshots', () => {
      const { actions, mutations } = loadUndo(),
        store = createStore(mutations, initialState());

      _.times(55, (i) => {
        store.state.components[uriC] = { text: `c${i}` };
        actions.createSnapshot(store);
      });
      actions.undo(store);

      expect(store.histories[0].length).toBe(50);
      expect(store.histories[0][0].components[uriC]).toEqual({ text: 'c5' });
    });
  });

  describe('undo and redo', () => {
    test('restore components and save only the ones that changed', () => {
      const { actions, mutations } = loadUndo(),
        store = createStore(mutations, initialState());

      actions.createSnapshot(store);
      store.state.components[uriB] = { text: 'b2', tags: [] };
      actions.createSnapshot(store);
      actions.undo(store);

      expect(store.state.components[uriB]).toEqual({ text: 'b', tags: [{ text: 'x' }] });
      expect(store.saves).toEqual([{
        uri: uriB, data: { text: 'b', tags: [{ text: 'x' }] }, snapshot: false, prevData: { text: 'b2', tags: [] }
      }]);

      actions.redo(store);

      expect(store.state.components[uriB]).toEqual({ text: 'b2', tags: [] });
      expect(store.saves[1]).toEqual({
        uri: uriB, data: { text: 'b2', tags: [] }, snapshot: false, prevData: { text: 'b', tags: [{ text: 'x' }] }
      });
    });

    test('match the previous implementation over random edits, undos and redos', () => {
      _.times(60, runRandomSequence);
    });
  });
});
