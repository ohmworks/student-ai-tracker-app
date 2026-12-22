import type { NextConfig } from 'next';

const pdfFiles = ['scripts/pdf-parser.cjs','node_modules/pdfjs-dist/package.json','node_modules/pdfjs-dist/legacy/build/**/*',
  'node_modules/pdfjs-dist/standard_fonts/**/*','node_modules/pdfjs-dist/cmaps/**/*','node_modules/pdfjs-dist/wasm/**/*',
  'node_modules/@napi-rs/canvas*/**/*'];
const config: NextConfig = {
  // AGENTS.md is a read-only synced file. Without both switches `next dev` tries to write to it and exits.
  agentRules: false,
  experimental: { agentUpgrade: false },
  serverExternalPackages: ['web-push'],
  outputFileTracingIncludes: {
    '/api/v1/study/documents':pdfFiles,
    '/api/v1/study/documents/*':pdfFiles,
    '/api/internal/study-worker':pdfFiles,
  },
};

export default config;
