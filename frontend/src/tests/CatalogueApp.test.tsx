import { ThemeProvider } from '../app/theme';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';

import { CatalogueApp } from '../catalogue/CatalogueApp';
import { AdminPage } from '../lacoste/AdminPage';

afterEach(() => {
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

it('abre a Biblioteca após login e termina a sessão através da API', async () => {
  const title = 'Armário de ensaio';
  const user = userEvent.setup();
  const fetchMock = vi.fn(async (input: string, init?: RequestInit) => {
    const json = (body: object, status = 200) => Response.json(body, { status });
    if (input.endsWith('/me')) return json({}, 401);
    if (input.endsWith('/csrf')) return json({ csrf_token: 'csrf-fixture' });
    if (input.endsWith('/login')) {
      expect(init?.headers).toHaveProperty('X-CSRF-Token', 'csrf-fixture');
      expect(JSON.parse(String(init?.body))).toEqual({ username: 'ensaio', password: 'palavra de ensaio' });
      return json({ user: { username: 'ensaio', display_name: 'Ensaio' } });
    }
    if (input.endsWith('/articles')) return json([{
      id: '00000000-0000-4000-8000-000000000001', name: title, reference: 'FAM016A-001',
      category: 'Mobiliário', description: 'Sintético', thumbnail: null, component_count: 2,
      search_terms: ['LAT-01'],
    }]);
    if (input.endsWith('/logout')) {
      expect(init?.method).toBe('POST');
      expect(init?.headers).toHaveProperty('X-CSRF-Token', 'csrf-fixture');
      return json({ status: 'logged_out' });
    }
    throw new Error('Pedido não previsto no teste: ' + input);
  });

  vi.stubGlobal('fetch', fetchMock);

  render(<ThemeProvider><CatalogueApp /></ThemeProvider>);
  const submit = await screen.findByRole('button', { name: 'Iniciar sessão' });
  await user.type(screen.getByLabelText('Utilizador'), 'ensaio');
  await user.type(screen.getByLabelText('Palavra-passe'), 'palavra de ensaio');
  await user.click(submit);
  expect(await screen.findByRole('heading', { name: 'Biblioteca de artigos' })).toBeVisible();
  expect(await screen.findByRole('link', { name: new RegExp(title) })).toBeVisible();
  const search = screen.getByRole('textbox', { name: 'Pesquisar artigos' });
  await user.type(search, 'LAT-01');
  expect(screen.getByText(title)).toBeVisible();
  await user.clear(search);
  await user.type(search, 'XXX');
  expect(screen.getByRole('heading', { name: 'Nenhum artigo encontrado' })).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Terminar sessão' }));
  expect(within(await screen.findByRole('main')).getByRole('button', { name: 'Iniciar sessão' })).toBeVisible();
  expect(window.location.pathname).toBe('/login');
});

it('obriga a alterar a palavra-passe antes de carregar a área de trabalho', async () => {
  const user = userEvent.setup();
  const fetchMock = vi.fn(async (input: string, init?: RequestInit) => {
    if (input.endsWith('/me')) return Response.json({ must_change_password: true });
    if (input.endsWith('/csrf')) return Response.json({ csrf_token: 'csrf-fixture' });
    if (input.endsWith('/change-password')) {
      expect(JSON.parse(String(init?.body))).toEqual({
        password: 'nova frase sintetica', password_confirmation: 'nova frase sintetica',
      });
      return Response.json({ must_change_password: false });
    }
    if (input.endsWith('/articles')) return Response.json([]);
    throw new Error('Pedido não previsto no teste: ' + input);
  });
  vi.stubGlobal('fetch', fetchMock);
  render(<ThemeProvider><CatalogueApp /></ThemeProvider>);
  expect(await screen.findByRole('heading', { name: 'Definir nova palavra-passe' })).toBeVisible();
  expect(fetchMock.mock.calls.some(([path]) => path.endsWith('/articles'))).toBe(false);
  await user.type(screen.getByLabelText('Nova palavra-passe'), 'nova frase sintetica');
  await user.type(screen.getByLabelText('Confirmar palavra-passe'), 'nova frase sintetica');
  await user.click(screen.getByRole('button', { name: 'Guardar palavra-passe' }));
  expect(await screen.findByRole('heading', { name: 'Biblioteca de artigos' })).toBeVisible();
});

it('cria uma conta direta e apresenta conflitos de e-mail', async () => {
  const user = userEvent.setup();
  let attempts = 0;
  vi.stubGlobal('fetch', vi.fn(async (path: string, init?: RequestInit) => {
    if (path.endsWith('/admin/projects')) return Response.json({ projects: [], sectors: {} });
    if (path.endsWith('/csrf')) return Response.json({ csrf_token: 'csrf-fixture' });
    if (path.endsWith('/admin/users') && !init?.method) return Response.json([]);
    if (path.endsWith('/admin/users') && init?.method === 'POST') {
      expect(JSON.parse(String(init.body))).toEqual({ email: 'novo@example.test', password: 'frase sintetica longa' });
      if (++attempts === 1) return Response.json({ error: { message: 'Já existe um convite pendente.' } }, { status: 409 });
      return Response.json({
        id: 'user-id', username: 'user-generated', display_name: 'novo', email: 'novo@example.test',
        active: true, is_superadmin: false, assignments: [{ role: 'operator', project: '', pole: '', sector: '' }],
      });
    }
    throw new Error('Pedido não previsto no teste: ' + path);
  }));
  render(<AdminPage section="utilizadores" />);
  await user.click(await screen.findByRole('button', { name: 'Criar utilizador' }));
  await user.type(screen.getByLabelText('E-mail'), 'novo@example.test');
  await user.type(screen.getByLabelText('Palavra-passe temporária'), 'frase sintetica longa');
  const form = screen.getByRole('form', { name: 'Criar utilizador' });
  await user.click(within(form).getByRole('button', { name: 'Criar utilizador' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('convite pendente');
  await user.click(within(form).getByRole('button', { name: 'Criar utilizador' }));
  expect(await screen.findByText('novo@example.test')).toBeVisible();
  expect(screen.getByRole('status')).toHaveTextContent('Utilizador criado');
});
