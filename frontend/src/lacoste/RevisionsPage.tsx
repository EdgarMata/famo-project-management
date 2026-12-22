import { useEffect, useState, type FormEvent } from 'react';

import {
  approveArticleRevision, createArticleRevision, listArticleRevisions, listArticles, revisionDocumentUrl,
  type ArticleCard, type ArticleRevision,
} from '../catalogue/api';
import { PreparedSection, WorkspacePageFrame } from './WorkspacePages';

const labels = { draft: 'Rascunho', approved: 'Aprovada', obsolete: 'Obsoleta' };

export function RevisionsPage({ workspaceId, canEdit, canApprove, refresh }: {
  workspaceId: string | null;
  canEdit: boolean;
  canApprove: boolean;
  refresh: () => void;
}) {
  const [articles, setArticles] = useState<ArticleCard[]>([]);
  const [articleId, setArticleId] = useState('');
  const [revisions, setRevisions] = useState<ArticleRevision[]>([]);
  const [revisionId, setRevisionId] = useState('');
  const [code, setCode] = useState('');
  const [version, setVersion] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    listArticles(controller.signal).then(rows => {
      setArticles(rows);
      setArticleId(current => current || rows.find(row => (row.workspace_id || row.id) === workspaceId)?.id || '');
    }).catch(reason => {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : 'Não foi possível carregar os artigos.');
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [workspaceId]);

  useEffect(() => {
    if (!articleId) return;
    const controller = new AbortController();
    listArticleRevisions(articleId, controller.signal).then(rows => {
      setRevisions(rows);
      setRevisionId(current => rows.some(row => row.id === current)
        ? current : (rows.find(row => row.status === 'draft') || rows.find(row => row.status === 'approved') || rows[0])?.id || '');
      setError('');
    }).catch(reason => {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : 'Não foi possível carregar as revisões.');
    });
    return () => controller.abort();
  }, [articleId, version]);

  const article = articles.find(row => row.id === articleId);
  const selected = revisions.find(row => row.id === revisionId);
  const draft = revisions.find(row => row.status === 'draft');

  async function createRevision(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const created = await createArticleRevision(articleId, code.trim());
      setCode('');
      setRevisionId(created.id);
      setVersion(current => current + 1);
      refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível criar a revisão.');
    } finally {
      setBusy(false);
    }
  }

  async function approveRevision() {
    if (!draft || !window.confirm(`Aprovar a revisão ${draft.revision_code}? O conteúdo técnico ficará imutável.`)) return;
    setBusy(true);
    setError('');
    try {
      await approveArticleRevision(articleId, draft.id);
      setRevisionId(draft.id);
      setVersion(current => current + 1);
      refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível aprovar a revisão.');
    } finally {
      setBusy(false);
    }
  }

  return <WorkspacePageFrame title="BOM e Revisões">
    <a className="workspace-back" href="#biblioteca">Voltar à Biblioteca</a>
    <div className="prepared-grid">
      <PreparedSection title="BOM">A árvore multinível e o cálculo de necessidades serão preparados noutra tarefa.</PreparedSection>
      <section className="card prepared-section" aria-labelledby="revision-title">
        <h3 id="revision-title">Revisões</h3>
        {loading ? <p>A carregar artigos…</p> : <label>Artigo
          <select className="in" value={articleId} onChange={event => {
            setArticleId(event.target.value); setRevisionId(''); setRevisions([]);
          }}>
            <option value="">Escolher artigo…</option>
            {articles.map(row => <option key={row.id} value={row.id}>
              {row.reference} · {row.name} · {row.project_id ? `Projeto ${row.project_id}` : 'Global'}
            </option>)}
          </select>
        </label>}
        {error && <p role="alert">{error}</p>}
        {article && <>
          <p><a href={'#artigo-' + (article.workspace_id || article.id)}>Abrir ficha do artigo</a></p>
          <label>Histórico
            <select className="in" value={revisionId} onChange={event => setRevisionId(event.target.value)}>
              {revisions.map(row => <option key={row.id} value={row.id}>{row.revision_code} · {labels[row.status]}</option>)}
            </select>
          </label>
          {selected && <div>
            <p><b>{selected.revision_code}</b> · {labels[selected.status]}
              {selected.approved_at && <> · aprovada em {new Date(selected.approved_at).toLocaleString('pt-PT')}</>}
            </p>
            {selected.snapshot ? <>
              <p>{selected.snapshot.article.components.length} componentes · {selected.snapshot.article.documents.length} desenhos</p>
              {selected.snapshot.article.components.length > 0 && <ul>
                {selected.snapshot.article.components.map(row => <li key={row.id}>{row.code} · {row.quantity} un.</li>)}
              </ul>}
              {selected.snapshot.article.documents.length > 0 && <ul>
                {selected.snapshot.article.documents.map(doc => <li key={doc.id}>
                  <a href={revisionDocumentUrl(article.id, selected.id, doc.id)} target="_blank" rel="noreferrer">{doc.name}</a>
                </li>)}
              </ul>}
            </> : <p>Edite os dados e desenhos na ficha do artigo enquanto estiver em rascunho.</p>}
          </div>}
          {draft && canApprove && <button className="btn pri" type="button" disabled={busy} onClick={() => void approveRevision()}>
            Aprovar {draft.revision_code}
          </button>}
          {!draft && canEdit && <form onSubmit={event => void createRevision(event)}>
            <label>Nova revisão
              <input className="in" value={code} onChange={event => setCode(event.target.value)}
                maxLength={32} required />
            </label>
            <button className="btn pri" disabled={busy || !code.trim()}>Criar rascunho</button>
          </form>}
        </>}
      </section>
    </div>
  </WorkspacePageFrame>;
}
