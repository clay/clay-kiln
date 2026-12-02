import * as lib from './calendar';

describe('calendar', () => {
  describe('getTimezone', () => {
    const fn = lib.getTimezone;

    afterEach(() => {
      jest.restoreAllMocks();
    });

    test('names the city of the browser time zone', () => {
      jest.spyOn(Intl, 'DateTimeFormat').mockReturnValue({ resolvedOptions: () => ({ timeZone: 'America/New_York' }) });

      expect(fn()).toBe('New York');
    });

    test('says Local when the browser has no time zone', () => {
      jest.spyOn(Intl, 'DateTimeFormat').mockImplementation(() => {
        throw new Error('no Intl');
      });

      expect(fn()).toBe('Local');
    });
  });
});
