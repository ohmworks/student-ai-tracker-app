import test from 'node:test';
import assert from 'node:assert/strict';
import { parseUsername, safeReturn } from '../src/auth-policy.ts';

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

test('normalizes usernames and refuses anything that could be an email or a path', () => {
  assert.equal(parseUsername(' Om.Singh_7 '), 'om.singh_7');
  for (const value of ['ab', 'a'.repeat(31), '_om', 'om@example.com', 'om singh', 'öm-1', '', null]) {
    assert.equal(parseUsername(value), null);
  }
});
