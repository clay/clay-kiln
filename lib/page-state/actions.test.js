import * as api from '../core-data/api';
import * as queue from '../core-data/queue';
import mockStore from '../core-data/store';
import * as lib from './actions';

jest.mock('../core-data/api');
jest.mock('../core-data/queue');
jest.mock('../core-data/store', () => ({
  state: { page: { state: { history: [], users: [] } }, user: { username: 'editor' }, ui: { currentlyRestoring: false } },
  commit: jest.fn()
}));

describe('page-state actions', () => {
  const store = { state: { site: { prefix: 'domain.com' }, page: { uri: 'domain.com/_pages/foo' } } };

  beforeEach(() => {
    jest.resetAllMocks();
    queue.add.mockImplementation((fn, args) => fn(...args));
    mockStore.state.ui.currentlyRestoring = false;
  });

  describe('updatePageList', () => {
    const fn = lib.updatePageList;

    test('saves the page state and commits the response', () => {
      api.saveMeta.mockResolvedValue({ title: 'saved' });

      return fn(store, { title: 'saved' }).then(() => {
        expect(api.saveMeta).toHaveBeenCalledWith('domain.com/_pages/foo', expect.objectContaining({ title: 'saved' }));
        expect(mockStore.commit).toHaveBeenCalledWith('UPDATE_PAGE_STATE', { title: 'saved' });
      });
    });

    test('rejects when the page state does not save, so callers can tell', () => {
      api.saveMeta.mockRejectedValue(new Error('nope'));

      return fn(store, { archived: true }).then(() => {
        throw new Error('should have rejected');
      }, (e) => {
        expect(e.message).toBe('nope');
        expect(mockStore.commit).not.toHaveBeenCalled();
      });
    });

    test('logs a restore while the page is being restored', () => {
      api.saveMeta.mockResolvedValue({});
      mockStore.state.ui.currentlyRestoring = true;

      return fn(store).then(() => {
        expect(api.saveMeta.mock.calls[0][1].history).toEqual([expect.objectContaining({ action: 'restore' })]);
      });
    });
  });
});
