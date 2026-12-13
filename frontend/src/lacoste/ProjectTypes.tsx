import { useEffect, useState, type FormEvent } from 'react';
import { jsonRequest, type Platform, type ProjectType, type ProjectTypeSettings } from './platform';

export function ProjectTypesPanel({ platform, refresh }: { platform: Platform; refresh: () => void }) {
  const [saved, setSaved] = useState<ProjectTypeSettings>();
  const [types, setTypes] = useState<ProjectType[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    void platform.api<ProjectTypeSettings>('/project-types', { signal: controller.signal }).then(value => {
      if (!controller.signal.aborted) { setSaved(value); setTypes(value.types); }
    }).catch((failure: Error) => {
      if (!controller.signal.aborted) setError(failure.message);
    });
    return () => controller.abort();
  }, [platform]);

  function updateType(id: string, change: Partial<ProjectType>) {
    setTypes(rows => rows.map(row => row.id === id ? { ...row, ...change } : row));
    setNotice('');
  }

  function move(index: number, direction: number) {
    setTypes(rows => {
      const next = [...rows];
      [next[index], next[index + direction]] = [next[index + direction], next[index]];
      return next;
    });
    setNotice('');
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!saved) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const result = await platform.api<ProjectTypeSettings>('/project-types', {
        method: 'PUT', ...jsonRequest({ revision: saved.revision, types }),
      });
      setSaved(result); setTypes(result.types); setNotice('Tipos de projeto guardados.'); refresh();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Não foi possível guardar.');
    } finally { setBusy(false); }
  }

  return <section>
    <h3>Tipos de projeto</h3>
    {error && <p role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    {!saved && !error && <p role="status">A carregar tipos de projeto…</p>}
    {saved && <form onSubmit={submit}>
      <fieldset className="routing-editor" disabled={busy}>
        <ol className="routing-list">{types.map((type, index) => <li key={type.id}>
          <div className="bar">
            <label>Nome do tipo<input className="in" value={type.name} maxLength={80} required
              onChange={event => updateType(type.id, { name: event.currentTarget.value })} /></label>
            <span className="tag">{type.active ? 'Ativo' : 'Arquivado'}</span>
            <button type="button" className="btn sm" aria-label={`Subir ${type.name}`} disabled={index === 0}
              onClick={() => move(index, -1)}>↑</button>
            <button type="button" className="btn sm" aria-label={`Descer ${type.name}`} disabled={index === types.length - 1}
              onClick={() => move(index, 1)}>↓</button>
            <button type="button" className="btn sm" onClick={() => updateType(type.id, { active: !type.active })}>
              {type.active ? 'Arquivar' : 'Reativar'}
            </button>
            <button type="button" className="btn sm danger" onClick={() => {
              setTypes(rows => rows.filter(row => row.id !== type.id)); setNotice('');
            }}>Eliminar</button>
          </div>
        </li>)}</ol>
        <div className="bar">
          <button type="button" className="btn" onClick={() => {
            setTypes(rows => [...rows, { id: crypto.randomUUID(), name: '', active: true }]); setNotice('');
          }}>Novo tipo</button>
          <span className="grow" />
          <button type="button" className="btn" onClick={() => { setTypes(saved.types); setError(''); setNotice(''); }}>Cancelar alterações</button>
          <button type="submit" className="btn pri" disabled={JSON.stringify(types) === JSON.stringify(saved.types)}>Guardar tipos</button>
        </div>
      </fieldset>
    </form>}
  </section>;
}
