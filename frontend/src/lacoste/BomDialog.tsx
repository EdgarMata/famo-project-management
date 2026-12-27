import { useEffect, useRef, useState, type FormEvent } from 'react';
import { listArticleRevisions, loadBom, type ArticleCard, type ArticleRevision } from '../catalogue/api';
import { dimensions, scope, searchArticles, types, type Bom, type Line } from './bom';

interface Props {
  line: Line;
  articles: ArticleCard[];
  article: ArticleCard;
  creating: boolean;
  onClose: () => void;
  onApply: (line: Line, branches: Bom['branches']) => void;
}

export function BomDialog({ line, articles, article, creating, onClose, onApply }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [values, setValues] = useState(line);
  const library = creating;
  const [query, setQuery] = useState('');
  const [item, setItem] = useState('');
  const [revisions, setRevisions] = useState<ArticleRevision[]>();
  const [revisionId, setRevisionId] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const selected = revisions?.find(row => row.id === revisionId);
  const choices = searchArticles(articles, query).filter(row => row.id !== article.id &&
    (!row.project_id || row.project_id === article.project_id));

  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);

  useEffect(() => {
    if (!item) return;
    const controller = new AbortController();
    listArticleRevisions(item, controller.signal).then(rows => {
      if (controller.signal.aborted) return;
      const frozen = rows.filter(row => row.snapshot);
      setRevisions(frozen);
      setRevisionId(frozen.find(row => row.status === 'approved')?.id || '');
    }).catch(reason => {
      if (!controller.signal.aborted) setError(reason.message);
    });
    return () => controller.abort();
  }, [item]);

  function chooseItem(id: string) {
    setItem(id);
    setRevisions(undefined);
    setRevisionId('');
    setError('');
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!library) {
      onApply({ ...values, name: values.name.trim(), reference: values.reference.trim() }, {});
      return;
    }
    if (!selected?.snapshot) return;
    setBusy(true);
    try {
      const { lines, branches, template } = await loadBom(item, selected.id);
      const linkedLines = template ? [] : lines;
      if (Object.values(branches).some(branch => branch.article_id === article.id)) {
        throw new Error('Esta ligação criaria um ciclo entre artigos.');
      }
      if (linkedLines.length && line.kind !== 'assembly') {
        throw new Error('A revisão contém uma BOM. Adicione-a como conjunto.');
      }
      const { name, reference, project_id } = selected.snapshot.article;
      onApply({ ...values, name, reference, child_revision_id: selected.id }, {
        ...branches, [selected.id]: { article_id: item, project_id, revision_code: selected.revision_code, lines: linkedLines },
      });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Erro ao consultar a revisão.');
      setBusy(false);
    }
  }

  return <dialog ref={dialog} className="bom-dialog" aria-labelledby="bom-dialog-title"
    onCancel={event => { event.preventDefault(); if (!busy) onClose(); }}>
    <form className="modal" onSubmit={event => void submit(event)}>
      <header><h2 id="bom-dialog-title">{creating ? 'Adicionar' : 'Editar'} · {types[line.kind]}</h2></header>
      <fieldset className="body" disabled={busy}>
        {library ? <>
          <label className="clf">Pesquisar na Biblioteca
            <input type="search" className="in" value={query} onChange={event => {
              setQuery(event.target.value); chooseItem('');
            }} />
          </label>
          <select className="in" aria-label="Artigo da Biblioteca" value={item} required onChange={event => chooseItem(event.target.value)}>
            <option value="">{choices.length ? 'Escolher artigo…' : 'Sem resultados'}</option>
            {choices.map(row => <option key={row.id} value={row.id}>{row.reference} · {row.name} · {scope(row)}</option>)}
          </select>
          {item && (!revisions ? !error && <span>A carregar revisões…</span> : !revisions.length ?
            <span>Este artigo ainda não tem uma revisão aprovada.</span> :
            <label className="clf">Revisão a ligar
              <select className="in" value={revisionId} required onChange={event => setRevisionId(event.target.value)}>
                {revisions.map(row => <option key={row.id} value={row.id}>
                  {row.snapshot?.article.reference} · {row.snapshot?.article.name} · {row.revision_code} · {row.status === 'approved' ? 'Aprovada' : 'Obsoleta'}
                </option>)}
              </select>
            </label>)}
        </> : <div className="form">
          <label>Designação<input className="in" required maxLength={180} value={values.name} readOnly={!!line.child_revision_id}
            onChange={event => setValues({ ...values, name: event.target.value })} /></label>
          <label>Referência<input className="in" maxLength={80} value={values.reference} readOnly={!!line.child_revision_id}
            onChange={event => setValues({ ...values, reference: event.target.value })} /></label>
        </div>}
        {(library || line.child_revision_id) && <small>Os valores abaixo aplicam-se apenas a esta ocorrência. A estrutura ligada é de consulta.</small>}
        <div className="form">
          <label>Material<input className="in" maxLength={140} value={values.material}
            onChange={event => setValues({ ...values, material: event.target.value })} /></label>
          <label>Acabamento<input className="in" maxLength={140} value={values.finish}
            onChange={event => setValues({ ...values, finish: event.target.value })} /></label>
          <label>Qtd. por conjunto<input className="in" type="number" min={1} max={2147483647} required
            value={values.quantity || ''} onChange={event => setValues({ ...values, quantity: Number(event.target.value) })} /></label>
        </div>
        {line.kind === 'part' && <div className="bom-measures">
          {['Em bruto', 'Corte'].map((label, i) => <fieldset key={label}>
            <legend>{label} (mm)</legend>
            {dimensions.slice(i * 3, i * 3 + 3).map((field, j) => <label className="clf" key={field}>
              {['Comprimento', 'Largura', 'Espessura'][j]}
              <input className="in" type="number" min={1} max={2147483647} value={values[field] ?? ''}
                onChange={event => setValues({ ...values, [field]: event.target.value ? Number(event.target.value) : null })} />
            </label>)}
          </fieldset>)}
        </div>}
        {error && <p role="alert">{error}</p>}
      </fieldset>
      <footer>
        <button type="button" className="btn" disabled={busy} onClick={onClose}>Cancelar</button>
        <button className="btn pri" disabled={busy || (library ? !selected : !values.name.trim())}>
          {creating ? 'Usar revisão' : 'Aplicar'}
        </button>
      </footer>
    </form>
  </dialog>;
}
