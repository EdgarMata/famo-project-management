import { PermissionsPanel, UsersPanel } from './AccessAdmin';
import { type FormEvent, useEffect, useRef, useState } from 'react';

import { type AdminUser, ApiError, type Invitation, changeInvitation, inviteUser, listAdminUsers, listInvitations } from '../catalogue/api';

const statuses = { pending: 'Pendente', accepted: 'Aceite', expired: 'Expirado', revoked: 'Revogado' };
const deliveries = { pending: 'Envio pendente', sent: 'Enviado', failed: 'Falha de envio' };
const formatter = new Intl.DateTimeFormat('pt-PT', { dateStyle: 'short', timeStyle: 'short' });

function errorMessage(error: unknown) {
  return error instanceof ApiError ? error.message : 'Não foi possível concluir o pedido. Tente novamente.';
}

export function AdminDialog({ close }: { close: () => void }) {
  const panel = useRef<HTMLDialogElement>(null);
  const [tab, setTab] = useState<'users' | 'invites' | 'permissions'>('invites');
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [invites, setInvites] = useState<Invitation[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const current = panel.current;
    const opener = document.activeElement;
    current?.showModal();
    return () => {
      current?.close();
      if (opener instanceof HTMLElement) opener.focus();
    };
  }, []);

  useEffect(() => {
    if (tab === 'permissions') return;
    const controller = new AbortController();
    const { signal } = controller;
    const request = tab === 'users'
      ? listAdminUsers(signal).then(accounts => { if (!signal.aborted) setUsers(accounts); })
      : listInvitations(signal).then(invitations => { if (!signal.aborted) setInvites(invitations); });
    void request.catch((reason: unknown) => {
      if (!signal.aborted) setError(errorMessage(reason));
    }).finally(() => {
      if (!signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [tab]);

  function selectTab(next: typeof tab) {
    if (next === tab) return;
    setError('');
    setLoading(next !== 'permissions');
    setTab(next);
  }

  async function save(action: () => Promise<Invitation>, onSuccess?: () => void) {
    if (busy) return;
    setError('');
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

  function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const email = String(new FormData(form).get('email'));
    void save(() => inviteUser(email), () => form.reset());
  }

  return <dialog ref={panel} className="card lacoste-backup admin-dialog" aria-labelledby="admin-title"
    onCancel={(event) => {
      event.preventDefault();
      close();
    }}>
    <header>
      <h2 id="admin-title">Administração</h2>
      <button className="btn ghost" type="button" onClick={close}>Fechar</button>
    </header>
    <div className="admin-dialog-body">
    {error && <p role="alert">{error}</p>}
    <nav className="bar access-tabs" aria-label="Secções de administração">
      <button className="btn" type="button" aria-pressed={tab === 'users'} disabled={busy} onClick={() => selectTab('users')}>Utilizadores</button>
      <button className="btn" type="button" aria-pressed={tab === 'permissions'} disabled={busy} onClick={() => selectTab('permissions')}>Permissões</button>
      <button className="btn" type="button" aria-pressed={tab === 'invites'} disabled={busy} onClick={() => selectTab('invites')}>Convites</button>
    </nav>
    {tab === 'invites' && <section aria-labelledby="invite-title">
      <h3 id="invite-title">Convites</h3>
      <form className="bar admin-invite-form" method="post" onSubmit={create}>
        <label>E-mail <input className="in" type="email" name="email" autoComplete="off" maxLength={254} required /></label>
        <button className="btn pri" type="submit" disabled={busy || loading}>Enviar convite</button>
      </form>
      {invites.length > 0 && <div className="tw" tabIndex={0} role="region" aria-label="Lista de convites">
        <table>
          <thead><tr><th>E-mail</th><th>Estado</th><th>Envio</th><th>Validade</th><th>Ações</th></tr></thead>
          <tbody>{invites.map(invite => <tr key={invite.id}>
            <td>{invite.email}</td>
            <td>{statuses[invite.status]}</td>
            <td className={invite.delivery === 'failed' ? 'admin-delivery-failed' : undefined}>{deliveries[invite.delivery]}</td>
            <td><time dateTime={invite.expires_at}>{formatter.format(new Date(invite.expires_at))}</time></td>
            <td><div className="bar">
              {invite.status !== 'accepted' && <button className="btn sm" type="button" disabled={busy}
                onClick={() => void save(() => changeInvitation(invite.id, 'resend'))}>Reenviar</button>}
              {invite.status === 'pending' && <button className="btn sm" type="button" disabled={busy}
                onClick={() => void save(() => changeInvitation(invite.id, 'revoke'))}>Revogar</button>}
            </div></td>
          </tr>)}</tbody>
        </table>
      </div>}
      {!loading && !error && invites.length === 0 && <p>Sem convites.</p>}
    </section>}
    {tab === 'users' && (loading ? <p role="status">A carregar…</p>
      : <UsersPanel users={users} onSave={user => setUsers(current => current.map(row => row.id === user.id ? user : row))} />)}
    {tab === 'permissions' && <PermissionsPanel />}
    </div>
  </dialog>;
}
