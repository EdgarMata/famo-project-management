import { useEffect, useRef, useState, type FormEvent } from 'react';

import { assignOperationPole, getPilotMarks, savePilotMark, type PilotMarkAction, type PilotOperation } from '../catalogue/api';

const errorMessage = (error: unknown) => error instanceof Error ? error.message : 'Não foi possível concluir o pedido.';

const tabs = { components: 'Componentes', management: 'Gestão de picagens' };
type Tab = keyof typeof tabs;
type ManagementAction = 'flag' | 'correct' | 'annul' | 'annul_all';

function Operation({ project, item, operation, refresh, manage, tab, confirmAnnul }: {
  project: string; item: string; operation: PilotOperation; refresh: () => void;
  manage: boolean; tab: Tab; confirmAnnul: boolean;
}) {
  const [mode, setMode] = useState<ManagementAction | undefined>(
    confirmAnnul && operation.can_annul_all && operation.completed.length ? 'annul_all' : undefined,
  );
  const [selected, setSelected] = useState<string[]>([]);
  const [correction, setCorrection] = useState<string[]>([]);
  const [reason, setReason] = useState('');
  const [choice, setChoice] = useState('');
  const [editVersion, setEditVersion] = useState(operation.version);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState(false);
  const pending = operation.components.filter(component => !operation.completed.includes(component.id));
  const pendingSelection = pending.filter(component => selected.includes(component.id)).map(component => component.id);
  const recordable = operation.can_record || operation.can_record_all;
  const allowed = mode === 'flag' ? operation.can_flag :
    mode === 'annul_all' ? operation.can_annul_all : operation.can_correct;

  function begin(action: ManagementAction) {
    setMode(action);
    setEditVersion(operation.version);
    setCorrection(operation.completed);
    setReason('');
    setFeedback('');
  }

  async function submit(action: PilotMarkAction, components: string[], reason = '') {
    setBusy(true);
    setFeedback('');
    try {
      await savePilotMark(project, item, operation.sector, { action, components, reason, version: operation.version });
      setFeedback({
        record: 'Picagem gravada.', record_all: 'Picagem gravada.', flag: 'Erro sinalizado.',
        correct: 'Correção guardada.', annul: 'Picagem anulada.', annul_all: 'Picagens da operação anuladas.',
      }[action]);
      setError(false);
      setSelected([]);
      setMode(undefined);
    } catch (error) {
      setFeedback(errorMessage(error));
      setError(true);
    } finally { refresh(); setBusy(false); }
  }

  async function assign(event: FormEvent) {
    event.preventDefault();
    if (!choice) return;
    setBusy(true);
    setFeedback('');
    try {
      await assignOperationPole(project, item, operation.sector, choice);
      setChoice('');
      setError(false);
      setFeedback('Polo atribuído.');
      refresh();
    } catch (error) {
      setError(true);
      setFeedback(errorMessage(error));
    } finally { setBusy(false); }
  }

  return <section className="pilot-operation" aria-label={operation.sector_label}>
    <div className="bar"><strong>{operation.sector_label}</strong>
      <span className="muted">{operation.completed.length} de {operation.components.length} componentes picados</span>
      <span className="pill">{operation.pole_label || 'Atribuição de polo pendente'}</span>
      {operation.flagged && <span className="pill">Erro sinalizado</span>}
    </div>
    {feedback && <p role={error ? 'alert' : 'status'}>{feedback}</p>}
    {tab === 'components' && <>
      {manage && operation.eligible_poles.some(pole => pole.id !== operation.pole) &&
        <form className="bar access-controls" onSubmit={assign}>
          <label>Polo da operação <select className="in" value={choice} required
            onChange={event => setChoice(event.currentTarget.value)}>
            <option value="">Escolher polo</option>
            {operation.eligible_poles.map(pole => <option key={pole.id} value={pole.id}>{pole.name}</option>)}
          </select></label>
          <button className="btn" type="submit" disabled={busy || !choice || choice === operation.pole}>Atribuir polo</button>
        </form>}
      <form onSubmit={event => {
        event.preventDefault();
        if (busy || !recordable || !pendingSelection.length) return;
        if (operation.can_record) void submit('record', pendingSelection);
        else if (pendingSelection.length === pending.length) void submit('record_all', []);
      }}>
        <div className="mark-components">
          {operation.components.map(component => {
            const done = operation.completed.includes(component.id);
            return <label className="pkrow" key={component.id}>
              <input type="checkbox" checked={done || pendingSelection.includes(component.id)}
                disabled={done || busy || !operation.can_record}
                onChange={event => {
                  const checked = event.currentTarget.checked;
                  setSelected(current => checked ? [...current, component.id] : current.filter(id => id !== component.id));
                }} />
              <b>{component.name}</b>
              <span className="who">{done ? '✓ Picado' : 'Por picar'}</span>
            </label>;
          })}
        </div>
        {recordable && pending.length > 0 && <div className="bar access-controls">
          <button className="btn" type="button" disabled={busy || pendingSelection.length === pending.length}
            onClick={() => setSelected(pending.map(component => component.id))}>Selecionar tudo</button>
          <span className="grow" />
          <button className="btn pri" disabled={busy || !pendingSelection.length}>Gravar picagem</button>
        </div>}
      </form>
    </>}
    {tab === 'management' && <>
      {operation.flag_reason && <p>{operation.flag_reason}</p>}
      <div className="bar access-controls">
        {operation.can_flag && <button className="btn" type="button" disabled={busy}
          onClick={() => begin('flag')}>Sinalizar erro</button>}
        {operation.can_correct && operation.completed.length > 0 && <>
          <button className="btn" type="button" disabled={busy} onClick={() => begin('correct')}>Corrigir picagem</button>
          <button className="btn danger" type="button" disabled={busy} onClick={() => begin('annul')}>Anular picagem</button>
        </>}
      </div>
      {!mode && !operation.can_flag && !(operation.can_correct && operation.completed.length) &&
        <p className="muted">Sem ações de gestão disponíveis.</p>}
      {mode && allowed && <form className="access-editor" aria-label={`Editar picagem de ${operation.sector_label}`}
        onSubmit={event => {
          event.preventDefault();
          if (!busy && reason.trim() && editVersion === operation.version) {
            void submit(mode, mode === 'correct' ? correction : [], reason);
          }
        }}>
        {mode === 'annul_all' && <p>Anular todas as picagens desta operação?</p>}
        {mode === 'correct' && <fieldset disabled={busy}>
          <legend>Componentes a manter na picagem</legend>
          {operation.components.map(component => <label key={component.id}>
            <input type="checkbox" checked={correction.includes(component.id)} onChange={event => {
              const checked = event.currentTarget.checked;
              setCorrection(current => checked ? [...current, component.id] : current.filter(id => id !== component.id));
            }} />{component.name}
          </label>)}
        </fieldset>}
        <label>Motivo<textarea className="in" value={reason} required maxLength={500}
          onChange={event => setReason(event.currentTarget.value)} /></label>
        <div className="bar access-controls">
          <button className={`btn ${mode.startsWith('annul') ? 'danger' : 'pri'}`}
            disabled={busy || !reason.trim() || (mode === 'correct' && !correction.length) || editVersion !== operation.version}>
            {{ flag: 'Enviar sinalização', correct: 'Guardar correção', annul: 'Confirmar anulação', annul_all: 'Confirmar anulação' }[mode]}
          </button>
          <button type="button" className="btn" disabled={busy} onClick={() => setMode(undefined)}>Cancelar</button>
        </div>
        {editVersion !== operation.version && <p role="status">A picagem mudou. Abra novamente a ação para rever a seleção.</p>}
      </form>}
    </>}
  </section>;
}

export interface MarkSelection {
  project: string;
  item: string;
  sector?: string;
  title: string;
  shop: string;
  confirmAnnul?: boolean;
}

export function MarksDialog({ selection, manage, onSaved, close }: {
  selection: MarkSelection; manage: boolean; onSaved: () => void; close: () => void;
}) {
  const panel = useRef<HTMLDialogElement>(null);
  const [operations, setOperations] = useState<PilotOperation[]>();
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const [tab, setTab] = useState<Tab>(selection.confirmAnnul ? 'management' : 'components');
  const { project, item, sector } = selection;

  useEffect(() => {
    const dialog = panel.current;
    const opener = document.activeElement;
    dialog?.showModal();
    return () => {
      dialog?.close();
      if (opener instanceof HTMLElement) {
        const target = opener.isConnected ? opener : document.getElementById(opener.id);
        target?.focus();
      }
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    getPilotMarks(project, item, controller.signal).then(result => {
      if (controller.signal.aborted) return;
      setOperations(result.filter(operation => !sector || operation.sector === sector));
      setError('');
    }).catch(error => {
      if (controller.signal.aborted) return;
      setOperations(undefined);
      setError(errorMessage(error));
    });
    return () => controller.abort();
  }, [project, item, sector, revision]);

  function refresh() {
    onSaved();
    setRevision(current => current + 1);
  }

  return <dialog ref={panel} className="card lacoste-backup marks-dialog" aria-labelledby="marks-title"
    onCancel={event => { event.preventDefault(); close(); }}>
    <div className="bar"><h2 id="marks-title">Picagens · {selection.title}</h2><span className="grow" />
      <button className="btn sm" type="button" onClick={close}>Fechar</button>
    </div>
    <p>{selection.shop}</p>
    <div className="subtabs marks-tabs" role="tablist" aria-label="Picagens"
      onKeyDown={event => {
        const next = event.key === 'Home' ? 'components' : event.key === 'End' ? 'management' :
          ['ArrowLeft', 'ArrowRight'].includes(event.key) ? (tab === 'components' ? 'management' : 'components') : null;
        if (!next) return;
        event.preventDefault();
        setTab(next);
        panel.current?.querySelector<HTMLButtonElement>('#mark-tab-' + next)?.focus();
      }}>
      {(Object.keys(tabs) as Tab[]).map(id => <button key={id} type="button" role="tab" id={'mark-tab-' + id}
        aria-controls="mark-panel" aria-selected={tab === id} className={tab === id ? 'on' : undefined}
        tabIndex={tab === id ? 0 : -1} onClick={() => setTab(id)}>{tabs[id]}</button>)}
    </div>
    {error && <p role="alert">{error}</p>}
    {!operations && !error && <p role="status">A carregar picagens…</p>}
    {operations?.length === 0 && <p>Sem componentes elegíveis para picagem.</p>}
    {selection.confirmAnnul && revision === 0 && operations?.some(operation => !operation.completed.length) &&
      <p role="status">Esta operação ainda não tem picagens para anular.</p>}
    <div className="pilot-workspace" id="mark-panel" role="tabpanel" aria-labelledby={'mark-tab-' + tab}>
      {operations?.map(operation => <Operation key={operation.sector}
        project={project} item={item} operation={operation} refresh={refresh} manage={manage} tab={tab}
        confirmAnnul={Boolean(selection.confirmAnnul)} />)}
    </div>
  </dialog>;
}
