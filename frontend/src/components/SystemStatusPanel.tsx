import { useCallback, useEffect, useState } from 'react';
import { frontendConfig } from '../services/config';
import {
  fetchSystemStatus,
  type EndpointErrorKind,
  type FetchSystemOptions,
  type SystemStatusSnapshot,
} from '../services/systemApi';

interface SystemStatusPanelProps {
  apiOptions?: FetchSystemOptions;
}

type BackendSummaryTone = 'ok' | 'warn' | 'error' | 'neutral';

interface BackendSummary {
  label: string;
  tone: BackendSummaryTone;
  errorMessage: string | null;
}

function summarizeErrorKind(kind: EndpointErrorKind): string {
  switch (kind) {
    case 'unavailable':
      return 'Indisponível';
    case 'timeout':
      return 'Timeout';
    case 'http_error':
      return 'Erro HTTP';
    case 'invalid_response':
      return 'Resposta inválida';
  }
}

function deriveBackendSummary(
  snapshot: SystemStatusSnapshot | null,
  loading: boolean,
): BackendSummary {
  if (loading && !snapshot) {
    return { label: 'A verificar…', tone: 'neutral', errorMessage: null };
  }
  if (!snapshot) {
    return { label: 'Sem leitura', tone: 'neutral', errorMessage: null };
  }

  const coreReachable = snapshot.root.ok && snapshot.health.ok;
  if (coreReachable && snapshot.ready.ok) {
    if (snapshot.ready.data.status === 'not_ready') {
      return {
        label: 'Operacional (degradado)',
        tone: 'warn',
        errorMessage: null,
      };
    }
    return { label: 'Operacional', tone: 'ok', errorMessage: null };
  }

  const firstFailure = [snapshot.root, snapshot.health, snapshot.ready].find(
    (r) => !r.ok,
  );
  if (!firstFailure || firstFailure.ok) {
    return { label: 'Indeterminado', tone: 'warn', errorMessage: null };
  }

  return {
    label: summarizeErrorKind(firstFailure.errorKind),
    tone: 'error',
    errorMessage: firstFailure.message,
  };
}

function deriveDatabaseStatus(
  snapshot: SystemStatusSnapshot | null,
  loading: boolean,
): { label: string; tone: BackendSummaryTone; detail: string; rawValue: string } {
  if (loading && !snapshot) {
    return {
      label: 'A verificar…',
      tone: 'neutral',
      detail: 'A consultar /ready no backend.',
      rawValue: 'pending',
    };
  }
  if (!snapshot || !snapshot.ready.ok) {
    return {
      label: 'Indeterminada',
      tone: 'neutral',
      detail: 'Não é possível confirmar o estado da base de dados com o backend indisponível.',
      rawValue: 'unknown',
    };
  }

  const dbValue =
    snapshot.ready.data.checks.database ??
    snapshot.ready.data.pending_integrations?.database ??
    'unknown';

  if (dbValue === 'ok') {
    return {
      label: 'Operacional',
      tone: 'ok',
      detail: 'Ligação PostgreSQL verificada em tempo real através do endpoint /ready.',
      rawValue: dbValue,
    };
  }

  if (dbValue === 'unavailable') {
    return {
      label: 'Indisponível',
      tone: 'error',
      detail:
        'PostgreSQL está configurado mas temporariamente inacessível (/ready devolveu HTTP 503).',
      rawValue: dbValue,
    };
  }

  if (dbValue === 'not_configured') {
    return {
      label: 'Não configurada',
      tone: 'warn',
      detail:
        'O endpoint /ready reporta database="not_configured". Sem ligação PostgreSQL configurada neste ambiente.',
      rawValue: dbValue,
    };
  }

  return {
    label: dbValue,
    tone: 'neutral',
    detail: 'Estado reportado diretamente pelo endpoint /ready do backend.',
    rawValue: dbValue,
  };
}

export function SystemStatusPanel({ apiOptions }: SystemStatusPanelProps) {
  const [snapshot, setSnapshot] = useState<SystemStatusSnapshot | null>(null);
  const [loading, setLoading] = useState<boolean>(true);

  const loadStatus = useCallback(async () => {
    setLoading(true);
    const nextSnapshot = await fetchSystemStatus(apiOptions);
    setSnapshot(nextSnapshot);
    setLoading(false);
  }, [apiOptions]);

  useEffect(() => {
    let active = true;
    void fetchSystemStatus(apiOptions).then((nextSnapshot) => {
      if (active) {
        setSnapshot(nextSnapshot);
        setLoading(false);
      }
    });
    return () => {
      active = false;
    };
  }, [apiOptions]);

  const backendSummary = deriveBackendSummary(snapshot, loading);
  const databaseStatus = deriveDatabaseStatus(snapshot, loading);

  return (
    <section className="section-block" aria-labelledby="titulo-estado-sistema">
      <div className="section-header">
        <div>
          <h2 id="titulo-estado-sistema" className="section-title">
            Estado do sistema
          </h2>
          <p className="section-subtitle">
            Verificações reais sobre o frontend e os endpoints do backend (
            <span className="mono">/</span>, <span className="mono">/health</span>,{' '}
            <span className="mono">/ready</span>).
          </p>
        </div>

        <button
          type="button"
          className="action-btn"
          onClick={() => void loadStatus()}
          disabled={loading}
          aria-busy={loading}
        >
          {loading ? 'A atualizar…' : 'Atualizar estado'}
        </button>
      </div>

      <div className="status-grid" aria-live="polite">
        {/* Frontend */}
        <article className="card" aria-labelledby="card-frontend-title">
          <div className="card-header">
            <h3 id="card-frontend-title" className="card-title">
              Frontend
            </h3>
            <span className="status-badge status-badge--ok">Operacional</span>
          </div>
          <dl className="kv-list">
            <dt>Aplicação</dt>
            <dd>{frontendConfig.appName}</dd>
            <dt>Versão</dt>
            <dd>v{frontendConfig.appVersion}</dd>
            <dt>Ambiente</dt>
            <dd>{frontendConfig.appEnv}</dd>
            <dt>Base API</dt>
            <dd>{frontendConfig.apiSystemBasePath || '/'}</dd>
          </dl>
        </article>

        {/* Backend */}
        <article className="card" aria-labelledby="card-backend-title">
          <div className="card-header">
            <h3 id="card-backend-title" className="card-title">
              Backend API
            </h3>
            <span className={`status-badge status-badge--${backendSummary.tone}`}>
              {backendSummary.label}
            </span>
          </div>

          {backendSummary.errorMessage ? (
            <div className="status-alert" role="alert">
              {backendSummary.errorMessage}
            </div>
          ) : null}

          <dl className="kv-list">
            <dt>Serviço</dt>
            <dd>{snapshot?.root.ok ? snapshot.root.data.name : '—'}</dd>
            <dt>Versão</dt>
            <dd>{snapshot?.root.ok ? `v${snapshot.root.data.version}` : '—'}</dd>
            <dt>Liveness</dt>
            <dd>
              {snapshot
                ? snapshot.health.ok
                  ? snapshot.health.data.status
                  : summarizeErrorKind(snapshot.health.errorKind)
                : 'A verificar…'}
            </dd>
            <dt>Readiness</dt>
            <dd>
              {snapshot
                ? snapshot.ready.ok
                  ? snapshot.ready.data.status
                  : summarizeErrorKind(snapshot.ready.errorKind)
                : 'A verificar…'}
            </dd>
          </dl>
        </article>

        {/* Base de dados */}
        <article className="card" aria-labelledby="card-database-title">
          <div className="card-header">
            <h3 id="card-database-title" className="card-title">
              Base de dados
            </h3>
            <span className={`status-badge status-badge--${databaseStatus.tone}`}>
              {databaseStatus.label}
            </span>
          </div>
          <dl className="kv-list">
            <dt>Motor</dt>
            <dd>PostgreSQL (D01)</dd>
            <dt>Estado (/ready)</dt>
            <dd>{databaseStatus.rawValue}</dd>
          </dl>
          <p className="status-note">{databaseStatus.detail}</p>
        </article>
      </div>

      {snapshot ? (
        <p className="panel-timestamp">
          Última verificação (UTC): {snapshot.checkedAt}
        </p>
      ) : null}
    </section>
  );
}
