import { type FormEvent, useState } from 'react';

import { ApiError, type Identity, login } from './api';

export function Login({ onLogin }: { onLogin: (identity: Identity) => void }) {
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    setBusy(true);
    setMessage('');
    try {
      onLogin(await login(String(data.get('username')), String(data.get('password'))));
    } catch (error) {
      const password = form.elements.namedItem('password');
      if (password instanceof HTMLInputElement) password.select();
      setMessage(error instanceof ApiError && error.status === 401
        ? 'Credenciais inválidas.'
        : error instanceof ApiError && error.status === 429
          ? 'Demasiadas tentativas de autenticação. Tente novamente mais tarde.'
          : 'Não foi possível iniciar sessão. Tente novamente.');
    } finally {
      setBusy(false);
    }
  }

  return <div className="famo-login">
    <main>
      <h1>Gestão de Projetos da FAMO</h1>
      <p role="alert">{message}</p>
      <form method="post" onSubmit={(event) => void submit(event)}>
        <label>Utilizador<input name="username" autoComplete="username" maxLength={64} required /></label>
        <label>Palavra-passe<input name="password" type="password" autoComplete="current-password" maxLength={1024} required /></label>
        <button disabled={busy} type="submit">Iniciar sessão</button>
      </form>
    </main>
  </div>;
}
