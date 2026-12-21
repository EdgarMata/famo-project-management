import { AdminConfirmation } from './AdminConfirmation';
import { PermissionsPanel, UsersPanel } from './AccessAdmin';
import { type FormEvent, useEffect, useState } from 'react';

import { type AdminUser, ApiError, type Invitation, changeInvitation, createAdminUser, deleteInvitation, inviteUser, listAdminUsers, listInvitations } from '../catalogue/api';

import { PreparedSection, WorkspacePageFrame } from './WorkspacePages';
import type { AdminSection } from './workspaceRoutes';

const sections = {
  utilizadores: 'Utilizadores', permissoes: 'Permissões', convites: 'Convites', auditoria: 'Auditoria',
} as const;

const statuses = { pending: 'Pendente', accepted: 'Aceite', expired: 'Expirado', revoked: 'Revogado' };
const deliveries = { pending: 'Envio pendente', sent: 'Enviado', failed: 'Falha de envio' };
const formatter = new Intl.DateTimeFormat('pt-PT', { dateStyle: 'short', timeStyle: 'short' });

function errorMessage(error: unknown) {
  return error instanceof ApiError ? error.message : 'Não foi possível concluir o pedido. Tente novamente.';
}

export function AdminPage({ section }: { section: AdminSection }) {
  return <WorkspacePageFrame title="Administração">
    <nav className="workspace-sections" aria-label="Secções de administração">
      {(Object.keys(sections) as AdminSection[]).map(id => <a key={id} className="btn"
        aria-current={section === id ? 'page' : undefined}
        href={id === 'convites' ? '#administracao' : '#administracao/' + id}>{sections[id]}</a>)}
    </nav>
    {section === 'auditoria' ? <PreparedSection title="Auditoria">
      Consultar os registos de alterações e ações administrativas.
    </PreparedSection> : <AdminPanel key={section} section={section} />}
  </WorkspacePageFrame>;
}

function AdminPanel({ section }: { section: Exclude<AdminSection, 'auditoria'> }) {
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [invites, setInvites] = useState<Invitation[]>([]);
  const [removing, setRemoving] = useState<Invitation>();
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [creating, setCreating] = useState(false);
  const [notice, setNotice] = useState('');

  useEffect(() => {
    if (section === 'permissoes') return;
    const controller = new AbortController();
    const { signal } = controller;
    const request = section === 'utilizadores'
      ? listAdminUsers(signal).then(accounts => { if (!signal.aborted) setUsers(accounts); })
      : listInvitations(signal).then(invitations => { if (!signal.aborted) setInvites(invitations); });
    void request.catch((reason: unknown) => {
      if (!signal.aborted) setError(errorMessage(reason));
    }).finally(() => {
      if (!signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [section]);

  async function save(action: () => Promise<Invitation>, onSuccess?: () => void) {
    if (busy) return;
    setError(''); setNotice('');
    setBusy(true);
    try {
      const result = await action();
      setInvites(current => [result, ...current.filter(row => row.id !== result.id)]);
      onSuccess?.();
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setBusy(false);
    }
  }

  async function removeInvitation() {
    if (!removing || busy) return;
    setError(''); setNotice(''); setBusy(true);
    try {
      await deleteInvitation(removing.id);
      setInvites(current => current.filter(row => row.id !== removing.id));
      setNotice('Convite apagado.');
    } catch (reason) { setError(errorMessage(reason)); }
    finally { setBusy(false); setRemoving(undefined); }
  }

  function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const email = String(new FormData(form).get('email'));
    void save(() => inviteUser(email), () => form.reset());
  }

  async function createUser(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    setError(''); setNotice(''); setBusy(true);
    try {
      const user = await createAdminUser(String(data.get('email')), String(data.get('password')));
      setUsers(current => [...current, user]);
      form.reset(); setCreating(false);
      setNotice('Utilizador criado. Entregue-lhe a palavra-passe temporária em segurança.');
    } catch (reason) { setError(errorMessage(reason)); }
    finally { setBusy(false); }
  }

  return <div className="workspace-admin">
    {error && <p role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    {section === 'convites' && <section aria-labelledby="invite-title">
      {removing && <AdminConfirmation title="Apagar convite expirado?" action="Apagar" busy={busy}
        onCancel={() => setRemoving(undefined)} onConfirm={() => void removeInvitation()}>
        O convite para <strong>{removing.email}</strong> será apagado definitivamente. O registo de auditoria será mantido.
      </AdminConfirmation>}
      <h3 id="invite-title">Convites</h3>
      <form className="bar admin-invite-form" method="post" onSubmit={create}>
        <label>E-mail <input className="in" type="email" name="email" autoComplete="off" maxLength={254} required /></label>
        <button className="btn pri" type="submit" disabled={busy || loading}>Enviar convite</button>
      </form>
      {invites.length > 0 && <div className="tw admin-records-wrap" tabIndex={0} role="region" aria-label="Lista de convites">
        <table className="admin-records admin-invitations-table">
          <thead><tr><th scope="col">E-mail</th><th scope="col">Estado</th><th scope="col">Envio</th>
            <th scope="col">Validade</th><th scope="col">Ações</th></tr></thead>
          <tbody>{invites.map(invite => <tr key={invite.id}>
            <td data-label="E-mail">{invite.email}</td>
            <td data-label="Estado">{statuses[invite.status]}</td>
            <td data-label="Envio" className={invite.delivery === 'failed' ? 'admin-delivery-failed' : undefined}>{deliveries[invite.delivery]}</td>
            <td data-label="Validade"><time dateTime={invite.expires_at}>{formatter.format(new Date(invite.expires_at))}</time></td>
            <td data-label="Ações"><div className="bar admin-row-actions">
              {invite.status !== 'accepted' && <button className="btn sm" type="button" disabled={busy}
                onClick={() => void save(() => changeInvitation(invite.id, 'resend'))}>Reenviar</button>}
              {invite.status === 'pending' && <button className="btn sm" type="button" disabled={busy}
                onClick={() => void save(() => changeInvitation(invite.id, 'revoke'))}>Revogar</button>}
              {invite.status === 'expired' && <button className="btn sm danger" type="button" disabled={busy}
                onClick={() => setRemoving(invite)}>Apagar</button>}
            </div></td>
          </tr>)}</tbody>
        </table>
      </div>}
      {!loading && !error && invites.length === 0 && <p>Sem convites.</p>}
    </section>}
    {section === 'utilizadores' && (loading ? <p role="status">A carregar…</p> : <>
      {!creating && <button className="btn pri admin-create-trigger" type="button" onClick={() => setCreating(true)}>Criar utilizador</button>}
      {creating && <form className="access-editor admin-create-form" aria-label="Criar utilizador" onSubmit={event => void createUser(event)}>
        <div className="admin-create-intro">
          <h3>Criar utilizador</h3>
          <p>A conta começa como Operador sem âmbito. Entregue a palavra-passe diretamente à pessoa.</p>
        </div>
        <div className="admin-create-fields">
          <label>E-mail <input className="in" type="email" name="email" maxLength={254} required /></label>
          <label>Palavra-passe temporária <input className="in" type="password" name="password" autoComplete="new-password" maxLength={1024} required /></label>
        </div>
        <div className="bar"><button className="btn pri" disabled={busy}>Criar utilizador</button>
          <button className="btn" type="button" disabled={busy} onClick={() => setCreating(false)}>Cancelar</button></div>
      </form>}
      <UsersPanel users={users} onSave={user => {
        setNotice(''); setUsers(current => current.map(row => row.id === user.id ? user : row));
      }} onDelete={id => {
        setNotice(''); setUsers(current => current.filter(row => row.id !== id));
      }} />
    </>)}
    {section === 'permissoes' && <PermissionsPanel />}
  </div>;
}
