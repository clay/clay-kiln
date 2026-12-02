import toolbar from './edit-toolbar.vue';

// a .vue file inside node_modules, which jest doesn't transform; the progress bar isn't under test
jest.mock('vue-nprogress/src/NprogressContainer.vue', () => ({}));

describe('edit toolbar', () => {
  describe('optionAction', () => {
    const fn = toolbar.methods.optionAction;

    test('runs the action picked from the small-screen menu', () => {
      const action = jest.fn();

      fn.call({ $refs: {} }, { id: 'publish', action });

      expect(action).toHaveBeenCalledWith('publish');
    });

    test('does nothing for an option without an action', () => {
      expect(() => fn.call({ $refs: {} }, { id: 'label' })).not.toThrow();
    });
  });
});
