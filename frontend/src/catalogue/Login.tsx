import { ThemeSelect } from '../components/ThemeSelect';
import { BrandLogo } from '../components/BrandLogo';
import { type FormEvent, useState } from 'react';

import { ApiError, type Identity, changePassword, login, logout } from './api';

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
        <label>Utilizador<input name="username" placeholder="Nome de utilizador ou e-mail" autoComplete="username" maxLength={254} defaultValue={defaultUsername} required /></label>
        <label>Palavra-passe<input name="password" type="password" autoComplete="current-password" maxLength={1024} required /></label>
        <button disabled={busy} type="submit">Iniciar sessão</button>
      </form>
    </main>
  </div>;
}

export function FirstPassword({ onComplete, onLogout }: {
  onComplete: (identity: Identity) => void; onLogout: () => void;
}) {
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    setBusy(true); setMessage('');
    try {
      const identity = await changePassword(String(data.get('password')), String(data.get('confirmation')));
      form.reset();
      onComplete(identity);
    } catch (error) {
      setMessage(error instanceof ApiError ? error.message : 'Não foi possível alterar a palavra-passe.');
    } finally { setBusy(false); }
  }

  async function signOut() {
    setBusy(true); setMessage('');
    try { await logout(); onLogout(); }
    catch { setMessage('Não foi possível terminar sessão. Tente novamente.'); }
    finally { setBusy(false); }
  }

  return <div className="famo-login"><main>
    <BrandLogo />
    <h1>Definir nova palavra-passe</h1>
    <p>A nova palavra-passe deve ser diferente da temporária e ter pelo menos 12 caracteres.</p>
    {message && <p role="alert">{message}</p>}
    <form onSubmit={event => void submit(event)}>
      <label>Nova palavra-passe<input name="password" type="password" autoComplete="new-password" maxLength={1024} required /></label>
      <label>Confirmar palavra-passe<input name="confirmation" type="password" autoComplete="new-password" maxLength={1024} required /></label>
      <button disabled={busy} type="submit">Guardar palavra-passe</button>
      <button disabled={busy} type="button" onClick={() => void signOut()}>Terminar sessão</button>
    </form>
  </main></div>;
}
