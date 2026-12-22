import { ThemeProvider } from '../app/theme';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode } from 'react';
import { afterEach, expect, it, vi } from 'vitest';

import { frontendConfig } from '../services/config';
import { LacosteWorkspace } from './LacosteWorkspace';

afterEach(() => {
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

const connectionIdentity = {
  can_write_articles: true, is_superadmin: true,
  user: { id: 'ensaio', username: 'ensaio', display_name: 'Ensaio' },
};
const emptySnapshot = { collections: { lojas: [], artigos: [], picagens: [], envios: [] } };
const populatedSnapshot = { collections: {
  ...emptySnapshot.collections,
  lojas: [{ id: 'p1', data: { nome: 'Projeto Sintético', estado: 'Em produção', itens: [{ uid: 'i1', artigoId: 'a1', qtd: 1 }] } }],
  artigos: [{ id: 'a1', data: { ref: 'REF-SYN-01', nome: 'Artigo sintético', codigos: [{ uid: 'c1', peca: 'PECA-01', qtd: 1, processo: ['corte'] }] } }],
} };

it('abre a página de ajuda pelo ícone, mantém o contexto e permite regressar', async () => {
  window.history.replaceState(null, '', '/#fabrico');
  vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
  vi.stubGlobal('fetch', vi.fn(async () => Response.json(emptySnapshot)));
  const user = userEvent.setup();
  render(<StrictMode><ThemeProvider><LacosteWorkspace identity={connectionIdentity} onLogout={vi.fn()} /></ThemeProvider></StrictMode>);
  const opener = screen.getByRole('link', { name: 'Abrir ajuda' });
  expect(opener).toHaveTextContent('');
  expect(opener.parentElement).toContainElement(screen.getByRole('button', { name: /Tema atual:/ }));
  await user.click(opener);
  expect(await screen.findByRole('heading', { name: 'Fabrico e picagens' })).toBeVisible();
  expect(window.location.hash).toBe('#ajuda?origem=%23fabrico');
  expect(screen.queryByRole('dialog', { name: 'Ajuda' })).not.toBeInTheDocument();

  window.history.back();
  await waitFor(() => expect(window.location.hash).toBe('#fabrico'));
  window.history.forward();
  expect(await screen.findByRole('heading', { name: 'Fabrico e picagens' })).toBeVisible();
  await user.click(screen.getByRole('link', { name: 'Voltar à página anterior' }));
  await waitFor(() => expect(window.location.hash).toBe('#fabrico'));
  expect(screen.queryByRole('region', { name: 'Manual de ajuda' })).not.toBeInTheDocument();
});

it('mantém o contexto ao carregar a página de ajuda diretamente e evita origens inválidas', () => {
  window.history.replaceState(null, '', '/#ajuda?origem=%23administracao%2Futilizadores');
  vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
  vi.stubGlobal('fetch', vi.fn(async () => Response.json(emptySnapshot)));
  const { unmount } = render(<ThemeProvider><LacosteWorkspace identity={connectionIdentity} onLogout={vi.fn()} /></ThemeProvider>);
  expect(screen.getByRole('heading', { name: 'Administração de utilizadores' })).toBeVisible();
  expect(screen.getByRole('link', { name: 'Voltar à página anterior' })).toHaveAttribute('href', '#administracao/utilizadores');
  unmount();

  window.history.replaceState(null, '', '/#ajuda?origem=https%3A%2F%2Fexample.test');
  render(<ThemeProvider><LacosteWorkspace identity={connectionIdentity} onLogout={vi.fn()} /></ThemeProvider>);
  expect(screen.getByRole('link', { name: 'Voltar à página anterior' })).toHaveAttribute('href', '#lojas');
});

it('apresenta o logótipo FAMO no cabeçalho da lista de corte', async () => {
  window.history.replaceState(null, '', '/#artigo-a1');
  vi.stubGlobal('fetch', vi.fn(async () => Response.json(populatedSnapshot)));
  const user = userEvent.setup();
  render(<ThemeProvider><LacosteWorkspace identity={connectionIdentity} onLogout={vi.fn()} /></ThemeProvider>);

  await user.click(await screen.findByRole('tab', { name: /Lista de corte/ }));
  const logo = within(screen.getByRole('main')).getByRole('img', { name: 'FAMO' });
  expect(logo).toBeVisible();
  expect(logo).toHaveTextContent('');
});

it('mostra o utilizador e os seus perfis no topo e atualiza-os durante a sessão', async () => {
  vi.useFakeTimers();
  try {
    const identity = { ...connectionIdentity, profile_actions: ['work.read'], profile_names: ['Superadmin'] };
    vi.stubGlobal('fetch', vi.fn(async (path: string) => Response.json(path.endsWith('/auth/me') ? {
      ...identity,
      profile_names: ['Superadmin', 'Logística'],
      user: { ...identity.user, display_name: 'Utilizador de ensaio' },
    } : emptySnapshot)));
    render(<ThemeProvider><LacosteWorkspace identity={identity} onLogout={vi.fn()} /></ThemeProvider>);

    const header = within(screen.getByRole('banner'));
    const account = within(header.getByRole('group', { name: 'Utilizador atual' }));
    expect(account.getByText('Ensaio')).toBeVisible();
    expect(account.getByText('Superadmin')).toBeVisible();
    await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
    expect(account.getByText('Utilizador de ensaio')).toBeVisible();
    expect(account.getByText('Superadmin · Logística')).toBeVisible();
  } finally {
    vi.useRealTimers();
  }
});

it.each(['fabrico', 'producao'])('distingue erro inicial e recuperação em %s', async module => {
  window.history.replaceState(null, '', '/#' + module);
  vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
  let failed = true;
  vi.stubGlobal('fetch', vi.fn(async () => failed
    ? Response.json({ error: { message: 'Indisponível' } }, { status: 503 })
    : Response.json(emptySnapshot)));
  render(<ThemeProvider><LacosteWorkspace identity={connectionIdentity} onLogout={vi.fn()} /></ThemeProvider>);

  expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível carregar os dados.');
  expect(screen.queryByText('Ainda não há projetos')).not.toBeInTheDocument();

  failed = false;
  fireEvent(window, new Event('online'));
  expect(await screen.findByText('Ainda não há projetos')).toBeVisible();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(screen.getByText('Sincronizado')).toBeInTheDocument();
});

it.each(['fabrico', 'producao'])('apresenta lista vazia após resposta bem-sucedida em %s', async module => {
  window.history.replaceState(null, '', '/#' + module);
  vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
  vi.stubGlobal('fetch', vi.fn(async () => Response.json(emptySnapshot)));
  render(<ThemeProvider><LacosteWorkspace identity={connectionIdentity} onLogout={vi.fn()} /></ThemeProvider>);

  expect(await screen.findByText('Ainda não há projetos')).toBeVisible();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

it.each(['fabrico', 'producao'])('preserva dados e recupera após perda de ligação em %s', async module => {
  window.history.replaceState(null, '', '/#' + module);
  vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
  let failed = false;
  vi.stubGlobal('fetch', vi.fn(async () => failed
    ? Response.json({ error: { message: 'Indisponível' } }, { status: 503 })
    : Response.json(populatedSnapshot)));
  render(<ThemeProvider><LacosteWorkspace identity={connectionIdentity} onLogout={vi.fn()} /></ThemeProvider>);

  await screen.findByText(/Projeto Sintético/);
  failed = true;
  fireEvent(window, new Event('online'));
  expect(await screen.findByText('Ligação perdida')).toBeInTheDocument();
  expect(screen.getByText(/Projeto Sintético/)).toBeInTheDocument();
  expect(screen.queryByText('Não foi possível carregar os dados.')).not.toBeInTheDocument();

  failed = false;
  fireEvent(window, new Event('online'));
  await waitFor(() => expect(screen.getByText('Sincronizado')).toBeInTheDocument());
  expect(screen.getByText(/Projeto Sintético/)).toBeInTheDocument();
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
  const actions = within(screen.getByRole('group', { name: 'Ações da aplicação' }));
  expect(actions.queryByText('v' + frontendConfig.appVersion)).not.toBeInTheDocument();
  expect(actions.queryByRole('link', { name: 'famo.pt' })).not.toBeInTheDocument();
  expect(screen.queryByRole('link', { name: 'Administração' })).not.toBeInTheDocument();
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
  expect(actions.getByText('v' + frontendConfig.appVersion)).toBeVisible();
  expect(actions.getByRole('link', { name: 'famo.pt' })).toHaveAttribute('href', 'https://www.famo.pt/');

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

it('shows the current account beside the mobile menu toggle and restores focus after navigation', async () => {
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
  expect(screen.queryByRole('dialog', { name: 'Menu de navegação' })).not.toBeInTheDocument();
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
  const account = menu.getByRole('group', { name: 'Utilizador atual' });
  expect(menu.getByRole('button', { name: 'Fechar navegação' }).nextElementSibling).toBe(account);
  expect(within(account).getByText('Ensaio')).toBeVisible();
  expect(within(account).getByText('Sem perfil atribuído')).toBeVisible();
  expect(menu.getByRole('button', { name: 'Dados' })).toHaveAttribute('aria-disabled', 'true');
  expect(menu.queryByRole('link', { name: 'Administração' })).not.toBeInTheDocument();
  const logoutButton = menu.getByRole('button', { name: 'Terminar sessão' });
  expect(logoutButton).toBeVisible();
  expect(logoutButton.nextElementSibling).toContainElement(menu.getByText('v' + frontendConfig.appVersion));
  expect(menu.getByRole('link', { name: 'famo.pt' })).toHaveAttribute('href', 'https://www.famo.pt/');
  await user.click(menu.getByRole('link', { name: 'Biblioteca de artigos' }));
  expect(await screen.findByRole('heading', { name: 'Biblioteca de artigos' })).toBeVisible();
  expect(opener).toHaveAttribute('aria-expanded', 'false');
  expect(opener).toHaveFocus();
});

it('abre Administração e Definições por endereço e percorre as secções pelo histórico', async () => {
  window.history.replaceState(null, '', '/#administracao/utilizadores');
  vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
  vi.stubGlobal('fetch', vi.fn(async (input: string) => {
    if (input.endsWith('/lacoste/snapshot')) return Response.json({ collections: {} });
    if (input.endsWith('/admin/projects')) return Response.json({ projects: [], poles: {}, sectors: {} });
    if (input.endsWith('/lacoste/project-types')) return Response.json({ revision: 1, types: [] });
    if (input.endsWith('/lacoste/customers')) return Response.json({ revision: 1, customers: [] });
    if (input.endsWith('/routing/settings')) return Response.json({
      revision: 1, poles: [], operations: [], templates: [],
      rules: { piece: { mdf: [] }, assembly_single: [] },
    });
    return Response.json([]);
  }));
  const user = userEvent.setup();
  render(<ThemeProvider><LacosteWorkspace
    identity={{ can_write_articles: true, is_superadmin: true, user: { id: 'admin', username: 'admin', display_name: 'Admin' } }}
    onLogout={vi.fn()}
  /></ThemeProvider>);
  expect(screen.getByRole('heading', { name: 'Administração' })).toBeVisible();
  const admin = within(screen.getByRole('navigation', { name: 'Secções de administração' }));
  expect(admin.getByRole('link', { name: 'Utilizadores', current: 'page' })).toBeVisible();
  await user.click(admin.getByRole('link', { name: 'Auditoria' }));
  expect(await screen.findByRole('heading', { name: 'Auditoria' })).toBeVisible();
  expect(screen.getByText('Em preparação')).toBeVisible();
  window.history.back();
  expect(await screen.findByRole('link', { name: 'Utilizadores', current: 'page' })).toBeVisible();
  await user.click(within(screen.getByRole('complementary')).getByRole('link', { name: 'Definições' }));
  const settings = within(await screen.findByRole('navigation', { name: 'Secções de definições' }));
  expect(settings.getByRole('link', { name: 'Gamas operatórias', current: 'page' })).toBeVisible();
  await user.click(settings.getByRole('link', { name: 'Tipos de projeto' }));
  expect(await screen.findByRole('heading', { name: 'Tipos de projeto' })).toBeVisible();
  expect(window.location.hash).toBe('#definicoes/tipos-de-projeto');
  const overview = within(screen.getByRole('complementary')).getByRole('link', { name: 'Acompanhamento' });
  expect(overview).toHaveAttribute('href', '#inicio');
  await user.click(overview);
  expect(await screen.findByRole('heading', { name: 'Acompanhamento' })).toBeVisible();
});

it('recusa os endereços administrativos antes de carregar dados protegidos', async () => {
  window.history.replaceState(null, '', '/#definicoes/tipos-de-projeto');
  vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
  const fetcher = vi.fn(async () => Response.json({ projects: [], awaiting_scope: true }));
  vi.stubGlobal('fetch', fetcher);
  render(<ThemeProvider><LacosteWorkspace
    identity={{ can_write_articles: false, is_superadmin: false, profile_actions: [],
      user: { id: 'operador', username: 'operador', display_name: 'Operador' } }}
    onLogout={vi.fn()}
  /></ThemeProvider>);

  expect(screen.getByRole('heading', { name: 'Acesso reservado' })).toBeVisible();
  window.location.hash = '#administracao/auditoria';
  await waitFor(() => expect(screen.getByRole('heading', { name: 'Acesso reservado' })).toHaveFocus());
  expect(screen.queryByRole('heading', { name: 'Auditoria' })).not.toBeInTheDocument();
  expect(fetcher).not.toHaveBeenCalled();
});

it('abre Definições ao Admin operacional e mantém Administração e Dados reservados', async () => {
  window.history.replaceState(null, '', '/#definicoes/tipos-de-projeto');
  vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
  const identity = {
    can_write_articles: true, is_superadmin: false,
    profile_actions: [
      'routing.manage', 'project_types.manage', 'customers.manage',
      'operation_pole.assign', 'technical.edit', 'work.read', 'projects.edit',
    ],
    user: { id: 'operacional', username: 'operacional', display_name: 'Admin operacional' },
  };
  const fetcher = vi.fn(async (input: string) => {
    if (input.endsWith('/lacoste/snapshot')) return Response.json({ collections: {} });
    if (input.endsWith('/lacoste/project-types')) return Response.json({ revision: 1, types: [] });
    if (input.endsWith('/lacoste/customers')) return Response.json({ revision: 1, customers: [] });
    if (input.endsWith('/routing/settings')) return Response.json({
      revision: 1, poles: [], operations: [], templates: [],
      rules: { piece: { mdf: [] }, assembly_single: [] },
    });
    return Response.json(identity);
  });
  vi.stubGlobal('fetch', fetcher);
  const user = userEvent.setup();
  render(<ThemeProvider><LacosteWorkspace identity={identity} onLogout={vi.fn()} /></ThemeProvider>);
  const sidebar = within(screen.getByRole('complementary'));
  expect(sidebar.getByRole('link', { name: 'Definições', current: 'page' })).toBeVisible();
  expect(sidebar.queryByRole('link', { name: 'Administração' })).not.toBeInTheDocument();
  expect(await screen.findByRole('button', { name: 'Novo tipo' })).toBeVisible();
  const data = sidebar.getByRole('button', { name: 'Dados' });
  expect(data).toHaveAttribute('aria-disabled', 'true');
  await user.click(data);
  expect(document.querySelector('dialog[open]')).toBeNull();
  window.location.hash = '#administracao';
  expect(await screen.findByRole('heading', { name: 'Acesso reservado' })).toBeVisible();
  expect(fetcher.mock.calls.some(([url]) => url.includes('/admin/') || url.includes('/backup/'))).toBe(false);
  window.location.hash = '#lojas';
  expect(await screen.findAllByRole('button', { name: /Novo projeto/ })).not.toHaveLength(0);
});

it('move os atalhos de Projetos, Fabrico e Biblioteca para submenus no menu lateral', async () => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({
    collections: { lojas: [], artigos: [], picagens: [], envios: [] },
  })));
  const user = userEvent.setup();
  render(<ThemeProvider><LacosteWorkspace
    identity={{ can_write_articles: true, is_superadmin: true, user: { id: 'admin', username: 'admin', display_name: 'Admin' } }}
    onLogout={vi.fn()}
  /></ThemeProvider>);

  expect(screen.queryByRole('link', { name: 'Zonas e documentação' })).not.toBeInTheDocument();
  const topBar = within(screen.getByRole('banner'));
  expect(topBar.getByRole('heading', { name: 'Projetos / encomendas', level: 2 })).toHaveClass('top-page-title');
  const projectsBar = (await screen.findAllByRole('button', { name: '+ Novo projeto' }))[0].closest('.bar');
  expect(projectsBar).not.toBeNull();
  expect(within(projectsBar as HTMLElement).getByRole('tab', { name: /Em curso/ })).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Expandir navegação' }));

  const sidebar = within(screen.getByRole('complementary'));
  expect(sidebar.queryByRole('link', { name: 'Zonas' })).not.toBeInTheDocument();
  await user.click(sidebar.getByRole('link', { name: 'Projetos' }));
  expect(sidebar.queryByRole('link', { name: 'Zonas' })).not.toBeInTheDocument();

  await user.click(sidebar.getByRole('button', { name: 'Expandir submenus de Projetos' }));
  expect(sidebar.getByRole('link', { name: 'Zonas' })).toBeVisible();
  expect(sidebar.getByRole('link', { name: 'Documentação' })).toBeVisible();

  await user.click(sidebar.getByRole('link', { name: 'Zonas' }));
  expect(await screen.findByRole('heading', { name: 'Zonas', level: 2 })).toBeVisible();
  expect(sidebar.getByRole('link', { name: 'Zonas', current: 'page' })).toBeVisible();

  await user.click(sidebar.getByRole('button', { name: 'Expandir submenus de Fabrico' }));
  expect(sidebar.getByRole('link', { name: 'Ocorrências' })).toBeVisible();
  expect(sidebar.getByRole('link', { name: 'Tarefas' })).toBeVisible();
  expect(sidebar.getByRole('link', { name: 'Retrabalho' })).toBeVisible();

  await user.click(sidebar.getByRole('link', { name: 'Retrabalho' }));
  expect(await screen.findByRole('heading', { name: 'Retrabalho', level: 2 })).toBeVisible();
  expect(sidebar.getByRole('link', { name: 'Retrabalho', current: 'page' })).toBeVisible();

  await user.click(sidebar.getByRole('button', { name: 'Expandir submenus de Biblioteca de artigos' }));
  expect(sidebar.getByRole('link', { name: 'BOM e Revisões' })).toBeVisible();
  expect(sidebar.getByRole('link', { name: 'Assistente de Importação' })).toBeVisible();

  await user.click(sidebar.getByRole('link', { name: 'Assistente de Importação' }));
  expect(await screen.findByRole('heading', { name: 'Assistente de importação', level: 2 })).toBeVisible();

  await user.click(sidebar.getByRole('button', { name: 'Expandir submenus de Produção' }));
  expect(sidebar.getByRole('link', { name: 'Libertação' })).toBeVisible();
  expect(sidebar.getByRole('link', { name: 'Prioridades' })).toBeVisible();
  expect(sidebar.getByRole('link', { name: 'Lotes' })).toBeVisible();

  await user.click(sidebar.getByRole('link', { name: 'Lotes' }));
  expect(await screen.findByRole('heading', { name: 'Lotes', level: 2 })).toBeVisible();
  expect(sidebar.getByRole('link', { name: 'Lotes', current: 'page' })).toBeVisible();
});

it('oculta no menu lateral os módulos e secções sem permissão para o perfil', async () => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ projects: [], awaiting_scope: false })));
  render(<ThemeProvider><LacosteWorkspace
    identity={{
      can_write_articles: false,
      is_superadmin: false,
      profile_actions: [],
      scoped_actions: ['fabrico.read', 'marks.record'],
      user: { id: 'op1', username: 'op1', display_name: 'Operador Corte' },
    }}
    onLogout={vi.fn()}
  /></ThemeProvider>);

  const sidebar = within(screen.getByRole('complementary'));
  expect(sidebar.getByRole('link', { name: 'Fabrico' })).toBeVisible();
  expect(sidebar.queryByRole('link', { name: 'Projetos' })).not.toBeInTheDocument();
  expect(sidebar.queryByRole('link', { name: 'Biblioteca de artigos' })).not.toBeInTheDocument();
  expect(sidebar.queryByRole('link', { name: 'Produção' })).not.toBeInTheDocument();
  expect(sidebar.queryByRole('link', { name: 'Logística' })).not.toBeInTheDocument();
  expect(sidebar.queryByRole('link', { name: 'Definições' })).not.toBeInTheDocument();
  expect(sidebar.queryByRole('link', { name: 'Administração' })).not.toBeInTheDocument();
  expect(await screen.findByText('Sem trabalho disponível no âmbito atribuído')).toBeVisible();
});

it('mantém os separadores Em curso e Enviados funcionais com profile_actions ativo', async () => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({
    collections: {
      lojas: [{ id: 'p1', data: { nome: 'Projeto Ativo Teste', estado: 'Em preparação', itens: [] } }],
      artigos: [], picagens: [], envios: [],
    },
    customers: [],
    project_types: [],
  })));
  const user = userEvent.setup();
  render(<ThemeProvider><LacosteWorkspace
    identity={{
      can_write_articles: true,
      is_superadmin: true,
      profile_actions: ['work.read', 'projects.edit', 'fabrico.read', 'library.read', 'production.read'],
      user: { id: 'sa', username: 'sa', display_name: 'Superadmin' },
    }}
    onLogout={vi.fn()}
  /></ThemeProvider>);

  const enviados = await screen.findByRole('tab', { name: /Enviados/ });
  await user.click(enviados);
  expect(await screen.findByRole('heading', { name: 'Ainda não há projetos enviados' })).toBeVisible();
});
