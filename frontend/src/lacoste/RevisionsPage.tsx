import { useEffect, useRef, useState, type FormEvent, type RefObject } from 'react';

import {
  approveArticleRevision, createArticleRevision, listArticleRevisions, listArticles, loadBom,
  revisionDocumentUrl, type ArticleCard, type ArticleRevision,
} from '../catalogue/api';
import { Thumbnail } from '../catalogue/Drawings';
import { scope, searchArticles, type Bom } from './bom';
import { BomEditor } from './BomEditor';
import { moduleSections } from './workspaceRoutes';
import { WorkspacePageFrame } from './WorkspacePages';
import '../styles/bom.css';

const labels = { draft: 'Rascunho', approved: 'Aprovada', obsolete: 'Obsoleta' };
const discard = () => window.confirm('Há alterações por gravar na BOM. Sair e perder as alterações?');

function useLeaveWarning(dirty: boolean, busy: boolean, guardRef?: RefObject<(() => boolean) | null>) {
  useEffect(() => {
    if (!dirty && !busy) return;
    if (guardRef) guardRef.current = () => !busy && discard();
    function warn(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = true;
    }
    window.addEventListener('beforeunload', warn);
    return () => {
      if (guardRef) guardRef.current = null;
      window.removeEventListener('beforeunload', warn);
    };
  }, [dirty, busy, guardRef]);
}

interface Props {
  workspaceId: string | null;
  guardRef?: RefObject<(() => boolean) | null>;
  canEdit: boolean;
  canEditBom?: boolean;
  canApprove: boolean;
  refresh: () => void;
}

export function RevisionsPage({ workspaceId, guardRef, canEdit, canEditBom = canEdit, canApprove, refresh }: Props) {
  const [articles, setArticles] = useState<ArticleCard[]>([]);
  const [query, setQuery] = useState('');
  const [articleId, setArticleId] = useState('');
  const [revisions, setRevisions] = useState<ArticleRevision[]>([]);
  const [revisionId, setRevisionId] = useState('');
  const [code, setCode] = useState('');
  const revisionCode = useRef<HTMLInputElement>(null);
  const [retry, setRetry] = useState(0);
  const [reload, setReload] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [bom, setBom] = useState<Bom>();
  const [dirty, setDirty] = useState(false);
  const [adding, setAdding] = useState(false);
  const pendingChanges = dirty || adding;
  useLeaveWarning(pendingChanges, busy, guardRef);

  useEffect(() => {
    const controller = new AbortController();
    listArticles(controller.signal).then(rows => {
      if (controller.signal.aborted) return;
      setArticles(rows);
      setArticleId(rows.find(row => (row.workspace_id || row.id) === workspaceId)?.id || '');
    }).catch(reason => {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : 'Erro ao carregar artigos.');
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [workspaceId, retry]);

  useEffect(() => {
    if (!articleId) return;
    const controller = new AbortController();
    listArticleRevisions(articleId, controller.signal).then(rows => {
      if (controller.signal.aborted) return;
      setRevisions(rows);
      setRevisionId((rows.find(row => row.status === 'draft') || rows.find(row => row.status === 'approved') || rows[0])?.id || '');
    }).catch(reason => {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : 'Erro ao carregar revisões.');
    });
    return () => controller.abort();
  }, [articleId, reload]);

  useEffect(() => {
    if (!revisionId) return;
    const controller = new AbortController();
    loadBom(articleId, revisionId, controller.signal).then(data => {
      if (!controller.signal.aborted) setBom(data);
    }).catch(reason => {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : 'Erro ao carregar a BOM.');
    });
    return () => controller.abort();
  }, [articleId, revisionId, reload]);

  const results = searchArticles(articles, query);
  const index = results.findIndex(row => row.id === articleId);
  const article = articles.find(row => row.id === articleId);
  const selected = revisions.find(row => row.id === revisionId);
  const draft = revisions.find(row => row.status === 'draft');

  function choose(id: string, changeArticle = false) {
    if (busy || (pendingChanges && !discard())) return;
    setError('');
    setDirty(false);
    setAdding(false);
    setBom(undefined);
    setRevisionId(changeArticle ? '' : id);
    if (changeArticle) {
      const route = '#' + moduleSections.biblioteca.path;
      if (window.location.hash.split('?')[0] === route) {
        const key = articles.find(row => row.id === id)?.workspace_id || id;
        window.history.replaceState(null, '', route + '?artigo=' + encodeURIComponent(key));
      }
      setCode('');
      setArticleId(id);
      setRevisions([]);
    }
  }

  async function createRevision(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const created = await createArticleRevision(articleId, code.trim());
      setCode('');
      setBom(undefined);
      setRevisions([...revisions, created]);
      setRevisionId(created.id);
      refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível criar a revisão.');
    } finally {
      setBusy(false);
    }
  }

  async function approveRevision() {
    if (!draft || pendingChanges || !bom) return;
    const message = `Aprovar a revisão ${draft.revision_code}? O conteúdo técnico ficará imutável.`;
    const pending = bom.template ? ' O modelo de BOM 00 ainda está por gravar e fica por validar.' : '';
    if (!window.confirm(message + pending)) return;
    setBusy(true);
    setError('');
    try {
      const approved = await approveArticleRevision(articleId, draft.id, bom.version);
      setRevisions(revisions.map(row => row.id === draft.id ? approved :
        row.status === 'approved' ? { ...row, status: 'obsolete' } : row));
      refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível aprovar a revisão.');
    } finally {
      setBusy(false);
    }
  }

  let editRevision;
  if (canEditBom && selected?.status !== 'draft') {
    if (draft) {
      editRevision = { label: 'Continuar no rascunho ' + draft.revision_code, action: () => choose(draft.id) };
    } else if (canEdit && selected?.status === 'approved') {
      editRevision = { label: 'Editar numa nova revisão', action: () => revisionCode.current?.focus() };
    }
  }

  return <WorkspacePageFrame title="BOM e Revisões">
    <section className="card bom-panel bom-header" aria-label="Seleção de artigo">
      <div className="bom-search">
        <label className="clf">Pesquisar artigo
          <input type="search" className="in" placeholder="Referência ou designação" value={query}
            onChange={event => setQuery(event.target.value)} />
        </label>
        <div className="bar">
          <button className="btn" aria-label="Artigo anterior" title="Artigo anterior" disabled={busy || index <= 0}
            onClick={() => choose(results[index - 1].id, true)}>←</button>
          <select className="in bom-result" aria-label="Artigo" disabled={busy || !results.length}
            value={index >= 0 ? articleId : ''} onChange={event => choose(event.target.value, true)}>
            <option value="" disabled>{loading ? 'A carregar artigos…' : results.length ? 'Escolher artigo…' : 'Sem resultados'}</option>
            {results.map(row => <option key={row.id} value={row.id}>
              {row.reference} · {row.name} · {scope(row)}
            </option>)}
          </select>
          <button className="btn" aria-label="Artigo seguinte" title="Artigo seguinte"
            disabled={busy || index < 0 || index === results.length - 1}
            onClick={() => choose(results[index + 1].id, true)}>→</button>
        </div>
        <small role="status">{!loading && !(!article && error) && (results.length ? `${index >= 0 ? (index + 1) + ' de ' : ''}${results.length} ${results.length === 1 ? 'artigo' : 'artigos'}` : 'Sem resultados para esta pesquisa.')}</small>
      </div>
      {article && <div className="bar bom-identity">
        <div className="bom-result">
          <span className="mono">{article.reference}</span> · {scope(article)}
          <h2>{article.name}</h2>
          <a href={'#artigo-' + (article.workspace_id || article.id)}>Abrir ficha do artigo</a>
        </div>
        <div className="thumb"><Thumbnail articleId={article.id} drawing={article.thumbnail} /></div>
      </div>}
      <a className="workspace-back" href="#biblioteca">Voltar à Biblioteca</a>
    </section>
    {error && <div role="alert" className="bar">{error}
      {!bom && <button className="btn" onClick={() => {
        setError('');
        if (article) {
          setRevisionId('');
          setReload(reload + 1);
        } else {
          setLoading(true);
          setRetry(retry + 1);
        }
      }}>Tentar novamente</button>}
    </div>}
    <section className="card bom-panel" aria-labelledby="revision-title">
      <div className="bar">
        <h3 id="revision-title">Revisões</h3>
        {!article ? <span className="muted">Escolha um artigo.</span> : !selected ?
          !error && <span>A carregar revisões…</span> : <>
          <select className="in" aria-label="Histórico" value={revisionId} disabled={busy}
            onChange={event => choose(event.target.value)}>
            {revisions.map(row => <option key={row.id} value={row.id}>{row.revision_code} · {labels[row.status]}</option>)}
          </select>
          {selected.approved_at && <span className="muted">Aprovada em {new Date(selected.approved_at).toLocaleString('pt-PT')}</span>}
          <span className="grow" />
          {selected.status === 'draft' && canApprove && <button className="btn pri" disabled={busy || pendingChanges || !bom}
            onClick={() => void approveRevision()}>Aprovar {selected.revision_code}</button>}
          {!draft && canEdit && selected.status === 'approved' && <form className="bar" onSubmit={event => void createRevision(event)}>
            <input ref={revisionCode} aria-label="Nova revisão" className="in" placeholder="Nova revisão" value={code}
              onChange={event => setCode(event.target.value)} maxLength={32} required />
            <button className="btn pri" disabled={busy || !code.trim()}>Criar rascunho</button>
          </form>}
        </>}
      </div>
      {selected && article && (selected.snapshot ? <details>
        <summary>{selected.snapshot.article.components.length} na lista de corte · {selected.snapshot.article.documents.length} {selected.snapshot.article.documents.length === 1 ? 'desenho' : 'desenhos'}</summary>
        <ul>{selected.snapshot.article.components.map(row => <li key={row.id}>{row.code} · {row.quantity} un.</li>)}
          {selected.snapshot.article.documents.map(doc => <li key={doc.id}>
            <a href={revisionDocumentUrl(article.id, selected.id, doc.id)} target="_blank" rel="noreferrer">{doc.name}</a>
          </li>)}
        </ul>
      </details> : <p className="muted">{canEdit ? 'Edite os dados e desenhos na ficha do artigo enquanto estiver em rascunho.' :
          'Consulte os dados e desenhos na ficha do artigo.'}</p>)}
    </section>
    {article && selected && bom ? <BomEditor key={revisionId} {...{ article, articles, bom, busy, dirty, setBusy, setDirty, setBom, setAdding }}
      revision={selected} editRevision={editRevision} editable={canEditBom && selected.status === 'draft'} />
      : <section className="card bom-panel"><h3>BOM</h3>
        <p className="muted">{!selected ? 'Escolha uma revisão.' : error ? 'BOM indisponível.' : 'A carregar BOM…'}</p>
      </section>}
  </WorkspacePageFrame>;
}
