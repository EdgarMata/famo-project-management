import { ThemeProvider } from '../app/theme';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';

import { LacosteWorkspace } from './LacosteWorkspace';

afterEach(() => {
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

it('keeps the active module in both navigations and expands the sidebar by keyboard', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({
    collections: { lojas: [], artigos: [], picagens: [], envios: [] },
  })));
  vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
  const user = userEvent.setup();
  render(<ThemeProvider><LacosteWorkspace
    identity={{ can_write_articles: false, is_superadmin: false, user: { id: 'ensaio', username: 'ensaio', display_name: 'Ensaio' } }}
    onLogout={vi.fn()}
  /></ThemeProvider>);

  const toggle = screen.getByRole('button', { name: 'Expandir navegação' });
  expect(screen.queryByRole('button', { name: 'Administração' })).not.toBeInTheDocument();
  const navigations = screen.getAllByRole('navigation', { name: 'Navegação principal' }).map(nav => within(nav));
  const modules = ['Projetos', 'Fabrico', 'Biblioteca de artigos', 'Produção'];
  for (const navigation of navigations) {
    expect(navigation.getAllByRole('link').map(link => link.getAttribute('aria-label'))).toEqual(modules);
  }
  expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await user.tab();
  expect(toggle).toHaveFocus();
  await user.keyboard('{Enter}');
  expect(screen.getByRole('button', { name: 'Recolher navegação' })).toHaveAttribute('aria-expanded', 'true');

  await user.click(navigations[1].getByRole('link', { name: 'Biblioteca de artigos' }));
  expect(await screen.findByRole('heading', { name: 'Biblioteca de artigos' })).toBeVisible();
  window.location.hash = '#artigo-sintetico';
  expect(await screen.findByRole('heading', { name: 'Artigo não encontrado' })).toBeVisible();
  for (const navigation of navigations) {
    expect(navigation.getByRole('link', { current: 'location' })).toHaveAccessibleName('Biblioteca de artigos');
  }
  window.location.hash = '#lojas';
  await waitFor(() => {
    expect(navigations[0].getByRole('link', { current: 'location' })).toHaveAccessibleName('Projetos');
  });
  navigations[0].getByRole('link', { name: 'Projetos' }).focus();
  await user.keyboard('{Escape}');
  expect(toggle).toHaveAttribute('aria-expanded', 'false');
  expect(toggle).toHaveFocus();
});

it('closes the mobile menu after choosing a module and restores focus', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({
    collections: { lojas: [], artigos: [], picagens: [], envios: [] },
  })));
  vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
  const user = userEvent.setup();
  render(<ThemeProvider><LacosteWorkspace
    identity={{ can_write_articles: false, is_superadmin: false, user: { id: 'ensaio', username: 'ensaio', display_name: 'Ensaio' } }}
    onLogout={vi.fn()}
  /></ThemeProvider>);
  const opener = screen.getByRole('button', { name: 'Abrir navegação' });
  const dialog = document.querySelector<HTMLDialogElement>('#workspace-mobile-menu')!;
  Object.defineProperties(dialog, {
    showModal: { value() { dialog.open = true; } },
    close: { value() {
      dialog.open = false;
      dialog.dispatchEvent(new Event('close'));
    } },
  });

  await user.click(opener);
  expect(opener).toHaveAttribute('aria-expanded', 'true');
  const menu = within(screen.getByRole('dialog', { name: 'Menu de navegação' }));
  expect(menu.getByRole('button', { name: 'Dados' })).toHaveAttribute('aria-disabled', 'true');
  expect(menu.queryByRole('button', { name: 'Administração' })).not.toBeInTheDocument();
  expect(menu.getByRole('button', { name: 'Terminar sessão' })).toBeVisible();
  await user.click(menu.getByRole('link', { name: 'Biblioteca de artigos' }));
  expect(await screen.findByRole('heading', { name: 'Biblioteca de artigos' })).toBeVisible();
  expect(opener).toHaveAttribute('aria-expanded', 'false');
  expect(opener).toHaveFocus();
});
