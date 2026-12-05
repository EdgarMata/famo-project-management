/**
 * Minimal native-fetch client for FAMO backend system endpoints:
 *   - GET /
 *   - GET /health
 *   - GET /ready (supports HTTP 200 ready and structured HTTP 503 not_ready)
 */

import { frontendConfig } from './config';

export interface BackendRootResponse {
  name: string;
  version: string;
  status: 'ok';
  environment: string;
  api_prefix: string;
}

export interface BackendHealthResponse {
  status: 'ok';
}

export type DatabaseReadinessState = 'ok' | 'unavailable' | 'not_configured';

export interface BackendReadinessChecks {
  application: 'ok';
  configuration: 'ok';
  database?: DatabaseReadinessState | string;
}

export interface BackendPendingIntegrations {
  database?: 'not_configured' | string;
}

export interface BackendReadinessResponse {
  status: 'ready' | 'not_ready';
  checks: BackendReadinessChecks;
  pending_integrations?: BackendPendingIntegrations;
}

export type EndpointErrorKind =
  | 'unavailable'
  | 'timeout'
  | 'http_error'
  | 'invalid_response';

export type EndpointResult<T> =
  | {
      ok: true;
      data: T;
      httpStatus: number;
      correlationId: string | null;
    }
  | {
      ok: false;
      errorKind: EndpointErrorKind;
      message: string;
      httpStatus?: number;
      correlationId?: string | null;
    };

export interface SystemStatusSnapshot {
  root: EndpointResult<BackendRootResponse>;
  health: EndpointResult<BackendHealthResponse>;
  ready: EndpointResult<BackendReadinessResponse>;
  checkedAt: string;
}

export interface FetchSystemOptions {
  basePath?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isRootResponse(value: unknown): value is BackendRootResponse {
  return (
    isRecord(value) &&
    typeof value.name === 'string' &&
    typeof value.version === 'string' &&
    value.status === 'ok' &&
    typeof value.environment === 'string' &&
    typeof value.api_prefix === 'string'
  );
}

function isHealthResponse(value: unknown): value is BackendHealthResponse {
  return isRecord(value) && value.status === 'ok';
}

function isReadinessResponse(value: unknown): value is BackendReadinessResponse {
  if (
    !isRecord(value) ||
    (value.status !== 'ready' && value.status !== 'not_ready')
  ) {
    return false;
  }
  const checks = value.checks;
  if (
    !isRecord(checks) ||
    checks.application !== 'ok' ||
    checks.configuration !== 'ok'
  ) {
    return false;
  }
  const hasChecksDb = typeof checks.database === 'string';
  const pending = value.pending_integrations;
  const hasPendingDb = isRecord(pending) && typeof pending.database === 'string';
  return hasChecksDb || hasPendingDb;
}

function isProxyUnavailablePayload(value: unknown): boolean {
  if (!isRecord(value) || !isRecord(value.error)) {
    return false;
  }
  return value.error.code === 'backend_unavailable';
}

async function requestTypedEndpoint<T>(
  url: string,
  validator: (value: unknown) => value is T,
  timeoutMs: number,
  fetchImpl: typeof fetch,
  allowStructured503 = false,
): Promise<EndpointResult<T>> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => {
    controller.abort();
  }, timeoutMs);

  try {
    const response = await fetchImpl(url, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
      },
      cache: 'no-store',
      signal: controller.signal,
    });

    const correlationId = response.headers.get('X-Correlation-ID');
    const contentType = response.headers.get('Content-Type') ?? '';

    let parsedBody: unknown = null;
    if (contentType.includes('application/json')) {
      try {
        parsedBody = await response.json();
      } catch {
        if (response.ok) {
          return {
            ok: false,
            errorKind: 'invalid_response',
            message: 'A resposta JSON do backend encontra-se malformada.',
            httpStatus: response.status,
            correlationId,
          };
        }
      }
    }

    // Distinguish structured backend 503 readiness payloads from proxy 502/503/504 errors.
    if (
      allowStructured503 &&
      response.status === 503 &&
      parsedBody !== null &&
      validator(parsedBody)
    ) {
      return {
        ok: true,
        data: parsedBody,
        httpStatus: response.status,
        correlationId,
      };
    }

    if (!response.ok) {
      const isNonJsonProxyFailure =
        response.status === 500 && !contentType.includes('application/json');
      if (
        isNonJsonProxyFailure ||
        ((response.status === 502 ||
          response.status === 503 ||
          response.status === 504) &&
          (isProxyUnavailablePayload(parsedBody) || parsedBody === null))
      ) {
        return {
          ok: false,
          errorKind: 'unavailable',
          message: 'Serviço backend indisponível ou sem resposta através do proxy.',
          httpStatus: response.status,
          correlationId,
        };
      }

      const apiErrorMessage =
        isRecord(parsedBody) &&
        isRecord(parsedBody.error) &&
        typeof parsedBody.error.message === 'string'
          ? parsedBody.error.message
          : null;

      return {
        ok: false,
        errorKind: 'http_error',
        message: apiErrorMessage
          ? `Erro HTTP ${response.status}: ${apiErrorMessage}`
          : `Erro HTTP ${response.status} ao contactar o backend.`,
        httpStatus: response.status,
        correlationId,
      };
    }

    if (parsedBody === null || !validator(parsedBody)) {
      return {
        ok: false,
        errorKind: 'invalid_response',
        message: 'A resposta devolvida pelo backend não respeita o contrato esperado.',
        httpStatus: response.status,
        correlationId,
      };
    }

    return {
      ok: true,
      data: parsedBody,
      httpStatus: response.status,
      correlationId,
    };
  } catch (error: unknown) {
    if (error instanceof Error && error.name === 'AbortError') {
      return {
        ok: false,
        errorKind: 'timeout',
        message: `Tempo limite excedido (${timeoutMs} ms) ao contactar o backend.`,
      };
    }

    return {
      ok: false,
      errorKind: 'unavailable',
      message: 'Não foi possível estabelecer ligação ao serviço backend.',
    };
  } finally {
    clearTimeout(timeoutId);
  }
}

export async function fetchSystemStatus(
  options: FetchSystemOptions = {},
): Promise<SystemStatusSnapshot> {
  const basePath = options.basePath ?? frontendConfig.apiSystemBasePath;
  const timeoutMs = options.timeoutMs ?? frontendConfig.requestTimeoutMs;
  const fetchImpl = options.fetchImpl ?? globalThis.fetch.bind(globalThis);

  const [root, health, ready] = await Promise.all([
    requestTypedEndpoint(`${basePath}/`, isRootResponse, timeoutMs, fetchImpl),
    requestTypedEndpoint(
      `${basePath}/health`,
      isHealthResponse,
      timeoutMs,
      fetchImpl,
    ),
    requestTypedEndpoint(
      `${basePath}/ready`,
      isReadinessResponse,
      timeoutMs,
      fetchImpl,
      true,
    ),
  ]);

  return {
    root,
    health,
    ready,
    checkedAt: new Date().toISOString(),
  };
}
