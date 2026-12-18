import { useEffect, useState, type FormEvent } from 'react';

import { loadWorkspaceSnapshot, saveWorkspaceProject } from '../catalogue/api';
import { WorkspacePageFrame } from './WorkspacePages';

interface ZoneRow {
  id: string;
  nome: string;
  parentId?: string;
}

interface ProjectRecord {
  id: string;
  data: Record<string, unknown>;
}

function asZones(raw: unknown): ZoneRow[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((row): row is Record<string, unknown> => Boolean(row && typeof row === 'object'))
    .map(row => ({
      id: String(row.id ?? ''),
      nome: String(row.nome ?? ''),
      parentId: typeof row.parentId === 'string' ? row.parentId : '',
    }))
    .filter(row => row.id && row.nome);
}

function asItems(raw: unknown): Record<string, unknown>[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((row): row is Record<string, unknown> => Boolean(row && typeof row === 'object'));
}

function orderedZones(zones: ZoneRow[]) {
  const byId = new Map(zones.map(z => [z.id, z]));
  const children = new Map<string, ZoneRow[]>();
  for (const z of zones) {
    const parent = z.parentId && byId.has(z.parentId) && z.parentId !== z.id ? z.parentId : '';
    const list = children.get(parent) ?? [];
    list.push(z);
    children.set(parent, list);
  }
  const result: (ZoneRow & { depth: number; pathLabel: string })[] = [];
  const visited = new Set<string>();
  function walk(parentId: string, depth: number, trail: string[]) {
    for (const z of children.get(parentId) ?? []) {
      if (visited.has(z.id)) continue;
      visited.add(z.id);
      const nextTrail = [...trail, z.nome];
      result.push({ ...z, parentId, depth, pathLabel: nextTrail.join(' › ') });
      walk(z.id, depth + 1, nextTrail);
    }
  }
  walk('', 0, []);
  return result;
}

function descendantsOf(zones: ZoneRow[], rootId: string) {
  const result = new Set<string>([rootId]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const z of zones) {
      if (z.parentId && result.has(z.parentId) && !result.has(z.id)) {
        result.add(z.id);
        grew = true;
      }
    }
  }
  return result;
}

function ProjectZonesEditor({ project, canWrite, onSaved }: {
  project: ProjectRecord; canWrite: boolean; onSaved: (nextData: Record<string, unknown>) => void;
}) {
  const savedZones = asZones(project.data.zonas);
  const [draft, setDraft] = useState<ZoneRow[]>(savedZones);
  const [newName, setNewName] = useState('');
  const [newParent, setNewParent] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const ordered = orderedZones(draft);
  const items = asItems(project.data.itens);
  const dirty = JSON.stringify(draft) !== JSON.stringify(savedZones);

  function addZone(event: FormEvent) {
    event.preventDefault();
    const nome = newName.trim();
    if (!nome) return;
    setDraft(current => [...current, { id: 'z-' + crypto.randomUUID().slice(0, 12), nome, parentId: newParent }]);
    setNewName('');
    setNotice('');
    setError('');
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const cleaned = draft.map(z => ({ id: z.id, nome: z.nome.trim(), parentId: z.parentId || '' }));
    if (cleaned.some(z => !z.nome)) {
      setError('Indique o nome de todas as zonas.');
      return;
    }
    setBusy(true);
    setError('');
    setNotice('');
    const validIds = new Set(cleaned.map(z => z.id));
    const nextItems = items.map(item =>
      typeof item.zonaId === 'string' && item.zonaId && !validIds.has(item.zonaId)
        ? { ...item, zonaId: '' }
        : item,
    );
    const nextData = {
      ...project.data,
      zonas: cleaned,
      itens: nextItems,
      atualizadoEm: new Date().toISOString(),
    };
    try {
      await saveWorkspaceProject(project.id, nextData);
      setDraft(cleaned);
      setNotice('Zonas guardadas.');
      onSaved(nextData);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Não foi possível guardar as zonas.');
    } finally {
      setBusy(false);
    }
  }

  return <>
    {error && <p role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    <section className="card pad">
      <p className="muted" style={{ marginTop: 0 }}>
        Separe o projeto por pisos, áreas ou divisões (ex.: Piso 1, Receção, Quarto 101). Depois pode atribuir cada artigo à respetiva zona na ficha do projeto.
      </p>
      {ordered.length > 0 ? <div className="card tw" style={{ marginBottom: 12 }}>
        <table className="rt">
          <thead>
            <tr><th>Zona</th><th>Zona pai</th><th className="num" style={{ width: 90 }}>Artigos</th>{canWrite && <th style={{ width: 90 }} />}</tr>
          </thead>
          <tbody>
            {ordered.map(zone => {
              const forbidden = descendantsOf(draft, zone.id);
              const parents = ordered.filter(candidate => !forbidden.has(candidate.id));
              const count = items.filter(item => item.zonaId === zone.id).length;
              return <tr key={zone.id}>
                <td>
                  {canWrite
                    ? <input className="in" value={zone.nome} maxLength={80} aria-label="Nome da zona"
                      style={{ width: '100%' }} disabled={busy}
                      onChange={event => {
                        const value = event.currentTarget.value;
                        setDraft(rows => rows.map(row => row.id === zone.id ? { ...row, nome: value } : row));
                        setNotice('');
                      }} />
                    : zone.pathLabel}
                </td>
                <td>
                  {canWrite
                    ? <select className="in" value={zone.parentId || ''} aria-label={`Zona pai de ${zone.nome}`}
                      disabled={busy}
                      onChange={event => {
                        const value = event.currentTarget.value;
                        setDraft(rows => rows.map(row => row.id === zone.id ? { ...row, parentId: value } : row));
                        setNotice('');
                      }}>
                      <option value="">Raiz do projeto</option>
                      {parents.map(parent => <option key={parent.id} value={parent.id}>{parent.pathLabel}</option>)}
                    </select>
                    : (parents.find(parent => parent.id === zone.parentId)?.pathLabel || 'Raiz do projeto')}
                </td>
                <td className="num muted">{count}</td>
                {canWrite && <td>
                  <button type="button" className="btn sm danger" disabled={busy} onClick={() => {
                    const parent = zone.parentId || '';
                    setDraft(rows => rows
                      .filter(row => row.id !== zone.id)
                      .map(row => row.parentId === zone.id ? { ...row, parentId: parent } : row));
                    setNotice('');
                  }}>Apagar</button>
                </td>}
              </tr>;
            })}
          </tbody>
        </table>
      </div> : <div className="card empty" style={{ marginBottom: 12 }}>
        <h3>Sem zonas definidas neste projeto</h3>
        <p>Adicione a primeira zona abaixo para estruturar os artigos por piso ou área.</p>
      </div>}
      {canWrite && <>
        <form className="bar" onSubmit={addZone} style={{ marginBottom: 12 }}>
          <input className="in" value={newName} maxLength={80} placeholder="Nome da nova zona (ex.: Piso 1)"
            aria-label="Nome da nova zona" style={{ flex: 1, minWidth: 180 }} disabled={busy}
            onChange={event => setNewName(event.currentTarget.value)} />
          <select className="in" value={newParent} aria-label="Zona pai da nova zona" disabled={busy}
            onChange={event => setNewParent(event.currentTarget.value)}>
            <option value="">Raiz do projeto</option>
            {ordered.map(zone => <option key={zone.id} value={zone.id}>{zone.pathLabel}</option>)}
          </select>
          <button type="submit" className="btn" disabled={busy || !newName.trim()}>+ Adicionar zona</button>
        </form>
        <form className="bar" onSubmit={save}>
          <span className="grow" />
          <button type="button" className="btn" disabled={busy || !dirty} onClick={() => {
            setDraft(savedZones);
            setError('');
            setNotice('');
          }}>Cancelar alterações</button>
          <button type="submit" className="btn pri" disabled={busy || !dirty}>Guardar zonas</button>
        </form>
      </>}
    </section>
  </>;
}

export function ProjectZonesPage({ canWrite, refresh }: { canWrite: boolean; refresh: () => void }) {
  const [projects, setProjects] = useState<ProjectRecord[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [selectedId, setSelectedId] = useState('');
  const [loadError, setLoadError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    void loadWorkspaceSnapshot(controller.signal).then(snapshot => {
      if (controller.signal.aborted) return;
      const list = (snapshot.collections?.lojas ?? [])
        .slice()
        .sort((a, b) => String(a.data.nome ?? a.id).localeCompare(String(b.data.nome ?? b.id), 'pt'));
      setProjects(list);
      setLoaded(true);
    }).catch((failure: Error) => {
      if (controller.signal.aborted) return;
      setLoadError(failure.message);
      setLoaded(true);
    });
    return () => controller.abort();
  }, []);

  const activeProject = projects.find(p => p.id === selectedId) ?? projects[0];

  return <WorkspacePageFrame title="Zonas">
    <a className="workspace-back" href="#lojas">Voltar a Projetos</a>
    {!loaded && <p role="status">A carregar projetos…</p>}
    {loadError && <p role="alert">{loadError}</p>}
    {loaded && !loadError && !projects.length && <div className="card empty">
      <h3>Ainda não há projetos</h3>
      <p>Crie um projeto para organizar as suas zonas (ex.: pisos, áreas ou divisões).</p>
      <a className="btn pri" href="#lojas">Ir para Projetos</a>
    </div>}
    {loaded && activeProject && <>
      <div className="bar">
        <label className="bar">
          <span>Projeto</span>
          <select className="in" aria-label="Projeto" value={activeProject.id}
            onChange={event => setSelectedId(event.currentTarget.value)}>
            {projects.map(project => <option key={project.id} value={project.id}>
              {String(project.data.nome ?? project.id)}
            </option>)}
          </select>
        </label>
        <span className="grow" />
        <a className="btn" href={'#loja-' + activeProject.id}>Abrir projeto</a>
      </div>
      <ProjectZonesEditor
        key={activeProject.id}
        project={activeProject}
        canWrite={canWrite}
        onSaved={nextData => {
          setProjects(rows => rows.map(row => row.id === activeProject.id ? { ...row, data: nextData } : row));
          refresh();
        }}
      />
    </>}
  </WorkspacePageFrame>;
}
