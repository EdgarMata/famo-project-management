import { type FormEvent, useState } from 'react';

import { acceptInvitation, ApiError } from './api';

export function InvitationAcceptance({ token, onAccepted }: {
  token: string; onAccepted: (username: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const data = new FormData(event.currentTarget);
    const password = String(data.get('password'));
    const confirmation = String(data.get('confirmation'));
    if (password !== confirmation) {
      setError('As palavras-passe não coincidem.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const result = await acceptInvitation({
        token, password, password_confirmation: confirmation,
        username: String(data.get('username')), display_name: String(data.get('display_name')),
      });
      onAccepted(result.username);
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : 'Não foi possível aceitar o convite. Tente novamente.');
    } finally {
      setBusy(false);
    }
  }

  return <div className="famo-login">
    <main>
      <h1>Aceitar convite para a FAMO</h1>
      <p>Escolha o nome de utilizador que irá usar para iniciar sessão.</p>
      {error && <p role="alert">{error}</p>}
      <form method="post" onSubmit={(event) => void submit(event)}>
        <label>Nome de apresentação<input name="display_name" autoComplete="name" maxLength={120} required /></label>
        <label>Utilizador<input name="username" autoComplete="username" maxLength={64} required /></label>
        <label>Palavra-passe<input name="password" type="password" autoComplete="new-password" maxLength={1024} required /></label>
        <label>Confirmar palavra-passe<input name="confirmation" type="password" autoComplete="new-password" maxLength={1024} required /></label>
        <button type="submit" disabled={busy}>Criar conta</button>
      </form>
      <a href="/login">Ir para o login</a>
    </main>
  </div>;
}
