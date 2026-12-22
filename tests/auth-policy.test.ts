import test from 'node:test';
import assert from 'node:assert/strict';
import { parseUsername, passwordProblem, safeReturn } from '../src/auth-policy.ts';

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

test('new passwords need 10 to 64 characters with a letter, a number and a symbol', () => {
  for (const value of ['Blue7river!', 'k9#mTz2!vQ', '12-34-56-7a', 'a7!' + 'x'.repeat(61)]) assert.equal(passwordProblem(value), null);
  for (const value of ['Sh0rt!pas', 'Blueriver7x', 'Blue-river-', '1234567-90', 'Blue7 river', '', null]) {
    assert.match(String(passwordProblem(value)), /Use at least 10 characters/);
  }
  assert.match(String(passwordProblem('a7!' + 'x'.repeat(62))), /at most 64/);
  assert.match(String(passwordProblem('a7!' + 'é'.repeat(40))), /too long/);
  assert.match(String(passwordProblem('Password1!')), /easy to guess/);
  assert.match(String(passwordProblem('om.singh7!', 'om.singh')), /easy to guess/);
});
