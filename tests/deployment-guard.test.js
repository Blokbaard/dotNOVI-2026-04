import { test, expect } from '@jest/globals';

test('Intentional CI failure to verify deployment protection', () => {
  expect(true).toBe(false);
});
