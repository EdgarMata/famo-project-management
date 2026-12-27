import { Fragment, useState } from 'react';
import { saveBom, type ArticleCard, type ArticleRevision } from '../catalogue/api';
import { BomDialog } from './BomDialog';
import {
  destination, dimensions, explode, internal, move, moves, scope, types,
  type Bom, type Direction, type Group, type Kind, type Line, type Row,
} from './bom';

interface Props {
  article: ArticleCard;
  articles: ArticleCard[];
  revision: ArticleRevision;
  editable: boolean;
  bom: Bom;
  busy: boolean;
  dirty: boolean;
  editRevision?: { label: string; action: () => void };
  setBom: (value: Bom) => void;
  setBusy: (value: boolean) => void;
  setDirty: (value: boolean) => void;
  setAdding: (value: boolean) => void;
}

const kinds = Object.keys(types) as Kind[];

interface Insertion {
  anchor: string;
  parent: string | null;
  index: number;
  depth: number;
}

interface PendingRow {
  at: Insertion;
  line?: Line;
  branches?: Bom['branches'];
}

function SymbolIcon({ kind }: { kind: Kind }) {
  const paths = {
    assembly: 'M12 2 3 7l9 5 9-5-9-5ZM3 7v10l9 5 9-5V7M12 12v10M7.5 4.5l9 5V14',
    part: 'm2 12 13-7 7 4-13 7-7-4Zm0 0v4l7 4 13-7V9M9 16v4',
    hardware: 'M14 3 21 10l-2 2-7-7 2-2Zm0 4L4 17l-1 4 4-1L17 10M5 16l5 1m-2-4 5 1m-2-4 5 1',
  };
  return <svg className={'bom-icon ' + kind} role="img" aria-label={types[kind]} viewBox="0 0 24 24"
    fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round">
    <path d={paths[kind]} />
  </svg>;
}

function measures(line: Line) {
  return ['Bruto', 'Corte'].map((label, index) => {
    const values = dimensions.slice(index * 3, index * 3 + 3).map(key => line[key]);
    if (!values.some(Boolean)) return '';
    const measurement = values.every(Boolean) ? values.join(' × ') :
      values.map((value, i) => value ? ['C', 'L', 'Esp.'][i] + ' ' + value : '').filter(Boolean).join(' · ');
    return label + ' ' + measurement + ' mm';
  }).filter(Boolean).join(' · ');
}

function reference({ line, linked }: Row) {
  return [line.reference, linked?.revision_code, linked && scope(linked)].filter(Boolean).join(' · ');
}

function Totals({ groups }: { groups: Group[] }) {
  return <section className="bom-totals" aria-labelledby="bom-totals-title">
    <h3 id="bom-totals-title">Totais por componente</h3>
    {!groups.length && <span className="muted">Sem componentes ou ferragens.</span>}
    {groups.map(({ first, total, sources }) => <div key={first.key} className="bom-group">
      <div>
        <b>{first.line.name}</b> <span className="mono">{reference(first)}</span>
        <small>{[first.line.material, first.line.finish, measures(first.line)].filter(Boolean).join(' · ')}</small>
      </div>
      <div>{sources.map(source => <div key={source.key}>{source.path} <b>· {String(source.total)} un.</b></div>)}</div>
      <strong>{String(total)} un.</strong>
    </div>)}
  </section>;
}

function positive(value: number | null) {
  return value !== null && Number.isInteger(value) && value > 0 && value <= 2147483647;
}

export function BomEditor({ article, articles, revision, editable, bom, busy, dirty, editRevision, setBom, setBusy, setDirty, setAdding }: Props) {
  const [count, setCount] = useState(1);
  const [pending, setPending] = useState<PendingRow>();
  const [collapsed, setCollapsed] = useState(new Set<string>());
  const [dialog, setDialog] = useState<{ line: Line; creating: boolean }>();
  const [error, setError] = useState('');
  const valid = bom.lines.every(line => positive(line.quantity));
  const canSave = dirty || bom.template;
  const calculate = valid && positive(count);
  const { rows, groups } = explode(bom, calculate ? count : 0, collapsed);
  const visibleRows = rows.filter(row => !row.hidden);

  function change(lines: Line[], branches = bom.branches) {
    setBom({ ...bom, lines, branches });
    setDirty(true);
  }

  function update(line: Line, branches = bom.branches) {
    change(bom.lines.map(other => line.id === other.id ? line : other), branches);
  }

  function expand(key: string) {
    const next = new Set(collapsed);
    const path = rows.find(row => !row.inherited && row.line.id === key)?.key;
    for (const id of collapsed) {
      if (id === path || path?.startsWith(id + '/')) next.delete(id);
    }
    setCollapsed(next);
  }

  function focusLine(id: string) {
    requestAnimationFrame(() => document.getElementById('occ-' + id)?.focus());
  }

  function focusPending(field: 'type' | 'name') {
    requestAnimationFrame(() => document.getElementById('bom-new-' + field)?.focus());
  }

  function newLine(kind: Kind, parent: string | null): Line {
    return {
      id: crypto.randomUUID(), kind, parent_id: parent, name: '', reference: '',
      quantity: 1, child_revision_id: null, material: '', finish: '',
    };
  }

  function addAt(at: Insertion, kind?: Kind) {
    setPending({ at, line: kind ? newLine(kind, at.parent) : undefined });
    setAdding(true);
    focusPending(kind ? 'name' : 'type');
  }

  function addBelow(row: Row) {
    const { line, key, depth } = row;
    if (internal(line)) {
      expand(line.id);
      const firstChild = bom.lines.findIndex(other => other.parent_id === line.id);
      addAt({ anchor: key, parent: line.id, index: firstChild < 0 ? bom.lines.length : firstChild, depth: depth + 1 });
    } else {
      const lastDescendant = visibleRows.filter(other => other.key.startsWith(key + '/')).at(-1);
      addAt({ anchor: lastDescendant?.key ?? key, parent: line.parent_id,
        index: bom.lines.findIndex(other => other.id === line.id) + 1, depth });
    }
  }

  function cancelAdd() {
    setPending(undefined);
    setAdding(false);
  }

  function confirmAdd() {
    if (!pending?.line || !pending.line.name.trim() || !positive(pending.line.quantity)) return;
    const line = { ...pending.line, name: pending.line.name.trim(), reference: pending.line.reference.trim() };
    const lines = [...bom.lines];
    lines.splice(pending.at.index, 0, line);
    change(lines, { ...bom.branches, ...pending.branches });
    cancelAdd();
    focusLine(line.id);
  }

  function renderPending(anchor: string) {
    if (!pending || pending.at.anchor !== anchor) return null;
    const { line, at } = pending;
    const indent = { paddingInlineStart: 'min(' + at.depth * 18 + 'px, 32%)' };
    if (!line) return <div className="bar bom-row bom-choice" role="group" aria-label="Tipo da nova linha"
      onKeyDown={event => { if (event.key === 'Escape') cancelAdd(); }}>
      <span>Inserir</span>
      {kinds.map((kind, i) => <button key={kind} type="button" className="btn"
        aria-label={types[kind]} id={i === 0 ? 'bom-new-type' : undefined} onClick={() => {
          setPending({ at, line: newLine(kind, at.parent) });
          focusPending('name');
        }}><SymbolIcon kind={kind} /> {types[kind]}</button>)}
      <button type="button" className="btn sm danger" aria-label="Cancelar nova linha" onClick={cancelAdd}>×</button>
    </div>;
    return <form className="bom-grid bom-row bom-pending" aria-label={'Nova linha · ' + types[line.kind]}
      onSubmit={event => { event.preventDefault(); confirmAdd(); }}
      onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); cancelAdd(); } }}>
      <div className="bom-name" style={indent}>
        <SymbolIcon kind={line.kind} />
        <label><span>Designação</span><input id="bom-new-name" className="in" placeholder="Designação" required maxLength={180}
          value={line.name} readOnly={!!line.child_revision_id}
          onChange={event => setPending({ ...pending, line: { ...line, name: event.target.value } })} /></label>
      </div>
      <label className="bom-ref"><span>Referência</span><input className="in" placeholder="Referência" maxLength={80}
        value={line.reference} readOnly={!!line.child_revision_id}
        onChange={event => setPending({ ...pending, line: { ...line, reference: event.target.value } })} /></label>
      {(['material', 'finish'] as const).map(field => <label key={field} className={'bom-' + field}>
        <span>{field === 'material' ? 'Material' : 'Acabamento'}</span>
        <input className="in" maxLength={140} value={line[field]}
          onChange={event => setPending({ ...pending, line: { ...line, [field]: event.target.value } })} />
      </label>)}
      <label className="bom-per"><span>Qtd. por conjunto</span>
        <input className="in" type="number" min={1} max={2147483647} required value={line.quantity || ''}
          onChange={event => setPending({ ...pending, line: { ...line, quantity: Number(event.target.value) } })} />
      </label>
      <strong className="bom-total"><span>Total</span>–</strong>
      <div className="bom-actions">
        <button type="button" className="btn sm bom-library" onClick={() => setDialog({ line, creating: true })}>Da Biblioteca</button>
        <button type="submit" className="btn sm bom-confirm" title="Confirmar nova linha" aria-label="Confirmar nova linha"
          disabled={!line.name.trim() || !positive(line.quantity)}>✓</button>
        <button type="button" className="btn sm danger" title="Cancelar nova linha" aria-label="Cancelar nova linha" onClick={cancelAdd}>×</button>
      </div>
    </form>;
  }

  function remove(row: Row) {
    const children = rows.filter(other => other.key.startsWith(row.key + '/'));
    if (children.length && !window.confirm(`Remover «${row.line.name}» e ${children.length} ${children.length === 1 ? 'descendente' : 'descendentes'} desta árvore? Os artigos da Biblioteca serão preservados.`)) return;
    const ids = new Set([row.line.id, ...children.filter(child => !child.inherited).map(child => child.line.id)]);
    change(bom.lines.filter(line => !ids.has(line.id)));
  }

  function reposition(line: Line, direction: Direction) {
    const target = destination(bom.lines, line, direction);
    if (!target) return;
    if (target.parent) expand(target.parent);
    change(move(bom.lines, line, direction));
    focusLine(line.id);
  }

  async function save() {
    setBusy(true);
    setError('');
    try {
      setBom(await saveBom(article.id, revision.id, bom));
      setDirty(false);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Erro ao gravar a BOM.');
    } finally {
      setBusy(false);
    }
  }

  return <section className="card bom-panel bom-editor" aria-labelledby="bom-title">
    <div className="bar">
      <h3 id="bom-title">{bom.template ? 'BOM 00 · Por validar'
        : 'BOM · ' + (revision.snapshot?.article.reference || article.reference) + ' · ' + revision.revision_code}</h3>
      <label className="bar">Qtd. de móveis
        <input className="in bom-qty" type="number" min={1} max={2147483647} value={count || ''}
          onChange={event => setCount(Number(event.target.value))} />
      </label>
      <span className="grow" />
      {editable ? <>
        <span className={canSave ? 'bom-warning' : 'muted'} role="status">
          {dirty ? 'Alterações por gravar' : bom.template ? 'Modelo por gravar' : 'BOM gravada'}
        </span>
        <button type="button" className="btn pri" onClick={() => void save()} disabled={busy || !!pending || !canSave || !valid}>Gravar BOM</button>
      </> : <>
        <span className="tag">Só consulta</span>
        {editRevision && <button type="button" className="btn pri" disabled={busy}
          onClick={editRevision.action}>{editRevision.label}</button>}
      </>}
    </div>
    {bom.template && <p className="muted">
      Modelo inicial a partir da lista de corte da revisão técnica {revision.revision_code}.
      {editable ? ' Reveja os componentes e as quantidades e grave a árvore no rascunho.'
        : ' Pode usar este modelo como ponto de partida num rascunho.'}
    </p>}
    {error && <p role="alert">{error} As alterações continuam no editor.</p>}
    {!calculate && <p role="alert">{bom.template && !valid
      ? 'Há quantidades por confirmar. Preencha as quantidades por conjunto no rascunho antes de calcular o total.'
      : 'Indique quantidades inteiras positivas até 2 147 483 647.'}</p>}
    {editable && <div className="bar bom-tools">
      {kinds.map(kind => <button key={kind} className="btn" aria-label={'Adicionar ' + types[kind]} disabled={busy || !!pending}
        onClick={() => addAt({ anchor: 'end', parent: null, index: bom.lines.length, depth: 0 }, kind)}>
        <SymbolIcon kind={kind} /> + {types[kind]}
      </button>)}
    </div>}
    <div className="bom-tree">
      <div className="bom-grid bom-columns" aria-hidden="true">
        <span>Designação</span><span>Referência</span><span>Material</span><span>Acabamento</span>
        <span>Qtd. por conjunto</span><span>Total</span>{editable && <span>Ações</span>}
      </div>
      <div className="bom-grid bom-row bom-root" role="group" aria-label="Artigo principal">
        <div className="bom-name">
          {editable && <button type="button" className="btn sm ghost bom-add" title="Adicionar na raiz" aria-label="Adicionar na raiz"
            disabled={busy || !!pending} onClick={() => addAt({ anchor: 'root', parent: null, index: 0, depth: 0 })}>+</button>}
          <SymbolIcon kind="assembly" />
          <b>{revision.snapshot?.article.name || article.name}</b>
        </div>
        <span className="mono bom-ref">{revision.snapshot?.article.reference || article.reference}</span>
        <strong className="bom-total"><span>Total</span>{positive(count) ? count : '–'}</strong>
        {editable && <span className="bom-actions" />}
      </div>
      {renderPending('root')}
      {!rows.length && !pending && <p className="muted">Esta revisão ainda não tem linhas.</p>}
      {visibleRows.map(row => {
        const { line, key, inherited, expandable } = row;
        const write = editable && !inherited && !busy;
        const structural = write && !pending;
        return <Fragment key={key}>
          <div className="bom-grid bom-row"
            role="group" aria-label={row.path} tabIndex={-1} id={inherited ? undefined : 'occ-' + line.id}>
            <div className="bom-name" style={{ paddingInlineStart: 'min(' + row.depth * 18 + 'px, 32%)' }}>
              {editable && !inherited && <button type="button" className="btn sm ghost bom-add"
                title="Adicionar abaixo" aria-label={'Adicionar abaixo de ' + line.name}
                disabled={!structural} onClick={() => addBelow(row)}>+</button>}
              {expandable ? <button className="btn sm ghost" aria-expanded={!collapsed.has(key)} disabled={!!pending}
                aria-label={(collapsed.has(key) ? 'Expandir ' : 'Recolher ') + line.name}
                onClick={() => collapsed.has(key) ? expand(key) : setCollapsed(new Set(collapsed).add(key))}>
                {collapsed.has(key) ? '▸' : '▾'}
              </button> : <span className="bom-spacer" />}
              <SymbolIcon kind={line.kind} />
              <div><b>{line.name}</b><small>{measures(line)}</small></div>
            </div>
            <span className="mono bom-ref">{reference(row)}</span>
            {(['material', 'finish'] as const).map(field => <label key={field} className={'bom-' + field}>
              <span>{field === 'material' ? 'Material' : 'Acabamento'}</span>
              {write ? <input className="in" value={line[field]} maxLength={140}
                onChange={event => update({ ...line, [field]: event.target.value })} /> : line[field]}
            </label>)}
            <label className="bom-per"><span>Qtd. por conjunto</span>
              {write ? <input className="in" type="number" min={1} max={2147483647} value={line.quantity || ''}
                onChange={event => {
                  const quantity = Number(event.target.value);
                  update({ ...line, quantity: positive(quantity) ? quantity : 0 });
                }} /> : line.quantity ?? 'Por confirmar'}
            </label>
            <strong className="bom-total"><span>Total</span>{calculate ? String(row.total) : '–'}</strong>
            {editable && <div className="bom-actions">
              {inherited ? <small>Revisão ligada</small> : <>
                {(Object.keys(moves) as Direction[]).map(direction => <button key={direction} className="btn sm"
                  disabled={!structural || !destination(bom.lines, line, direction)} onClick={() => reposition(line, direction)}
                  title={moves[direction][1]} aria-label={moves[direction][1] + ' · ' + line.name}>{moves[direction][0]}</button>)}
                <button className="btn sm" title="Editar ocorrência" aria-label={'Editar ' + line.name} disabled={!structural}
                  onClick={() => setDialog({ line, creating: false })}>✎</button>
                <button className="btn sm danger" title="Remover ocorrência" aria-label={'Remover ' + line.name}
                  disabled={!structural} onClick={() => remove(row)}>×</button>
              </>}
            </div>}
          </div>
          {renderPending(key)}
        </Fragment>;
      })}
      {renderPending('end')}
    </div>
    {calculate && <Totals groups={groups} />}
    {dialog && <BomDialog {...dialog} article={article} articles={articles} onClose={() => setDialog(undefined)}
      onApply={(line, branches) => {
        if (dialog.creating && pending) {
          setPending({ ...pending, line, branches });
          focusPending('name');
        } else {
          update(line);
          focusLine(line.id);
        }
        setDialog(undefined);
      }} />}
  </section>;
}
