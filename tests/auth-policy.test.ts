import test from 'node:test';
import assert from 'node:assert/strict';
import { safeReturn } from '../src/auth-policy.ts';

test('preserves workspace destination and query', () => {
  assert.equal(safeReturn('/app/settings?tab=semesters'), '/app/settings?tab=semesters');
  assert.equal(safeReturn('/app/security'), '/app/security');
});

test('blocks redirect escapes and encoded paths', () => {
  for (const value of ['https://example.com', '//example.com', '/application', '/app\\example.com',
    '/app/../auth/login', '/app/%2e%2e/auth/login', '/app/%2f%2fexample.com', '/app/\nsettings', null]) {
    assert.equal(safeReturn(value), '/app');
  }
});
