import { ThemeProvider } from '../app/theme';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';

import { CatalogueApp } from '../catalogue/CatalogueApp';

afterEach(() => {
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

it('opens an invitation without using it and returns to login after acceptance', async () => {
  const token = 'a'.repeat(43);
  const fetchMock = vi.fn(async (path: string, init?: RequestInit) => {
    if (path.endsWith('/csrf')) return Response.json({ csrf_token: 'csrf-fixture' });
    expect(path).toBe('/api/v1/auth/invitations/accept');
    expect(init?.headers).toHaveProperty('X-CSRF-Token', 'csrf-fixture');
    expect(JSON.parse(String(init?.body))).toEqual({
      token, username: 'convidado.teste', display_name: 'Convidado de teste',
      password: 'frase sintetica longa', password_confirmation: 'frase sintetica longa',
    });
    return Response.json({ username: 'convidado.teste' });
  });
  vi.stubGlobal('fetch', fetchMock);
  const user = userEvent.setup();
  render(<ThemeProvider><CatalogueApp invitationToken={token} /></ThemeProvider>);
  expect(screen.getByRole('heading', { name: 'Aceitar convite para a FAMO' })).toBeVisible();
  expect(fetchMock).not.toHaveBeenCalled();
  await user.type(screen.getByLabelText('Nome de apresentação'), 'Convidado de teste');
  await user.type(screen.getByLabelText('Utilizador'), 'convidado.teste');
  await user.type(screen.getByLabelText('Palavra-passe', { exact: true }), 'frase sintetica longa');
  await user.type(screen.getByLabelText('Confirmar palavra-passe'), 'outra confirmação');
  await user.click(screen.getByRole('button', { name: 'Criar conta' }));
  expect(screen.getByRole('alert')).toHaveTextContent('As palavras-passe não coincidem.');
  expect(fetchMock).not.toHaveBeenCalled();
  await user.clear(screen.getByLabelText('Confirmar palavra-passe'));
  await user.type(screen.getByLabelText('Confirmar palavra-passe'), 'frase sintetica longa');
  await user.click(screen.getByRole('button', { name: 'Criar conta' }));
  expect(await screen.findByRole('button', { name: 'Iniciar sessão' })).toBeVisible();
  expect(screen.getByLabelText('Utilizador')).toHaveValue('convidado.teste');
  expect(window.location.pathname).toBe('/login');
  expect(fetchMock).toHaveBeenCalledTimes(2);
});
