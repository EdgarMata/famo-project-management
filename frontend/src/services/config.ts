/**
 * Centralized frontend runtime configuration.
 * Uses relative same-origin API paths by default for Vite proxy & future Nginx/Compose.
 */

export interface FrontendConfig {
  readonly appName: string;
  readonly appVersion: string;
  readonly appEnv: string;
  readonly apiSystemBasePath: string;
  readonly requestTimeoutMs: number;
}

function normalizeBasePath(value: string | undefined, fallback: string): string {
  const trimmed = value?.trim();
  if (!trimmed) {
    return fallback;
  }
  if (trimmed === '/') {
    return '';
  }
  const withLeadingSlash = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  return withLeadingSlash.replace(/\/+$/, '');
}

function parseTimeoutMs(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 500) {
    return fallback;
  }
  return Math.floor(parsed);
}

export const frontendConfig: FrontendConfig = {
  appName: 'FAMO — Gestão de Projetos',
  appVersion: import.meta.env.VITE_APP_VERSION?.trim() || '0.1.0',
  appEnv: import.meta.env.VITE_APP_ENV?.trim() || 'development',
  apiSystemBasePath: normalizeBasePath(
    import.meta.env.VITE_API_SYSTEM_BASE,
    '/api/system',
  ),
  requestTimeoutMs: parseTimeoutMs(import.meta.env.VITE_API_TIMEOUT_MS, 5000),
};
