import 'server-only';

// Free-tier friendly AI providers. All except Anthropic use the OpenAI-compatible
// /chat/completions API. Defaults must accept images and return JSON.
export type AiProvider = 'gemini' | 'groq' | 'openrouter' | 'ollama' | 'anthropic';
type Preset = { url: string; model: string; key: string | null; images: number; schema: boolean; tokens: number;
  extra?: Record<string, unknown> };
export const presets: Record<AiProvider, Preset> = {
  // Google AI Studio free tier: images and PDFs, structured output, 1M context.
  gemini: { url: 'https://generativelanguage.googleapis.com/v1beta/openai', model: 'gemini-3.8-flash',
    key: 'GEMINI_API_KEY', images: 15, schema: true, tokens: 16000 },
  // Groq free plan: vision accepts at most 3 images per request and JSON object mode.
  groq: { url: 'https://api.groq.com/openai/v1', model: 'qwen/qwen3.8-27b', key: 'GROQ_API_KEY', images: 3,
    schema: false, tokens: 4096, extra: { reasoning_format: 'hidden' } },
  openrouter: { url: 'https://openrouter.ai/api/v1', model: 'google/gemma-4-31b-it:free', key: 'OPENROUTER_API_KEY',
    images: 8, schema: false, tokens: 8192 },
  // Local and offline. Pull a vision model first, e.g. `ollama pull qwen3.8`.
  ollama: { url: 'http://localhost:11434/v1', model: 'qwen3.8', key: null, images: 8, schema: true, tokens: 8192 },
  anthropic: { url: '', model: 'claude-opus-5-5', key: 'ANTHROPIC_API_KEY', images: 15, schema: true, tokens: 16000 },
};
const env = (name: string) => process.env[name]?.trim() || '';

export function aiSettings() {
  const chosen = env('AI_PROVIDER').toLowerCase();
  const provider = (chosen ? chosen : env('GEMINI_API_KEY') || env('AI_API_KEY') ? 'gemini'
    : env('GROQ_API_KEY') ? 'groq' : env('OPENROUTER_API_KEY') ? 'openrouter'
    : env('ANTHROPIC_API_KEY') ? 'anthropic' : '') as AiProvider;
  if (!Object.hasOwn(presets, provider)) return null;
  const preset = presets[provider];
  const key = env('AI_API_KEY') || (preset.key ? env(preset.key) : '');
  if (preset.key && !key) return null;
  return { ...preset, provider, key, url: (env('AI_BASE_URL') || preset.url).replace(/\/+$/, ''),
    model: env('AI_MODEL') || (provider === 'anthropic' ? env('ANTHROPIC_MODEL') : '') || preset.model };
}
