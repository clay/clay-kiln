import _ from 'lodash';
import { SET_CURSOR, UNDO, REDO } from './mutationTypes';
import { reuseOrCopy, reuseOrCopyEach } from './copies';

function getCursorPosition(cursor, end) {
  return {
    cursor: cursor,
    atStart: cursor === 0,
    atEnd: cursor === end
  };
}

/**
 * move the store's components and page data to a snapshot
 * note: data that already matches the snapshot keeps its object, the rest is copied from it,
 * so the store never holds an object that the history holds too
 * @param  {object} state
 * @param  {object} snapshot
 */
function restore(state, snapshot) {
  _.set(state, 'components', reuseOrCopyEach(snapshot.components, state.components));
  _.set(state, 'page.data', reuseOrCopy(snapshot.pageData, _.get(state, 'page.data')));
}

export default {
  [SET_CURSOR]: (state, { cursor, end }) => {
    state.undo = _.assign({}, state.undo, getCursorPosition(cursor, end));

    return state;
  },
  [UNDO]: (state, history) => {
    state.undo = _.assign({}, state.undo, getCursorPosition(state.undo.cursor - 1, history.length - 1));
    restore(state, history[state.undo.cursor]);

    return state;
  },
  [REDO]: (state, history) => {
    state.undo = _.assign({}, state.undo, getCursorPosition(state.undo.cursor + 1, history.length - 1));
    restore(state, history[state.undo.cursor]);

    return state;
  }
};
