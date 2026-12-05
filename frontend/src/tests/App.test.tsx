import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { App } from '../app/App';
import { THEME_STORAGE_KEY } from '../app/theme';

function createHealthyFetchMock(): typeof fetch {
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.endsWith('/health')) {
      return new Response(JSON.stringify({ status: 'ok' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (url.endsWith('/ready')) {
      return new Response(
        JSON.stringify({
          status: 'ready',
          checks: { application: 'ok', configuration: 'ok' },
          pending_integrations: { database: 'not_configured' },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    return new Response(
      JSON.stringify({
        name: 'FAMO — Gestão de Projetos',
        version: '0.1.0',
        status: 'ok',
        environment: 'development',
        api_prefix: '/api/v1',
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  });
}

async function waitForInitialStatusLoad(): Promise<void> {
  const backendCard = screen.getByRole('article', { name: 'Backend API' });
  await waitFor(() => {
    expect(within(backendCard).getByText('Operacional')).toBeInTheDocument();
  });
}

describe('App Shell, identificação, navegação e temas', () => {
  it('renderiza a página inicial com título, versão e painel de estado', async () => {
    render(<App apiOptions={{ fetchImpl: createHealthyFetchMock() }} />);
    await waitForInitialStatusLoad();

    expect(
      screen.getByRole('heading', { level: 1, name: 'Gestão de Projetos' }),
    ).toBeInTheDocument();
    expect(screen.getByText(/MVP alvo: v0\.1\.0/i)).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 2, name: 'Estado do sistema' }),
    ).toBeInTheDocument();
  });

  it('apresenta corretamente a identificação da aplicação no cabeçalho e rodapé', async () => {
    render(<App apiOptions={{ fetchImpl: createHealthyFetchMock() }} />);
    await waitForInitialStatusLoad();

    expect(screen.getByLabelText('FAMO')).toHaveTextContent('FAMO');
    const footer = screen.getByRole('contentinfo');
    expect(
      within(footer).getByText(/FAMO — Aplicação interna de gestão de projetos/i),
    ).toBeInTheDocument();
    expect(within(footer).getByText(/Ambiente: development/i)).toBeInTheDocument();
  });

  it('apresenta navegação principal com Visão geral ativa e módulos indisponíveis desativados', async () => {
    render(<App apiOptions={{ fetchImpl: createHealthyFetchMock() }} />);
    await waitForInitialStatusLoad();

    const nav = screen.getByRole('navigation', { name: 'Navegação principal' });
    const overviewButton = within(nav).getByRole('button', { name: 'Visão geral' });
    expect(overviewButton).toHaveAttribute('aria-current', 'page');
    expect(overviewButton).toBeEnabled();

    for (const moduleName of ['Projetos', 'Biblioteca', 'Fabrico', 'Produção']) {
      const btn = within(nav).getByRole('button', {
        name: new RegExp(moduleName, 'i'),
      });
      expect(btn).toBeDisabled();
      expect(btn).toHaveAttribute('aria-disabled', 'true');
      expect(btn).toHaveTextContent('Em preparação');
    }
  });

  it('permite alternar entre tema claro e tema escuro', async () => {
    const user = userEvent.setup();
    render(<App apiOptions={{ fetchImpl: createHealthyFetchMock() }} />);
    await waitForInitialStatusLoad();

    expect(document.documentElement.dataset.theme).toBe('light');

    const toggleToDark = screen.getByRole('button', {
      name: /Alternar para tema escuro/i,
    });
    await user.click(toggleToDark);

    expect(document.documentElement.dataset.theme).toBe('dark');

    const toggleToLight = screen.getByRole('button', {
      name: /Alternar para tema claro/i,
    });
    await user.click(toggleToLight);

    expect(document.documentElement.dataset.theme).toBe('light');
  });

  it('persiste e restaura a preferência de tema em localStorage', async () => {
    const user = userEvent.setup();
    const { unmount } = render(
      <App apiOptions={{ fetchImpl: createHealthyFetchMock() }} />,
    );
    await waitForInitialStatusLoad();

    await user.click(
      screen.getByRole('button', { name: /Alternar para tema escuro/i }),
    );
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');

    unmount();

    render(<App apiOptions={{ fetchImpl: createHealthyFetchMock() }} />);
    await waitForInitialStatusLoad();

    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(
      screen.getByRole('button', { name: /Alternar para tema claro/i }),
    ).toHaveAttribute('aria-pressed', 'true');
  });
});
