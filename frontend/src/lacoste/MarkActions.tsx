import { useEffect, useRef, useState, type FormEvent } from 'react';

import { assignOperationPole, getPilotMarks, savePilotMark, type PilotOperation } from '../catalogue/api';

const errorMessage = (error: unknown) => error instanceof Error ? error.message : 'Não foi possível concluir o pedido.';

export function Operation({ project, item, operation, refresh, manage = false }: {
  project: string; item: string; operation: PilotOperation; refresh: () => void; manage?: boolean;
}) {
  const [mode, setMode] = useState<'record' | 'flag' | 'correct' | 'annul'>();
  const [selected, setSelected] = useState<string[]>([]);
  const [reason, setReason] = useState('');
  const [choice, setChoice] = useState('');
  const [version, setVersion] = useState('');
  const [lastSavedVersion, setLastSavedVersion] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState(false);
  const refreshing = lastSavedVersion === operation.version;
  const allowed = mode === 'record' ? operation.can_record : mode === 'flag' ? operation.can_flag : operation.can_correct;

  function begin(action: NonNullable<typeof mode>) {
    setMode(action); setSelected(action === 'correct' ? operation.completed : []);
    setVersion(operation.version); setReason(''); setFeedback('');
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!mode || !allowed || busy || refreshing || version !== operation.version) return;
    setBusy(true); setFeedback('');
    try {
      await savePilotMark(project, item, operation.sector, { action: mode, components: selected, reason, version });
      setFeedback({ record: 'Picagem gravada.', flag: 'Erro sinalizado.', correct: 'Correção guardada.', annul: 'Picagem anulada.' }[mode]);
      setLastSavedVersion(version); setError(false); setMode(undefined); refresh();
    } catch (error) {
      setFeedback(errorMessage(error)); setError(true); refresh();
    } finally { setBusy(false); }
  }

  async function assign(event: FormEvent) {
    event.preventDefault();
    if (!choice) return;
    setBusy(true); setFeedback('');
    try {
      await assignOperationPole(project, item, operation.sector, choice);
      setChoice(''); setError(false); setFeedback('Polo atribuído.'); refresh();
    } catch (error) {
      setError(true); setFeedback(errorMessage(error));
    } finally { setBusy(false); }
  }

  return <section className="pilot-operation" aria-label={operation.sector_label}>
    <div className="bar"><strong>{operation.sector_label}</strong>
      <span className="muted">{operation.completed.length} de {operation.components.length} componentes picados</span>
      <span className="pill">{operation.pole_label || 'Atribuição de polo pendente'}</span>
      {operation.flagged && <span className="pill">Erro sinalizado</span>}
    </div>
    {operation.flag_reason && <p>{operation.flag_reason}</p>}
    {feedback && <p role={error ? 'alert' : 'status'}>{feedback}</p>}
    {manage && operation.eligible_poles.some(pole => pole.id !== operation.pole) && <form className="bar access-controls" onSubmit={assign}>
      <label>Polo da operação <select className="in" aria-label="Polo da operação" value={choice} required
        onChange={event => setChoice(event.currentTarget.value)}>
        <option value="">Escolher polo</option>
        {operation.eligible_poles.map(pole => <option key={pole.id} value={pole.id}>{pole.name}</option>)}
      </select></label>
      <button className="btn" type="submit" disabled={busy || !choice || choice === operation.pole}>Atribuir polo</button>
    </form>}
    <ul className="access-scopes">{operation.components.map(component => <li key={component.id}>
      {component.name} · {operation.completed.includes(component.id) ? 'Gravado' : 'Por picar'}
    </li>)}</ul>
    <div className="bar access-controls">
      {operation.can_record && operation.completed.length < operation.components.length &&
        <button className="btn pri" type="button" disabled={busy || refreshing} onClick={() => begin('record')}>Registar picagem</button>}
      {operation.can_flag && <button className="btn" type="button" disabled={busy || refreshing} onClick={() => begin('flag')}>Sinalizar erro</button>}
      {operation.can_correct && Boolean(operation.completed.length) &&
        <>
          <button className="btn" type="button" disabled={busy || refreshing} onClick={() => begin('correct')}>Corrigir picagem</button>
          <button className="btn danger" type="button" disabled={busy || refreshing} onClick={() => begin('annul')}>Anular picagem</button>
        </>}
    </div>
    {mode && allowed && <form className="access-editor" aria-label={`Editar picagem de ${operation.sector_label}`} onSubmit={submit}>
      {(mode === 'record' || mode === 'correct') && <fieldset disabled={busy}>
        <legend>{mode === 'correct' ? 'Componentes a manter na picagem' : 'Componentes por picar'}</legend>
        {operation.components.filter(component => mode === 'correct' || !operation.completed.includes(component.id)).map(component =>
          <label key={component.id}><input type="checkbox" checked={selected.includes(component.id)} onChange={event => {
            const checked = event.currentTarget.checked;
            setSelected(current => checked ? [...current, component.id] : current.filter(id => id !== component.id));
          }} />{component.name}</label>)}
      </fieldset>}
      {mode !== 'record' && <label>Motivo<textarea className="in" value={reason} required maxLength={500}
        onChange={event => setReason(event.currentTarget.value)} /></label>}
      <div className="bar access-controls">
        <button className="btn pri" disabled={busy || ((mode === 'record' || mode === 'correct') && !selected.length) || version !== operation.version}>
          {{ record: 'Gravar picagem', flag: 'Enviar sinalização', correct: 'Guardar correção', annul: 'Confirmar anulação' }[mode]}
        </button>
        <button type="button" className="btn" disabled={busy} onClick={() => setMode(undefined)}>Cancelar</button>
      </div>
      {version !== operation.version && <p role="status">A picagem mudou. Abra novamente a ação para rever a seleção.</p>}
    </form>}
  </section>;
}

export interface MarkSelection {
  project: string;
  item: string;
  sector?: string;
  title: string;
  shop: string;
}

export function MarksDialog({ selection, onSaved, close }: {
  selection: MarkSelection; onSaved: () => void; close: () => void;
}) {
  const panel = useRef<HTMLDialogElement>(null);
  const [operations, setOperations] = useState<PilotOperation[]>();
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const { project, item, sector } = selection;

  useEffect(() => {
    const dialog = panel.current;
    const opener = document.activeElement;
    dialog?.showModal();
    return () => {
      dialog?.close();
      if (opener instanceof HTMLElement) opener.focus();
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
    {error && <p role="alert">{error}</p>}
    {!operations && !error && <p role="status">A carregar picagens…</p>}
    {operations?.length === 0 && <p>Sem componentes elegíveis para picagem.</p>}
    <div className="pilot-workspace">
      {operations?.map(operation => <Operation key={operation.sector}
        project={project} item={item} operation={operation} refresh={refresh} manage />)}
    </div>
  </dialog>;
}
