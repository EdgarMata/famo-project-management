import { useEffect, useRef, useState, type FormEvent } from 'react';

import {
  ApiError, type PilotItem, type PilotWork, cutListUrl, getPilotWork, updateArticle,
} from '../catalogue/api';
import type { MarkSelection } from './MarkActions';
import { createPickGestures, type PickGesture } from './pickGestures';
import { fileUrl } from './platform';
import { operationPoleBadge } from './routingRules';
import type { WorkspaceModule } from './workspaceRoutes';

const headings: Record<WorkspaceModule, string> = {
  lojas: 'Projetos', fabrico: 'Fabrico', biblioteca: 'Biblioteca de artigos', producao: 'Produção',
};
const errorMessage = (error: unknown) => error instanceof Error ? error.message : 'Não foi possível concluir o pedido.';

function EditTechnical({ item, refresh }: { item: PilotItem; refresh: () => void }) {
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true); setError('');
    try {
      await updateArticle(item.article_id, {
        reference: item.reference, name: item.name, category: item.category,
        description: String(form.get('description')), dimensions: String(form.get('dimensions')),
      });
      setEditing(false); refresh();
    } catch (error) { setError(errorMessage(error)); }
    finally { setBusy(false); }
  }

  return editing ? <form className="access-editor" onSubmit={save}>
    {error && <p role="alert">{error}</p>}
    <label>Descrição<textarea className="in" name="description" defaultValue={item.description} maxLength={10000} /></label>
    <label>Dimensões<input className="in" name="dimensions" defaultValue={item.dimensions} maxLength={120} /></label>
    <div className="bar access-controls">
      <button className="btn pri" disabled={busy}>Guardar dados técnicos</button>
      <button className="btn" type="button" disabled={busy} onClick={() => setEditing(false)}>Cancelar</button>
    </div>
  </form> : <button className="btn" onClick={() => { setEditing(true); setError(''); }}>Editar dados técnicos</button>;
}

export function PilotWorkspace({ module, onLogout, markRevision, showMarks }: {
  module: WorkspaceModule; onLogout: () => void; markRevision: number;
  showMarks: (selection: MarkSelection, gesture: PickGesture) => void;
}) {
  const [work, setWork] = useState<PilotWork>();
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const [poleFilter, setPoleFilter] = useState('');
  const [sectorFilter, setSectorFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const gestures = useRef(createPickGestures());
  useEffect(() => {
    const active = gestures.current;
    return () => active.clear();
  }, [module]);

  useEffect(() => {
    const controller = new AbortController();
    let timer: number;
    async function read() {
      try {
        const value = await getPilotWork(controller.signal);
        if (!controller.signal.aborted) { setWork(value); setError(''); }
      } catch (error) {
        if (controller.signal.aborted) return;
        if (error instanceof ApiError && error.status === 401) onLogout();
        else { setWork(undefined); setError(errorMessage(error)); }
      } finally {
        if (!controller.signal.aborted) timer = window.setTimeout(() => void read(), 2500);
      }
    }
    void read();
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [onLogout, revision, markRevision]);

  const refresh = () => setRevision(value => value + 1);
  const operational = module === 'fabrico' || module === 'producao';
  const allOperations = work?.projects.flatMap(project => project.items.flatMap(item => item.operations)) ?? [];
  const poles = new Map<string, string>();
  const sectors = new Map<string, string>();
  for (const operation of allOperations) {
    sectors.set(operation.sector, operation.sector_label);
    if (operation.pole) poles.set(operation.pole, operation.pole_label ?? operation.pole);
    else for (const pole of operation.eligible_poles) poles.set(pole.id, pole.name);
  }
  const visibleTypes = new Map((work?.projects ?? []).flatMap(project => project.project_type
    ? [[project.project_type.id, project.project_type.name + (project.project_type.active ? '' : ' (arquivado)')] as const]
    : []));
  const projects = (work?.projects ?? []).filter(project => module !== 'lojas' || !typeFilter
    || (typeFilter === '!sem-tipo' ? !project.project_type : project.project_type?.id === typeFilter)).map(project => !operational ? project : ({
    ...project,
    items: project.items.map(item => ({
      ...item, operations: item.operations.filter(operation => (!sectorFilter || operation.sector === sectorFilter)
        && (!poleFilter || operation.pole === poleFilter || (!operation.pole && operation.eligible_poles.some(pole => pole.id === poleFilter)))),
    })).filter(item => item.operations.length),
  })).filter(project => !operational || project.items.length);

  return <div className="pilot-workspace" aria-label={headings[module]}>
    {module === 'lojas' && (work?.projects.length ?? 0) > 0 && <div className="bar">
      <label>Tipo de projeto <select className="in" aria-label="Filtrar por tipo de projeto"
        value={typeFilter} onChange={event => setTypeFilter(event.currentTarget.value)}>
        <option value="">Todos os tipos</option><option value="!sem-tipo">Sem tipo</option>
        {[...visibleTypes].map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      </select></label>
    </div>}
    {operational && allOperations.length > 0 && <div className="bar">
      <label>Polo <select className="in" aria-label="Filtrar polo" value={poleFilter} onChange={event => setPoleFilter(event.currentTarget.value)}>
        <option value="">Todos os polos visíveis</option>
        {[...poles].map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      </select></label>
      <label>Setor <select className="in" aria-label="Filtrar setor" value={sectorFilter} onChange={event => setSectorFilter(event.currentTarget.value)}>
        <option value="">Todos os setores visíveis</option>
        {[...sectors].map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      </select></label>
    </div>}
    {error && <div className="card" role="alert">{error}</div>}
    {!work && !error && <p role="status">A carregar os acessos atribuídos…</p>}
    {work?.awaiting_scope && <div className="card empty" role="status">
      <h3>Acesso operacional a aguardar atribuição</h3>
      <p>Já pode iniciar sessão. Um superadmin tem de atribuir o âmbito da sua conta para aceder ao trabalho.</p>
    </div>}
    {work && !work.awaiting_scope && !projects.length && <div className="card empty">
      <h3>Sem trabalho disponível no âmbito atribuído</h3>
    </div>}
    {projects.map(project => <section className="card" key={project.id}>
      <div className="bar"><h3>{project.name}</h3>
        {module === 'lojas' && <span className="tag">{project.project_type
          ? project.project_type.name + (project.project_type.active ? '' : ' (arquivado)') : 'Sem tipo'}</span>}
        {module === 'producao' && project.can_export && project.items.some(item => item.operations.some(
          operation => operation.can_export,
        )) && <a className="btn" href={cutListUrl(project.id, poleFilter)}>Exportar lista de corte (CSV)</a>}
      </div>
      {project.items.filter(item => module !== 'fabrico' || item.operations.length > 0).map(item =>
        <article className="pilot-item" key={item.id}>
          <div className="bar"><strong>{item.reference}</strong><span>{item.name}</span></div>
          {module === 'biblioteca' && item.description && <p>{item.description}</p>}
          {(module === 'biblioteca' || module === 'fabrico') && item.drawings.length > 0 &&
            <ul className="access-scopes">{item.drawings.map(drawing => <li key={drawing.id}>
              <a href={item.revision_id
                ? `/api/v1/articles/${item.article_id}/revisions/${item.revision_id}/documents/${drawing.id}`
                : fileUrl(drawing.id)}
                target="_blank" rel="noreferrer">{drawing.name || 'Desenho'}</a>
            </li>)}</ul>}
          {module === 'biblioteca' && item.editable && <EditTechnical item={item} refresh={refresh} />}
          {module === 'producao' && <ul className="access-scopes">{item.operations.map(operation => <li key={operation.sector}>
            {operation.sector_label} · {operation.pole_label || 'Atribuição de polo pendente'}
          </li>)}</ul>}
          {module === 'fabrico' && item.operations.map(operation => {
            const badge = operationPoleBadge(operation.pole, operation.pole_label, operation.eligible_poles.map(pole => pole.id));
            const label = `${operation.sector_label} · ${operation.completed.length}/${operation.components.length}`;
            return <div className="bar" key={operation.sector}>
              <span className="operation-pick">
                <span className="operation-pole" title={badge.description}>{badge.label}</span>
                <button type="button" className="btn pilot-pick" aria-label={`${label} · ${badge.description}`}
                  onClick={event => {
                    const selection = { project: project.id, item: item.id, sector: operation.sector,
                      title: item.reference, shop: project.name };
                    gestures.current.click(JSON.stringify([project.id, item.id, operation.sector]), event.nativeEvent,
                      operation.can_record_all || operation.can_annul_all, gesture => showMarks(selection, gesture));
                  }}>{label}</button>
              </span>
              {operation.flagged && <span className="pill">Erro sinalizado</span>}
            </div>;
          })}
        </article>)}
    </section>)}
  </div>;
}
