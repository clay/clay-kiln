import { reuseOrCopy, reuseOrCopyEach } from './copies';

describe('undo copies', () => {
  describe('reuseOrCopy', () => {
    test('keeps the existing object when it still equals the value', () => {
      const existing = { a: [1, { b: 2 }] };

      expect(reuseOrCopy({ a: [1, { b: 2 }] }, existing)).toBe(existing);
    });

    test('copies the value when it differs', () => {
      const value = { a: [1, { b: 3 }] },
        result = reuseOrCopy(value, { a: [1, { b: 2 }] });

      expect(result).toEqual(value);
      expect(result).not.toBe(value);
      expect(result.a[1]).not.toBe(value.a[1]);
    });

    test('copies the value when there is nothing to reuse', () => {
      const value = { a: 1 },
        result = reuseOrCopy(value, undefined);

      expect(result).toEqual(value);
      expect(result).not.toBe(value);
    });
  });

  describe('reuseOrCopyEach', () => {
    test('reuses matching keys, copies the rest, and keeps the order of the values', () => {
      const values = { 'site.com/_components/b/instances/1': { x: 2 }, 'site.com/_components/a/instances/1': { x: 1 } },
        existing = { 'site.com/_components/a/instances/1': { x: 1 }, 'site.com/_components/b/instances/1': { x: 9 } },
        result = reuseOrCopyEach(values, existing);

      expect(Object.keys(result)).toEqual(Object.keys(values));
      expect(result['site.com/_components/a/instances/1']).toBe(existing['site.com/_components/a/instances/1']);
      expect(result['site.com/_components/b/instances/1']).toEqual({ x: 2 });
      expect(result['site.com/_components/b/instances/1']).not.toBe(values['site.com/_components/b/instances/1']);
    });

    test('treats uris as plain keys, not lodash paths', () => {
      const existing = { 'site.com': { _components: 'not this' } },
        result = reuseOrCopyEach({ 'site.com._components': { x: 1 } }, existing);

      expect(result['site.com._components']).toEqual({ x: 1 });
    });

    test('copies everything when there is nothing to reuse', () => {
      const values = { a: { x: 1 } },
        result = reuseOrCopyEach(values);

      expect(result).toEqual(values);
      expect(result.a).not.toBe(values.a);
    });
  });
});
