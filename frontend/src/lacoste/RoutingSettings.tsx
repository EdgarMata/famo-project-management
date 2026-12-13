import { ProjectTypesPanel } from './ProjectTypes';
import type { Platform } from './platform';
import { useEffect, useRef, useState, type FormEvent } from 'react';

import { loadRoutingSettings, saveRoutingSettings } from '../catalogue/api';
import { assemblySteps, materialLabels, pieceSteps, type MaterialType, type Operation, type RoutingSettings, type RuleKey } from './routingRules';

const ruleLabels: Record<RuleKey, string> = {
  edges: 'Com X em C1, C2, L1 ou L2', cnc: 'Com X em CNC',
  assembly_single: 'Conjunto até uma peça', assembly_multiple: 'Conjunto com mais de uma peça',
};
const sections = ['routing', 'types'] as const;
const sectionLabels = { routing: 'Gamas operatórias', types: 'Tipos de projeto' };
const panels = ['Operações', 'Polos', 'Gamas reutilizáveis', 'Regras automáticas'] as const;
const slug = () => crypto.randomUUID();

function StepOptions({ operations, selected, change }: {
  operations: Operation[]; selected: string[]; change: (steps: string[]) => void;
}) {
  return <div className="routing-checks">{operations.map(operation => <label key={operation.id}>
    <input type="checkbox" checked={selected.includes(operation.id)}
      onChange={event => change(event.currentTarget.checked ? [...selected, operation.id] : selected.filter(id => id !== operation.id))} />
    {operation.name}{!operation.active && ' (arquivada)'}
  </label>)}</div>;
}

export function RoutingSettingsDialog({ close, refresh, platform }: { close: () => void; refresh: () => void; platform: Platform }) {
  const panel = useRef<HTMLDialogElement>(null);
  const [section, setSection] = useState<typeof sections[number]>("routing");
  const [typesVisited, setTypesVisited] = useState(false);
  const [tab, setTab] = useState<typeof panels[number]>('Operações');
  const [saved, setSaved] = useState<RoutingSettings>();
  const [draft, setDraft] = useState<RoutingSettings>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [reload, setReload] = useState(0);
  const [sample, setSample] = useState({ material: 'MDF', edges: false, cnc: false, quantity: 1 });
  useEffect(() => {
    const current = panel.current;
    const opener = document.activeElement;
    current?.showModal();
    return () => { current?.close(); if (opener instanceof HTMLElement) opener.focus(); };
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    loadRoutingSettings(controller.signal).then(result => {
      if (!controller.signal.aborted) { setSaved(result); setDraft(result); setError(''); }
    }).catch(error => {
      if (!controller.signal.aborted) setError(error instanceof Error ? error.message : 'Definições indisponíveis.');
    });
    return () => controller.abort();
  }, [reload]);

  function edit(update: (value: RoutingSettings) => void) {
    setDraft(current => {
      if (!current) return current;
      const next = structuredClone(current);
      update(next);
      return next;
    });
    setNotice('');
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!draft) return;
    setBusy(true); setNotice(''); setError('');
    try {
      const result = await saveRoutingSettings(draft);
      setSaved(result); setDraft(result); setNotice('Definições guardadas.'); refresh();
    } catch (error) { setError(error instanceof Error ? error.message : 'Não foi possível guardar.'); }
    finally { setBusy(false); }
  }

  const dirty = JSON.stringify(draft) !== JSON.stringify(saved);
  const demo = { placa: sample.material, cc: 1, c1: sample.edges ? 'X' : '', cnc: sample.cnc ? 'X' : '', qtd: sample.quantity };
  const names = (steps: string[]) => steps.map(id => draft?.operations.find(operation => operation.id === id)?.name ?? id).join(' → ') || 'Sem operações';

  return <dialog ref={panel} className="card lacoste-backup admin-dialog" aria-labelledby="routing-title"
    onCancel={event => { event.preventDefault(); close(); }}>
    <header><h2 id="routing-title">Definições</h2>
      <button type="button" className="btn ghost" onClick={close}>Fechar</button>
    </header>
    <div className="admin-dialog-body">
    <div className="bar access-tabs settings-tabs" role="tablist" aria-label="Secções de definições"
      onKeyDown={event => {
        if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
        event.preventDefault();
        const next = event.key === 'Home' ? 'routing' : event.key === 'End' ? 'types'
          : section === 'routing' ? 'types' : 'routing';
        setSection(next);
        if (next === 'types') setTypesVisited(true);
        event.currentTarget.querySelector<HTMLButtonElement>('#settings-tab-' + next)?.focus();
      }}>
      {sections.map(value => <button type="button" role="tab" className="btn" key={value}
        id={`settings-tab-${value}`} aria-controls={`settings-panel-${value}`}
        aria-selected={section === value} tabIndex={section === value ? 0 : -1}
        onClick={() => { setSection(value); if (value === 'types') setTypesVisited(true); }}>
        {sectionLabels[value]}
      </button>)}
    </div>
    <div role="tabpanel" id="settings-panel-types" aria-labelledby="settings-tab-types" hidden={section !== 'types'}>
      {typesVisited && <ProjectTypesPanel platform={platform} refresh={refresh} />}
    </div>
    <div role="tabpanel" id="settings-panel-routing" aria-labelledby="settings-tab-routing" hidden={section !== 'routing'}>
      <h3>Gamas operatórias</h3>
      <nav className="bar access-tabs" aria-label="Configuração de gamas">
        {panels.map(label => <button key={label} type="button" className="btn" aria-pressed={tab === label}
          onClick={() => setTab(label)}>{label}</button>)}
      </nav>
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      {!draft && !error && <p role="status">A carregar definições…</p>}
      {draft && <form onSubmit={submit}>
        <fieldset className="routing-editor" disabled={busy}>
          {tab === 'Operações' && <>
            <ol className="routing-list">{draft.operations.map((operation, index) => <li key={operation.id}>
              <fieldset><legend>{operation.name || 'Nova operação'}</legend>
                <div className="bar">
                  <label>Nome da operação<input className="in" required maxLength={80} value={operation.name}
                    onChange={event => edit(value => { value.operations[index].name = event.target.value; })} /></label>
                  <label>Abreviatura<input className="in" required maxLength={8} value={operation.short}
                    onChange={event => edit(value => { value.operations[index].short = event.target.value; })} /></label>
                  <label><input type="checkbox" checked={operation.active}
                    onChange={event => edit(value => { value.operations[index].active = event.target.checked; })} /> Ativa</label>
                  {[-1, 1].map(offset => <button key={offset} type="button" className="btn sm"
                    disabled={!draft.operations[index + offset]} aria-label={`${offset < 0 ? 'Subir' : 'Descer'} ${operation.name}`}
                    onClick={() => edit(value => {
                      const moved = value.operations.splice(index, 1)[0];
                      value.operations.splice(index + offset, 0, moved);
                    })}>{offset < 0 ? 'Subir' : 'Descer'}</button>)}
                </div>
                <div className="routing-checks">{draft.poles.map(pole => <label key={pole.id}>
                  <input type="checkbox" checked={operation.poles.includes(pole.id)}
                    onChange={event => edit(value => {
                      value.operations[index].poles = event.target.checked ? [...operation.poles, pole.id]
                        : operation.poles.filter(id => id !== pole.id);
                    })} />{pole.name}{!pole.active && ' (arquivado)'}
                </label>)}</div>
              </fieldset>
            </li>)}</ol>
            <button type="button" className="btn" onClick={() => edit(value => {
              value.operations.push({ id: 'op-' + slug().slice(0, 12), name: '', short: '', active: true,
                poles: value.poles.filter(pole => pole.active).slice(0, 1).map(pole => pole.id) });
            })}>Adicionar operação</button>
          </>}
          {tab === 'Polos' && <>
            <ul className="routing-list">{draft.poles.map((pole, index) => <li key={pole.id}>
              <fieldset><legend>{pole.name || 'Novo polo'}</legend><div className="bar">
                <label>Nome do polo<input className="in" required maxLength={80} value={pole.name}
                  onChange={event => edit(value => { value.poles[index].name = event.target.value; })} /></label>
                <label><input type="checkbox" checked={pole.active}
                  onChange={event => edit(value => { value.poles[index].active = event.target.checked; })} /> Ativo</label>
              </div></fieldset>
            </li>)}</ul>
            <button type="button" className="btn" onClick={() => edit(value => {
              value.poles.push({ id: 'polo-' + slug().slice(0, 8), name: '', active: true });
            })}>Adicionar polo</button>
          </>}
          {tab === 'Gamas reutilizáveis' && <>
            {!draft.templates.length && <p>Sem gamas reutilizáveis.</p>}
            <ul className="routing-list">{draft.templates.map((template, index) => <li key={template.id}>
              <fieldset><legend>{template.name || 'Nova gama'}{!template.active && ' · Arquivada'}</legend>
                <div className="bar">
                  <label>Nome da gama<input className="in" required maxLength={80} value={template.name}
                    onChange={event => edit(value => { value.templates[index].name = event.target.value; })} /></label>
                  <button type="button" className="btn sm" onClick={() => edit(value => {
                    value.templates[index].active = !template.active;
                  })}>{template.active ? 'Arquivar' : 'Reativar'}</button>
                  <button type="button" className="btn sm danger" onClick={() => edit(value => {
                    value.templates.splice(index, 1);
                  })}>Eliminar gama</button>
                </div>
                <StepOptions operations={draft.operations} selected={template.steps} change={steps => edit(value => {
                  value.templates[index].steps = steps;
                })} />
              </fieldset>
            </li>)}</ul>
            <button type="button" className="btn" onClick={() => edit(value => {
              value.templates.push({ id: slug(), name: '', active: true, steps: [] });
            })}>Adicionar gama</button>
          </>}
          {tab === 'Regras automáticas' && <>
            <div className="routing-rules">
              {(Object.keys(materialLabels) as MaterialType[]).map(type => <fieldset key={type}>
                <legend>{materialLabels[type]}</legend>
                <StepOptions operations={draft.operations} selected={draft.rules.piece[type]} change={steps => edit(value => {
                  value.rules.piece[type] = steps;
                })} />
              </fieldset>)}
              {(Object.keys(ruleLabels) as RuleKey[]).map(key => <fieldset key={key}>
                <legend>{ruleLabels[key]}</legend>
                <StepOptions operations={draft.operations} selected={draft.rules[key]} change={steps => edit(value => {
                  value.rules[key] = steps;
                })} />
              </fieldset>)}
            </div>
            <fieldset><legend>Pré-visualização</legend><div className="bar">
              <label>Material de exemplo<input className="in" value={sample.material}
                onChange={event => setSample({ ...sample, material: event.currentTarget.value })} /></label>
              <label>Quantidade de peças<input className="in" type="number" min={1} value={sample.quantity}
                onChange={event => setSample({ ...sample, quantity: Number(event.currentTarget.value) })} /></label>
              <label><input type="checkbox" checked={sample.edges}
                onChange={event => setSample({ ...sample, edges: event.currentTarget.checked })} /> X nas orlas</label>
              <label><input type="checkbox" checked={sample.cnc}
                onChange={event => setSample({ ...sample, cnc: event.currentTarget.checked })} /> X em CNC</label>
            </div><div aria-live="polite">
              <p>Peça · {names(pieceSteps(draft, demo))}</p>
              <p>Conjunto · {names(assemblySteps(draft, { codigos: [demo] }))}</p>
            </div></fieldset>
          </>}
        </fieldset>
        <div className="bar access-controls">
          <button type="submit" className="btn pri" disabled={busy || !dirty}>Guardar definições</button>
          <button type="button" className="btn" disabled={busy || !dirty}
            onClick={() => { setDraft(saved); setError(''); }}>Cancelar alterações</button>
          {error && <button type="button" className="btn" onClick={() => setReload(value => value + 1)}>Recarregar</button>}
        </div>
      </form>}
    </div>
    </div>
  </dialog>;
}
