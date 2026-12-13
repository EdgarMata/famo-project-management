import { ThemeSelect } from '../components/ThemeSelect';
import { BrandLogo } from '../components/BrandLogo';
import { type FormEvent, useState } from 'react';

import { ApiError, type Identity, login } from './api';

export function Login({ onLogin, defaultUsername }: {
  onLogin: (identity: Identity) => void; defaultUsername?: string;
}) {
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
    <div className="login-theme"><ThemeSelect /></div>
    <main>
      <BrandLogo />
      <h1>Gestão de Projetos da FAMO</h1>
      {defaultUsername && <p role="status">Conta criada. Inicie sessão para continuar.</p>}
      <p role="alert">{message}</p>
      <form method="post" onSubmit={(event) => void submit(event)}>
        <label>Utilizador<input name="username" autoComplete="username" maxLength={64} defaultValue={defaultUsername} required /></label>
        <label>Palavra-passe<input name="password" type="password" autoComplete="current-password" maxLength={1024} required /></label>
        <button disabled={busy} type="submit">Iniciar sessão</button>
      </form>
    </main>
  </div>;
}
