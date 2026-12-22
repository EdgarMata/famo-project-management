import type { ArticleRevision, Identity } from '../catalogue/api';
import { eligibleOperationPoles, type RoutingSettings } from './routingRules';

export type Collection = 'artigos' | 'lojas' | 'picagens' | 'envios';
export const collections: Collection[] = ['artigos', 'lojas', 'picagens', 'envios'];
export interface ExchangeRecord { id: string; data: Record<string, unknown> }
export interface ProjectType { id: string; name: string; active: boolean }
export interface ProjectTypeSettings { revision: number; types: ProjectType[] }
export interface Customer { id: string; name: string; active: boolean }
export interface CustomerSettings { revision: number; customers: Customer[] }

export interface LegacyArticleSnapshot {
  id: string;
  article_id: string;
  snapshot: { workspace: Record<string, unknown> };
}

export interface Snapshot {
  collections: Record<Collection, ExchangeRecord[]>;
  project_types?: ProjectType[];
  project_type_settings?: ProjectTypeSettings;
  customers?: Customer[];
  customer_settings?: CustomerSettings;
  revisions?: ArticleRevision[];
  legacy_snapshots?: LegacyArticleSnapshot[];
  revision_articles?: Record<string, Record<string, unknown>>;
  project_poles?: Record<string, string>;
  routing?: RoutingSettings;
  operation_poles?: Record<string, Record<string, Record<string, string>>>;
}
type Subscriber = {
  receive: (snapshot: {
    docs: { id: string; data: () => Record<string, unknown> }[];
    metadata: { fromCache: boolean };
  }) => void;
  reject: (error: unknown) => void;
};

const prefix = '/api/v1/lacoste';
const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value));

class WorkspaceError extends Error {
  code: string;

  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

export const backupFileUrl = (id: string) => prefix + '/backup/assets/' + encodeURIComponent(id);
export const fileUrl = (id: string) => prefix + '/assets/' + encodeURIComponent(id);

function saveFile(filename: string, data: Blob | ArrayBuffer | Uint8Array<ArrayBuffer>) {
  const blob = data instanceof Blob ? data : new Blob([data]);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.hidden = true;
  document.body.append(a);
  a.click();
  a.remove();
  // Firefox and the desktop Polo 1 watcher need the download to start before revocation.
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export function createPlatform(identity: Identity, onUnauthorized: () => void) {
  const lifetime = new AbortController();
  const subscribers = new Map<Collection, Set<Subscriber>>();
  let state: Snapshot | undefined;
  let etag = '';
  let timer: number | undefined;
  let pending: Promise<void> | undefined;
  let connected = true;

  function checkSession(response: Response) {
    if (response.status === 401 && !lifetime.signal.aborted) onUnauthorized();
    return response;
  }

  async function fetchPrivate(path: string, options: RequestInit = {}) {
    try {
      return checkSession(await fetch(path, { ...options, credentials: 'same-origin', signal: lifetime.signal }));
    } catch (error) {
      if (lifetime.signal.aborted) throw error;
      throw new WorkspaceError('unavailable', 'Ligação perdida. Verifique a rede e tente novamente.');
    }
  }

  async function checkError(response: Response) {
    if (response.ok) return;
    const payload = await response.json().catch(() => undefined);
    const code = payload?.error?.code ?? ({
      401: 'revoked', 403: 'invalid_argument', 413: 'too_large', 415: 'unsupported_type', 507: 'quota_or_state',
    } as Record<number, string>)[response.status] ?? (response.status >= 500 ? 'unavailable' : 'invalid_argument');
    throw new WorkspaceError(code, payload?.error?.message ?? 'Não foi possível concluir o pedido.');
  }

  async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
    const headers = new Headers(options.headers);
    if (options.method && !['GET', 'HEAD'].includes(options.method)) {
      const csrf = await fetchPrivate('/api/v1/auth/csrf');
      await checkError(csrf);
      headers.set('X-CSRF-Token', (await csrf.json()).csrf_token);
    }
    const response = await fetchPrivate(prefix + path, { ...options, headers });
    await checkError(response);
    return response.status === 204 ? undefined as T : response.json();
  }

  function notify(collection: Collection) {
    const docs = (state?.collections[collection] ?? []).map(row => ({ id: row.id, data: () => copy(row.data) }));
    for (const subscriber of subscribers.get(collection) ?? []) {
      try {
        subscriber.receive({ docs, metadata: { fromCache: false } });
      } catch (error) {
        subscriber.reject(error);
      }
    }
  }

  function poll(force = false): Promise<void> {
    if (pending) return force ? pending.then(() => poll(true)) : pending;
    if (lifetime.signal.aborted) return Promise.resolve();
    window.clearTimeout(timer);
    pending = (async () => {
      try {
        const headers = new Headers();
        if (!force && etag) headers.set('If-None-Match', etag);
        const response = await fetchPrivate(prefix + '/snapshot', { headers });
        const reconnect = !connected;
        connected = true;
        if (response.status === 304 && !reconnect) return;
        if (response.status !== 304) {
          await checkError(response);
          state = await response.json();
          etag = response.headers.get('etag') ?? '';
        }
        for (const collection of subscribers.keys()) notify(collection);
      } catch (error) {
        if (lifetime.signal.aborted) return;
        connected = false;
        for (const listeners of subscribers.values()) for (const listener of listeners) listener.reject(error);
      } finally {
        pending = undefined;
        if (!lifetime.signal.aborted) timer = window.setTimeout(() => void poll(), document.hidden ? 10_000 : 2000);
      }
    })();
    return pending;
  }

  document.addEventListener('visibilitychange', () => { if (!document.hidden) void poll(true); }, { signal: lifetime.signal });
  window.addEventListener('online', () => void poll(true), { signal: lifetime.signal });

  function doc(path: string) {
    const slash = path.indexOf('/');
    const collection = path.slice(0, slash) as Collection;
    const id = path.slice(slash + 1);
    if (!collections.includes(collection) || !id) throw new WorkspaceError('invalid_argument', 'Documento inválido.');
    const endpoint = '/docs/' + collection + '/' + encodeURIComponent(id);
    return {
      id,
      async set(data: Record<string, unknown>, requireProjectType = false) {
        await api(endpoint + (requireProjectType ? '?require_project_type=true' : ''), { method: 'PUT', ...jsonRequest(data) });
        await poll(true);
      },
      async delete() {
        await api(endpoint, { method: 'DELETE' });
        await poll(true);
      },
    };
  }

  return {
    api, checkSession, saveFile, poll,
    projectTypes: () => state?.project_types ?? [],
    customers: () => state?.customers ?? [],
    projectPole: (id: string) => state?.project_poles?.[id],
    routing: () => state?.routing,
    revisionArticle: (id: string) => state?.revision_articles?.[id],
    hasRevisionHistory: () => state?.revision_articles !== undefined,
    operationPole(project: string, item: string, sector: string) {
      const explicit = state?.operation_poles?.[project]?.[item]?.[sector];
      const eligible = eligibleOperationPoles(state?.routing, sector);
      return explicit ?? (eligible.length === 1 && sector !== 'montagem' && sector !== 'embalagem' ? eligible[0] : undefined);
    },
    db: { doc, collection(collection: Collection) {
      return {
        doc: (id = crypto.randomUUID()) => doc(collection + '/' + id),
        onSnapshot(receive: Subscriber['receive'], reject: Subscriber['reject']) {
          const subscriber = { receive, reject };
          const listeners = subscribers.get(collection) ?? new Set<Subscriber>();
          subscribers.set(collection, listeners);
          listeners.add(subscriber);
          if (state) queueMicrotask(() => notify(collection));
          else void poll();
          return () => listeners.delete(subscriber);
        },
      };
    } },
    assets: {
      async available() { return new Set((await api<{ id: string }[]>('/assets')).map(file => file.id)); },
      async upload(file: File, { id = crypto.randomUUID(), backup = false }: { id?: string; backup?: boolean } = {}) {
        if (file.size > 20 * 1024 * 1024) throw new WorkspaceError('too_large', 'Limite de 20 MB');
        return api<{ id: string; sizeBytes: number }>((backup ? '/backup/assets/' : '/assets/') + encodeURIComponent(id), {
          method: 'PUT', headers: { 'Content-Type': file.type || 'application/octet-stream', 'X-File-Name': encodeURIComponent(file.name) },
          body: file,
        });
      },
      async delete(id: string) { await api('/assets/' + encodeURIComponent(id), { method: 'DELETE' }); },
    },
    user: {
      id: async () => identity.user.id,
      profiles: (ids: string[]) => api<Record<string, { name: string }>>('/profiles', { method: 'POST', ...jsonRequest({ ids }) }),
    },
    downloads: { save: async ({ filename, data }: { filename: string; data: Blob | ArrayBuffer }) => saveFile(filename, data) },
    close() {
      lifetime.abort();
      window.clearTimeout(timer);
      subscribers.clear();
    },
  };
}

export const jsonRequest = (data: unknown): RequestInit => ({
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(data),
});

export type Platform = ReturnType<typeof createPlatform>;
