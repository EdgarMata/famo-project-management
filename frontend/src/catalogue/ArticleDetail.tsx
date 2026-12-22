import { Fragment, useState } from 'react';

import {
  type Article, type Component, type Drawing, drawingUrl, moveDrawingForward, removeDrawing, renameDrawing,
} from './api';
import { type ArticleAction, ConfirmRemoval } from './ArticleDialog';
import { DrawingCards } from './DrawingCards';
import { DrawingViewer, type Selection, Thumbnail } from './Drawings';
import { useDrawingCommands } from './useDrawingCommands';

const sectors = [
  ['corte', 'Corte', 'COR'], ['folha', 'Folha', 'FOL'], ['esquadrejadora', 'Esquadrejadora', 'ESQ'],
  ['orlagem', 'Orlagem', 'ORL'], ['maquinacao', 'Maquinação / furação', 'MAQ'],
  ['marcenaria', 'Marcenaria', 'MAR'], ['polimento', 'Polimento', 'POL'],
  ['montagem', 'Montagem', 'MON'], ['embalagem', 'Embalagem', 'EMB'],
] as const;
const machines = ['BIESSE', 'M600', 'LASER', 'UX200'];
const dateFormat = new Intl.DateTimeFormat('pt-PT', { timeZone: 'UTC' });
const numberFormat = new Intl.NumberFormat('pt-PT');

function Route({ steps }: { steps: string[] }) {
  const active = sectors.filter(([id]) => steps.includes(id));
  return active.length
    ? <span className="route">{active.map(([id, title, abbr], index) =>
        <Fragment key={id}>{index > 0 && <span className="ar">›</span>}<span className="st" title={title}>{abbr}</span></Fragment>)}</span>
    : <span className="muted">—</span>;
}

const tabs = [
  ['geral', 'Desenho geral'], ['comp', 'Componentes'], ['codigos', 'Lista de corte'],
  ['processo', 'Gama operatória'], ['lojas', 'Projetos'],
] as const;
type Tab = (typeof tabs)[number][0];

const pending = 'Disponível na aplicação original. Migração pendente.';

export function ArticleDetail({ article, canWrite, onAction, onChange, onUnauthorized }: {
  article: Article;
  canWrite: boolean;
  onAction: (action: ArticleAction) => void;
  onChange: (article: Article) => void;
  onUnauthorized: () => void;
}) {
  const [tab, setTab] = useState<Tab>('geral');
  const [selection, setSelection] = useState<Selection | null>(null);
  const [removal, setRemoval] = useState<Drawing | null>(null);
  const { id, components, documents } = article;
  const { busy, feedback, upload, mutate } = useDrawingCommands(id, onChange, onUnauthorized);
  const general = documents.filter((doc) => doc.kind !== 'component');
  const drawings = documents.filter((doc) => doc.kind === 'component');
  const printDrawing = general.find((doc) => doc.media_type === 'application/pdf');
  const steps = [...new Set([...article.assembly_steps, ...components.flatMap((row) => row.steps)])];
  const counts = [general.length, components.length, components.length, steps.length, 0];
  const total = components.reduce((sum, row) => sum + row.quantity, 0);

  const openGeneral = (index: number) => setSelection({ documents: general, index });
  const openComponent = (index: number) => setSelection({ documents: drawings, index });
  const commands = {
    articleId: id, canWrite, busy,
    onRename: (drawingId: string, name: string) =>
      mutate(() => renameDrawing(id, drawingId, name), 'Não foi possível guardar o nome do desenho.'),
    onMove: (drawingId: string) => {
      void mutate(() => moveDrawingForward(id, drawingId), 'Não foi possível mover o desenho.');
    },
    onRemove: setRemoval,
  };

  return <>
    <div className="crumbs"><a href="#biblioteca">Biblioteca</a> / {article.reference}</div>
    <div className="card pad head">
      <div className="hthumb thumb"><Thumbnail articleId={id} drawing={general[0]} /></div>
      <div className="info">
        <span className="mono article-reference">{article.reference}</span>
        <h1>{article.name}</h1>
        <div className="kv">
          {article.category && <span><b>Categoria</b>{article.category}</span>}
          <span><b>Gama operatória</b><Route steps={steps} /></span>
          {article.dimensions && <span><b>Dimensões</b><span className="mono">{article.dimensions}</span></span>}
          <span><b>Atualizado</b>{dateFormat.format(new Date(article.updated_on))}</span>
        </div>
        {article.description && <p className="muted article-description">{article.description}</p>}
      </div>
      <div className="bar">
        {printDrawing && <a className="btn pri" href={drawingUrl(id, printDrawing)} target="_blank" rel="noopener">🖨 Imprimir desenho (PDF)</a>}
        <button className="btn" disabled={!canWrite || busy} onClick={() => onAction('edit')}>Editar</button>
        <button className="btn" disabled={!canWrite || busy} onClick={() => onAction('duplicate')}>Duplicar</button>
        <button className="btn danger ghost" disabled={!canWrite || busy} onClick={() => onAction('delete')}>Apagar</button>
      </div>
    </div>
    <div className="subtabs" role="tablist" aria-label="Detalhe do artigo" onKeyDown={(event) => {
      const current = tabs.findIndex(([key]) => key === tab);
      const offsets: Record<string, number> = { ArrowRight: current + 1, ArrowLeft: current - 1, Home: 0, End: tabs.length - 1 };
      if (!(event.key in offsets)) return;
      event.preventDefault();
      const next = tabs[(offsets[event.key] + tabs.length) % tabs.length][0];
      setTab(next);
      document.getElementById('tab-' + next)?.focus();
    }}>{tabs.map(([key, label], index) =>
      <button key={key} id={'tab-' + key} role="tab" aria-selected={tab === key}
        aria-controls="article-panel" tabIndex={tab === key ? 0 : -1}
        className={tab === key ? 'on' : ''} onClick={() => setTab(key)}>
        {label}<span className="cnt">{counts[index]}</span>
      </button>)}</div>
    <section id="article-panel" className="article-panel" role="tabpanel" aria-labelledby={'tab-' + tab}>
      {tab === 'geral' && <DrawingCards {...commands} group="general" documents={general} onOpen={openGeneral}
        onUpload={(files) => upload('general', files)} />}
      {tab === 'comp' && <>
        <div className="bar">
          <span className="muted">{components.length} componentes · {numberFormat.format(total)} peças · retirados da lista de corte</span>
          <span className="grow" /><button className="btn" onClick={() => setTab('codigos')}>Ver lista de corte</button>
        </div>
        {components.length
          ? <div className="card tw"><table className="rt">
              <thead><tr><th>Peça</th><th>Observações</th><th>Tipo de placa</th><th className="num">Qtd</th><th>Desenho</th></tr></thead>
              <tbody>{components.map((row) => {
                const index = drawings.findIndex((drawing) => drawing.component_id === row.id);
                return <tr key={row.id}><td className="mono"><b>{row.code}</b></td><td>{row.notes}</td>
                  <td>{row.material.name}</td><td className="num">{row.quantity}</td>
                  <td>{index === -1 ? <span className="muted">—</span>
                    : <button className="btn sm" onClick={() => openComponent(index)}>
                        Ver {drawings[index].media_type === 'application/pdf' ? 'PDF' : 'imagem'}
                      </button>}</td></tr>;
              })}</tbody>
              <tfoot><tr><td colSpan={3}>Total</td><td className="num">{numberFormat.format(total)}</td><td /></tr></tfoot>
            </table></div>
          : <div className="card empty"><h3>Sem componentes</h3><p>Os componentes aparecem aqui quando o artigo tiver lista de corte.</p></div>}
        <h3 className="component-drawings">Desenhos de componentes</h3>
        <DrawingCards {...commands} group="component" documents={drawings} onOpen={openComponent}
          onUpload={(files) => upload('component', files)} />
      </>}
      {tab === 'codigos' && <CutList article={article} total={total} showRoute={() => setTab('processo')} />}
      {tab === 'processo' && <Process article={article} steps={steps} />}
      {tab === 'lojas' && <div className="card empty"><h3>Ainda não está em nenhum projeto</h3></div>}
    </section>
    {feedback && <div className="toast drawing-toast" role="status">{feedback}</div>}
    {removal && <ConfirmRemoval
      description={<>Apagar o desenho <b>{removal.name}</b>?</>}
      close={() => setRemoval(null)} onUnauthorized={onUnauthorized}
      remove={async () => {
        onChange(await removeDrawing(id, removal.id));
        setRemoval(null);
      }} />}
    {selection && <DrawingViewer articleId={id} reference={article.reference} selection={selection} close={() => setSelection(null)} />}
  </>;
}

const final = ['final_length', 'final_width', 'final_thickness'] as const;
const cut = ['cut_length', 'cut_width', 'cut_thickness'] as const;
const edges = ['edge_c1', 'edge_c2', 'edge_l1', 'edge_l2'] as const;

function CutList({ article, total, showRoute }: { article: Article; total: number; showRoute: () => void }) {
  const groups = new Map<string, Component[]>();
  for (const row of article.components) {
    const group = row.material.cut_group;
    const items = groups.get(group) ?? [];
    items.push(row);
    groups.set(group, items);
  }
  return <>
    <div className="bar">
      <span className="muted">{article.components.length} linhas · {numberFormat.format(total)} peças para {article.furniture_quantity} móvel(eis)</span>
      <span className="grow" />
      {['Colar do Excel', 'Importar PDF / Excel', '+ Linha'].map((label) => <button className="btn" title={pending} disabled key={label}>{label}</button>)}
      <span className="muted">Imprimir:</span>
      {['Excel', 'PDF'].map((label) => <button className="btn" title={pending} disabled key={label}>{label}</button>)}
    </div>
    <div className="card fl">
      <div className="fl-grid">
        <div className="fl-ref">{article.reference}</div>
        <div className="fl-qm"><span>Qtd móveis</span><input aria-label="Quantidade de móveis" value={article.furniture_quantity} readOnly /></div>
        <div className="fl-logo" role="img" aria-label="FAMO" />
        <div className="fl-bib">BIBLIOTECA LACOSTE - LISTA DE CORTE FAMO</div>
        <div className="fl-desc"><input aria-label="Descrição" value={article.name} readOnly /></div>
        <div className="fl-lab fl-last">Data</div>
        <div className="fl-last"><input className="thin" aria-label="Data" value={article.list_date ? dateFormat.format(new Date(article.list_date)) : ''} readOnly /></div>
        <div className="fl-rev fl-last">Revisão <input className="thin" aria-label="Revisão" value={article.revision} readOnly /></div>
      </div>
      <h2 className="fl-corte">CORTE</h2>
      {groups.size === 0 && <div className="empty"><h3>Sem lista de corte</h3></div>}
      {[...groups].map(([group, rows]) => <Fragment key={group}>
        <div className="grpt"><input value={group} aria-label="Material" readOnly /></div>
        <div className="tw"><table className="corte cut-table">
          <thead>
            <tr><th rowSpan={2}>#</th><th rowSpan={2}>Q</th><th colSpan={3} className="grp">Dimensões finais (mm)</th>
              <th colSpan={3} className="grp">Dimensões de corte (mm)</th>
              {['Peça', 'Programa CNC', 'Módulo', 'Observações', 'Tipo de placa', 'CNC'].map((label) => <th rowSpan={2} key={label}>{label}</th>)}
              <th colSpan={4} className="grp">Orlas</th><th rowSpan={2}>Veio</th><th rowSpan={2}>Gama operatória</th>
            </tr>
            <tr>{['C', 'L', 'E', 'C', 'L', 'E', 'C1', 'C2', 'L1', 'L2'].map((label, index) => <th key={index}>{label}</th>)}</tr>
          </thead>
          <tbody>{rows.map((row) => <tr key={row.id}>
            <td className="muted mono">{article.components.indexOf(row) + 1}</td><CutValue value={row.quantity} numeric />
            {final.map((key) => <CutValue key={key} value={row[key]} numeric />)}
            {cut.map((key) => <CutValue key={key} value={row[key]} numeric highlight />)}
            <CutValue value={row.code} mono /><CutValue value={row.cnc_program} mono />
            <td><div className="maqs">{machines.map((machine) =>
              <span className={'maq' + (row.cnc_module === machine ? ' on' : '')} key={machine}>{machine}</span>)}</div></td>
            <CutValue value={row.notes} /><CutValue value={row.material.name} /><CutValue value={row.cnc ? 'X' : ''} />
            {edges.map((key) => <CutValue key={key} value={row[key]} />)}
            <CutValue value={row.grain} /><td><button className="btn sm ghost" onClick={showRoute}><Route steps={row.steps} /></button></td>
          </tr>)}</tbody>
        </table></div>
      </Fragment>)}
    </div>
  </>;
}

function CutValue({ value, numeric, highlight, mono }: {
  value: string | number; numeric?: boolean; highlight?: boolean; mono?: boolean;
}) {
  return <td className={'cell' + (highlight ? ' hl' : '')}>
    <span className={(numeric ? 'num ' : '') + (mono ? 'mono' : '')}>{value}</span>
  </td>;
}

function Process({ article, steps }: { article: Article; steps: string[] }) {
  function checks(row: Pick<Component, 'steps'>, label: string) {
    return sectors.map(([id, title]) =>
      <td key={id}><input type="checkbox" checked={row.steps.includes(id)} disabled aria-label={title + ' — ' + label} /></td>);
  }

  return <>
    <div className="bar"><button className="btn" title={pending} disabled>Aplicar regras automáticas</button>
      <span className="muted">Setores por onde passa cada componente. A última linha mostra as etapas do conjunto.</span>
    </div>
    <div className="card tw"><table className="mx">
      <thead><tr><th>Componente</th><th className="num">Qtd</th>{sectors.map(([id, title]) => <th key={id}>{title}</th>)}</tr></thead>
      <tbody>{article.components.map((row) => <tr key={row.id}>
        <td><span className="tag" title={row.material.name}>{row.material.kind}</span> <span className="mono">{row.code}</span> <span className="muted">{row.material.name}</span></td>
        <td className="num">{row.quantity}</td>{checks(row, row.code)}</tr>)}
        <tr className="artrow"><td><b>Artigo completo (conjunto)</b></td><td className="num">1</td>{checks({ steps: article.assembly_steps }, 'artigo completo')}</tr>
      </tbody>
      <tfoot><tr><td colSpan={2}>Componentes por setor</td>{sectors.map(([id]) =>
        <td className="mono" key={id}>{article.components.filter((row) => row.steps.includes(id)).length + Number(article.assembly_steps.includes(id)) || '·'}</td>)}
      </tr></tfoot>
    </table></div>
    <div className="bar"><b>Gama operatória do artigo:</b> <Route steps={steps} /></div>
  </>;
}
