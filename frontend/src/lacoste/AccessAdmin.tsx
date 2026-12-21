import { useEffect, useRef, useState, type FormEvent } from 'react';

import {
  type AdminUser, type Assignment, type Matrix, type ProjectOptions, type Role,
  deleteUser, resetAdminUserPassword, setUserActive, loadMatrix, loadProjectOptions, saveMatrix,
  saveProjectPole, updateAdminUser,
} from '../catalogue/api';
import { AdminConfirmation } from './AdminConfirmation';

const roles: Record<Role, string> = {
  superadmin: 'Superadmin',
  admin: 'Admin',
  manager: 'Gestor de Projeto',
  technical: 'Gabinete Técnico',
  production: 'Resp. Produção',
  operator: 'Operador',
  logistics: 'Logística',
  installation: 'Instalação',
  viewer: 'Consulta',
};
const unscopedRoles = new Set<Role>(['manager', 'technical', 'installation', 'viewer']);
const emptyScope = (role: Role): Assignment => ({ role, project: '', pole: '', sector: '' });
const message = (error: unknown) => error instanceof Error ? error.message : 'Não foi possível concluir o pedido.';

export function PermissionsPanel() {
  const [saved, setSaved] = useState<Matrix>();
  const [draft, setDraft] = useState<Matrix>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [reload, setReload] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    loadMatrix(controller.signal).then(matrix => {
      setSaved(matrix); setDraft(matrix);
    }).catch(error => { if (!controller.signal.aborted) setError(message(error)); });
    return () => controller.abort();
  }, [reload]);

  if (!saved || !draft) return error ? <p role="alert">{error}</p> : <p role="status">A carregar permissões…</p>;
  const columns = Object.keys(draft.roles) as Role[];
  const changes = draft.actions.flatMap((action, index) => columns.flatMap(role => {
    const previous = saved.actions[index].allowed[role];
    return previous !== action.allowed[role] ? [{ action: action.key, role, allowed: action.allowed[role], previous }] : [];
  }));

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true); setError(''); setNotice('');
    try {
      const updated = await saveMatrix(changes);
      setSaved(updated); setDraft(updated); setNotice('Permissões guardadas.');
    } catch (error) { setError(message(error)); }
    finally { setBusy(false); }
  }

  return <form className="permissions-panel" onSubmit={submit}>
    {error && <p role="alert">{error} <button type="button" className="btn sm" onClick={() => {
      setError(''); setSaved(undefined); setDraft(undefined); setReload(value => value + 1);
    }}>Recarregar matriz</button></p>}
    {notice && <p role="status">{notice}</p>}
    <div className="tw" tabIndex={0} role="region" aria-label="Matriz de permissões">
      <table className="permissions-matrix">
        <thead><tr><th scope="col">Ação</th>{columns.map(role => <th key={role} scope="col">
          {draft.roles[role]}
          {role === 'superadmin' && <small>Acesso global protegido</small>}
          {role === 'admin' && <small>Acesso operacional global</small>}
        </th>)}</tr></thead>
        {[...new Set(draft.actions.map(action => action.area))].map(area => <tbody key={area}>
          <tr><th scope="rowgroup" colSpan={columns.length + 1}>{area}</th></tr>
          {draft.actions.filter(action => action.area === area).map(action => <tr key={action.key}>
            <th scope="row">{action.label}
              {action.state === 'pending' && <small>Fluxo por implementar</small>}
              {action.state === 'fixed' && <small>Permissão reservada</small>}
            </th>
            {columns.map(role => <td key={role}><label className="permission-check">
              <input type="checkbox" aria-label={`${action.label} · ${draft.roles[role]}`}
                checked={action.allowed[role]} disabled={busy || !action.editable_roles.includes(role)}
                onChange={event => {
                  const allowed = event.currentTarget.checked;
                  setNotice('');
                  setDraft(current => current && ({ ...current, actions: current.actions.map(row => row.key === action.key
                    ? { ...row, allowed: { ...row.allowed, [role]: allowed } } : row) }));
                }} />
            </label></td>)}
          </tr>)}
        </tbody>)}
      </table>
    </div>
    <div className="bar access-controls"><button className="btn pri" disabled={busy || !changes.length}>Guardar</button>
      <button className="btn" type="button" disabled={busy || !changes.length} onClick={() => {
        setDraft(saved); setError(''); setNotice('');
      }}>Cancelar</button></div>
    {saved.history.length > 0 && <details className="access-editor">
      <summary>Alterações recentes</summary>
      <div className="tw" tabIndex={0} role="region" aria-label="Histórico de permissões">
        <table>
          <thead><tr><th>Ação</th><th>Perfil</th><th>Alteração</th><th>Por</th><th>Data e hora</th></tr></thead>
          <tbody>{saved.history.map(entry => <tr key={entry.id}>
            <td>{saved.actions.find(action => action.key === entry.action)?.label ?? entry.action}</td>
            <td>{saved.roles[entry.role]}</td><td>{entry.allowed ? 'Concedida' : 'Retirada'}</td>
            <td>{entry.changed_by}</td>
            <td><time dateTime={entry.changed_at}>{new Date(entry.changed_at).toLocaleString('pt-PT')}</time></td>
          </tr>)}</tbody>
        </table>
      </div>
    </details>}
  </form>;
}

type AccountAction = 'Desativar' | 'Reativar' | 'Apagar';

export function UsersPanel({ users, onSave, onDelete }: {
  users: AdminUser[];
  onSave: (user: AdminUser) => void;
  onDelete: (id: string) => void;
}) {
  const [options, setOptions] = useState<ProjectOptions>();
  const [selected, setSelected] = useState<AdminUser>();
  const [pending, setPending] = useState<{ user: AdminUser; action: AccountAction }>();
  const [project, setProject] = useState('');
  const [pole, setPole] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    loadProjectOptions(controller.signal).then(setOptions).catch(error => {
      if (!controller.signal.aborted) setError(message(error));
    });
    return () => controller.abort();
  }, []);

  function edit(user: AdminUser) {
    setSelected(user); setError(''); setNotice('');
  }

  async function confirmAction() {
    if (!pending || busy) return;
    const { user, action } = pending;
    setBusy(true); setError(''); setNotice('');
    try {
      if (action === 'Apagar') {
        await deleteUser(user.id);
        onDelete(user.id);
        setNotice('Conta apagada definitivamente.');
      } else {
        const updated = await setUserActive(user.id, action === 'Reativar');
        onSave(updated);
        setNotice(updated.active ? 'Conta reativada. É necessário iniciar uma nova sessão.'
          : 'Conta desativada. As sessões foram terminadas.');
      }
      if (selected?.id === user.id) setSelected(undefined);
    } catch (error) { setError(message(error)); }
    finally { setBusy(false); setPending(undefined); }
  }

  async function savePole(event: FormEvent) {
    event.preventDefault();
    setBusy(true); setError(''); setNotice('');
    try { setOptions(await saveProjectPole(project, pole)); setNotice('Polo do projeto guardado.'); }
    catch (error) { setError(message(error)); }
    finally { setBusy(false); }
  }

  const poles = [...new Set([...Object.keys(options?.poles ?? {}), ...(options?.projects.map(item => item.pole).filter(Boolean) ?? [])])].sort();
  return <section className="access-users">
    {error && <p role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    {pending && <AdminConfirmation title={pending.action + ' conta?'} action={pending.action} busy={busy}
      onCancel={() => setPending(undefined)} onConfirm={() => void confirmAction()}>
      <strong>{pending.user.email ?? pending.user.username}</strong><br />
      {pending.action === 'Apagar' ? 'A conta será apagada definitivamente. Esta ação não pode ser anulada.'
        : pending.action === 'Desativar' ? 'Todas as sessões serão terminadas e a pessoa deixará de poder entrar.'
        : 'A pessoa terá de iniciar uma nova sessão para voltar a entrar.'}
    </AdminConfirmation>}
    {selected && <UserEditDialog key={selected.id} user={selected} options={options}
      onClose={() => setSelected(undefined)}
      onSaved={user => { onSave(user); setSelected(undefined); setNotice('Utilizador atualizado.'); }}
      onUserChanged={onSave} />}
    <div className="tw admin-records-wrap" tabIndex={0} role="region" aria-label="Lista de utilizadores">
      <table className="admin-records admin-users-table">
        <thead><tr><th scope="col">Utilizador</th><th scope="col">Nome</th>
          <th scope="col">Perfis e âmbito</th><th scope="col">Estado</th><th scope="col">Ações</th></tr></thead>
        <tbody>{users.map(user => <tr key={user.id}>
          <td data-label="Utilizador">{user.email ?? user.username}</td>
          <td data-label="Nome">{user.display_name}</td>
          <td data-label="Perfis e âmbito">{user.assignments?.length ? <ul className="access-scopes">{user.assignments.map((scope, index) => <li key={index}>
            {roles[scope.role]}
            {scope.pole && ` · ${options?.poles?.[scope.pole] ?? scope.pole}`}{scope.sector && ` · ${options?.sectors[scope.sector] ?? scope.sector}`}
            {unscopedRoles.has(scope.role) && ' · Todos os projetos'}
            {(scope.role === 'production' || scope.role === 'logistics') && !scope.pole && ' · Todos os polos'}
            {scope.role === 'operator' && !scope.pole && ' · Sem âmbito'}
            {scope.role === 'admin' && ' · Âmbito operacional global'}
          </li>)}</ul> : 'Sem perfis atribuídos'}</td>
          <td data-label="Estado">{user.active ? 'Ativo' : 'Inativo'}</td>
          <td data-label="Ações">{user.is_current ? 'Conta da sessão atual' :
            <div className="bar account-actions admin-row-actions">
              <button className="btn sm" type="button" disabled={busy} onClick={() => edit(user)}
                aria-label={`Editar utilizador de ${user.email ?? user.username}`}>Editar utilizador</button>
              <button className="btn sm" type="button" disabled={busy}
                onClick={() => setPending({ user, action: user.active ? 'Desativar' : 'Reativar' })}>
                {user.active ? 'Desativar' : 'Reativar'}
              </button>
              {user.deletion_blocked_reason === null && <button className="btn sm danger" type="button" disabled={busy}
                onClick={() => setPending({ user, action: 'Apagar' })}>Apagar</button>}
            </div>
          }</td>
        </tr>)}</tbody>
      </table>
    </div>
    <form className="access-editor" aria-label="Polos dos projetos" onSubmit={savePole}>
      <h3>Polos dos projetos</h3>
      <p className="muted">Associe um polo a cada projeto do piloto antes de atribuir acesso à produção.</p>
      <div className="bar access-pole-fields">
        <label>Projeto<select className="in" aria-label="Projeto" value={project} required onChange={event => {
          const value = event.currentTarget.value;
          setProject(value); setPole(options?.projects.find(item => item.id === value)?.pole ?? '');
        }}>
          <option value="">Escolher projeto</option>
          {options?.projects.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select></label>
        <label>Identificador do polo<input className="in" list="pilot-poles" value={pole} maxLength={64}
          onChange={event => setPole(event.currentTarget.value)} pattern="[a-z0-9][a-z0-9\-]{0,63}" placeholder="polo-1" /></label>
        <datalist id="pilot-poles">{poles.map(item => <option key={item} value={item} />)}</datalist>
        <button className="btn" disabled={!project || busy}>Guardar polo</button>
      </div>
    </form>
  </section>;
}

function UserEditDialog({ user, options, onClose, onSaved, onUserChanged }: {
  user: AdminUser;
  options?: ProjectOptions;
  onClose: () => void;
  onSaved: (user: AdminUser) => void;
  onUserChanged: (user: AdminUser) => void;
}) {
  const panel = useRef<HTMLDialogElement>(null);
  const [displayName, setDisplayName] = useState(user.display_name);
  const [email, setEmail] = useState(user.email ?? '');
  const [assignments, setAssignments] = useState(user.assignments ?? []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirmReset, setConfirmReset] = useState(false);
  const [temporaryPassword, setTemporaryPassword] = useState('');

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

  const poles = [...new Set([
    ...Object.keys(options?.poles ?? {}),
    ...(options?.projects.map(item => item.pole).filter(Boolean) ?? []),
  ])].sort();
  const locked = busy || confirmReset || Boolean(temporaryPassword);

  function change(index: number, patch: Partial<Assignment>) {
    setAssignments(current => current.map((scope, row) => row === index ? { ...scope, ...patch } : scope));
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true); setError('');
    try {
      const updated = await updateAdminUser(user.id, {
        display_name: displayName,
        email,
        assignments,
      });
      onSaved(updated);
    } catch (error) { setError(message(error)); }
    finally { setBusy(false); }
  }

  async function resetPassword() {
    if (busy) return;
    setBusy(true); setError('');
    try {
      const result = await resetAdminUserPassword(user.id);
      onUserChanged(result.user);
      setTemporaryPassword(result.temporary_password);
      setConfirmReset(false);
    } catch (error) { setError(message(error)); }
    finally { setBusy(false); }
  }

  return <dialog ref={panel} className="card user-editor-dialog" aria-labelledby="user-editor-title"
    onCancel={event => { event.preventDefault(); if (!busy) onClose(); }}>
    <header className="user-editor-heading">
      <h2 id="user-editor-title">Editar utilizador</h2>
      <button className="btn sm" type="button" disabled={busy} onClick={onClose}>Fechar</button>
    </header>
    {error && <p role="alert">{error}</p>}
    <form aria-label="Editar utilizador" onSubmit={event => void save(event)}>
      <div className="user-editor-details">
        <label>Nome de apresentação<input className="in" name="display_name" autoComplete="name" required
          maxLength={120} value={displayName} disabled={locked}
          onChange={event => setDisplayName(event.currentTarget.value)} /></label>
        <label>E-mail<input className="in" name="email" type="email" autoComplete="email" required
          maxLength={254} value={email} disabled={locked}
          onChange={event => setEmail(event.currentTarget.value)} /></label>
      </div>
      <section aria-labelledby="user-access-title">
        <h3 id="user-access-title">Acessos</h3>
        {assignments.map((scope, index) => <fieldset key={index} disabled={locked} className="access-assignment">
          <legend>Atribuição {index + 1}</legend>
          <label>Perfil<select className="in" aria-label="Perfil" value={scope.role}
            onChange={event => change(index, emptyScope(event.currentTarget.value as Role))}>
            {Object.entries(roles).map(([role, name]) => <option key={role} value={role}>{name}</option>)}
          </select></label>
          {scope.role === 'superadmin' && <span>Acesso global protegido</span>}
          {scope.role === 'admin' && <span>Todos os projetos, polos e setores</span>}
          {unscopedRoles.has(scope.role) && <span>Todos os projetos (sem restrição de polo ou setor)</span>}
          {scope.role === 'logistics' && <label>Polo<select className="in" aria-label="Polo" value={scope.pole}
            onChange={event => change(index, { pole: event.currentTarget.value, sector: '' })}>
            <option value="">Todos os polos</option>
            {scope.pole && !poles.includes(scope.pole) && <option value={scope.pole}>{scope.pole}</option>}
            {poles.map(item => <option key={item} value={item}>{options?.poles?.[item] ?? item}</option>)}
          </select></label>}
          {(scope.role === 'production' || scope.role === 'operator') && <>
            <label>Polo<select className="in" aria-label="Polo" value={scope.pole}
              onChange={event => change(index, { pole: event.currentTarget.value, ...(!event.currentTarget.value && { sector: '' }) })}>
              <option value="">{scope.role === 'production' ? 'Todos os polos' : 'Sem polo atribuído'}</option>
              {scope.pole && !poles.includes(scope.pole) && <option value={scope.pole}>{scope.pole}</option>}
              {poles.map(item => <option key={item} value={item}>{options?.poles?.[item] ?? item}</option>)}
            </select></label>
            <label>Setor<select className="in" aria-label="Setor"
              required={scope.role === 'operator' && Boolean(scope.pole)} disabled={locked || !scope.pole}
              value={scope.sector} onChange={event => change(index, { sector: event.currentTarget.value })}>
              <option value="">{scope.role === 'production' ? 'Todos no polo atribuído' : 'Sem setor atribuído'}</option>
              {Object.entries(options?.sectors ?? {}).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
            </select></label>
          </>}
          <button className="btn sm" type="button" disabled={locked}
            onClick={() => setAssignments(current => current.filter((_, row) => row !== index))}>Remover</button>
        </fieldset>)}
        <div className="bar access-controls">
          <button type="button" className="btn" disabled={locked}
            onClick={() => setAssignments(current => [...current, emptyScope('operator')])}>Adicionar perfil</button>
        </div>
      </section>
      {temporaryPassword && <section className="temporary-password" aria-labelledby="temporary-password-title">
        <h3 id="temporary-password-title">Palavra-passe temporária</h3>
        <p role="status">Entregue-a em segurança. Só é apresentada nesta janela e exige alteração no próximo início de sessão.</p>
        <output aria-label="Palavra-passe temporária">{temporaryPassword}</output>
      </section>}
      {confirmReset && <section className="user-reset-confirmation" role="alertdialog"
        aria-labelledby="reset-password-title" aria-describedby="reset-password-description">
        <h3 id="reset-password-title">Repor palavra-passe?</h3>
        <p id="reset-password-description">
          A palavra-passe atual será invalidada, todas as sessões serão terminadas e será exigida uma nova palavra-passe no próximo início de sessão.
        </p>
        <div className="bar">
          <button className="btn" type="button" disabled={busy} onClick={() => setConfirmReset(false)}>Cancelar</button>
          <button className="btn danger" type="button" disabled={busy} onClick={() => void resetPassword()}>
            Confirmar reposição
          </button>
        </div>
      </section>}
      <div className="bar user-editor-actions">
        <button className="btn danger" type="button" disabled={busy || Boolean(temporaryPassword)}
          onClick={() => setConfirmReset(true)}>Repor palavra-passe</button>
        <span className="grow" />
        <button className="btn pri" disabled={locked}>Guardar alterações</button>
        <button className="btn" type="button" disabled={busy} onClick={onClose}>Cancelar</button>
      </div>
    </form>
  </dialog>;
}
