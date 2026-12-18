import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyProviderFailure, providerMessages } from '../src/domain/provider-failure.ts';

test('exhausted credits and spend caps are distinct from retryable rate limits', () => {
  assert.equal(classifyProviderFailure(402, 'billing_error'), 'provider_quota');
  assert.equal(classifyProviderFailure(0, 'billing_error'), 'provider_quota');
  assert.equal(classifyProviderFailure(429, 'rate_limit_error', 'enforced_spend_limit_reached'), 'provider_quota');
  assert.equal(classifyProviderFailure(429, 'rate_limit_error'), 'provider_rate_limit');
  assert.equal(classifyProviderFailure(529, 'overloaded_error'), 'provider_rate_limit');
  assert.match(providerMessages.provider_quota, /billing/);
});
test('authentication, unsupported operations and outages have safe actionable feedback', () => {
  assert.equal(classifyProviderFailure(401), 'provider_credentials');
  assert.equal(classifyProviderFailure(403), 'provider_credentials');
  assert.equal(classifyProviderFailure(400), 'provider_configuration');
  assert.equal(classifyProviderFailure(404), 'provider_configuration');
  assert.equal(classifyProviderFailure(413, 'request_too_large'), 'provider_configuration');
  assert.equal(classifyProviderFailure(503), 'provider_unavailable');
  assert.equal(classifyProviderFailure(500, 'api_error', 'secret or arbitrary provider content'), 'provider_unavailable');
});
test('Gemini and OpenAI-compatible failures classify without reading messages', () => {
  assert.equal(classifyProviderFailure(429, 'RESOURCE_EXHAUSTED'), 'provider_rate_limit');
  assert.equal(classifyProviderFailure(0, 'RESOURCE_EXHAUSTED'), 'provider_rate_limit');
  assert.equal(classifyProviderFailure(400, 'INVALID_ARGUMENT', 'invalid_api_key'), 'provider_credentials');
  assert.equal(classifyProviderFailure(0, 'PERMISSION_DENIED'), 'provider_credentials');
  assert.equal(classifyProviderFailure(429, 'insufficient_quota', 'insufficient_quota'), 'provider_quota');
  assert.equal(classifyProviderFailure(400, 'INVALID_ARGUMENT'), 'provider_configuration');
});
