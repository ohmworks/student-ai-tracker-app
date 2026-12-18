// Safe codes only: never expose provider response bodies or credentials.
// Classifies Claude API failures by HTTP status, error type and error code.
const quotaCodes = new Set(['enforced_spend_limit_reached', 'contract_spend_limit_reached', 'linked_organization_spend_limit_reached']);
const configurationTypes = new Set(['invalid_request_error', 'not_found_error', 'request_too_large']);

export function classifyProviderFailure(status: number, type?: string | null, code?: string | null) {
  if (status === 402 || type === 'billing_error' || (code && quotaCodes.has(code))) return 'provider_quota';
  if (status === 401 || status === 403 || type === 'authentication_error' || type === 'permission_error') return 'provider_credentials';
  if (status === 429 || status === 529 || type === 'rate_limit_error' || type === 'overloaded_error') return 'provider_rate_limit';
  if ([400, 404, 413, 422].includes(status) || (type && configurationTypes.has(type))) return 'provider_configuration';
  return 'provider_unavailable';
}

export const providerMessages: Record<string, string> = {
  provider_quota: 'The AI account has run out of credits or reached its spend limit. Ask the app administrator to check Claude API billing, then retry.',
  provider_credentials: 'The AI credentials were rejected. Ask the app administrator to check the server API key and workspace permissions.',
  provider_configuration: 'The AI request was rejected. Ask the app administrator to verify the configured Claude model supports images, PDF input and structured output.',
  provider_rate_limit: 'The AI provider is busy. Wait briefly, then retry.',
  provider_unavailable: 'The AI provider is temporarily unavailable. Retry shortly; if this continues, ask the app administrator to check provider availability.',
};
