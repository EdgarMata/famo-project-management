import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { SystemStatusPanel } from '../components/SystemStatusPanel';

describe('SystemStatusPanel e cliente API', () => {
  it('apresenta PostgreSQL operacional quando /ready devolve database=ok', async () => {
    const mockFetch: typeof fetch = vi.fn(async (input: RequestInfo | URL) => {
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
            checks: { application: 'ok', configuration: 'ok', database: 'ok' },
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

    render(<SystemStatusPanel apiOptions={{ fetchImpl: mockFetch }} />);

    const backendCard = screen.getByRole('article', { name: 'Backend API' });
    await waitFor(() => {
      expect(within(backendCard).getByText('Operacional')).toBeInTheDocument();
    });

    const dbCard = screen.getByRole('article', { name: 'Base de dados' });
    expect(within(dbCard).getByText('Operacional')).toBeInTheDocument();
    expect(within(dbCard).getByText('ok')).toBeInTheDocument();
  });

  it('distingue HTTP 503 estruturado de /ready (BD indisponível) de backend desligado', async () => {
    const mockFetch: typeof fetch = vi.fn(async (input: RequestInfo | URL) => {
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
            status: 'not_ready',
            checks: {
              application: 'ok',
              configuration: 'ok',
              database: 'unavailable',
            },
          }),
          { status: 503, headers: { 'Content-Type': 'application/json' } },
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

    render(<SystemStatusPanel apiOptions={{ fetchImpl: mockFetch }} />);

    const backendCard = screen.getByRole('article', { name: 'Backend API' });
    await waitFor(() => {
      expect(
        within(backendCard).getByText('Operacional (degradado)'),
      ).toBeInTheDocument();
    });
    expect(within(backendCard).getByText('not_ready')).toBeInTheDocument();
    expect(within(backendCard).queryByText('Indisponível')).not.toBeInTheDocument();

    const dbCard = screen.getByRole('article', { name: 'Base de dados' });
    expect(within(dbCard).getByText('Indisponível')).toBeInTheDocument();
    expect(within(dbCard).getByText('unavailable')).toBeInTheDocument();
  });

  it('apresenta resposta válida do backend e indica base de dados como Não configurada', async () => {
    const mockFetch: typeof fetch = vi.fn(async (input: RequestInfo | URL) => {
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
            checks: {
              application: 'ok',
              configuration: 'ok',
              database: 'not_configured',
            },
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

    render(<SystemStatusPanel apiOptions={{ fetchImpl: mockFetch }} />);

    const backendCard = screen.getByRole('article', { name: 'Backend API' });
    await waitFor(() => {
      expect(within(backendCard).getByText('Operacional')).toBeInTheDocument();
    });
    expect(within(backendCard).getByText('v0.1.0')).toBeInTheDocument();
    expect(within(backendCard).getByText('ready')).toBeInTheDocument();

    const dbCard = screen.getByRole('article', { name: 'Base de dados' });
    expect(within(dbCard).getByText('Não configurada')).toBeInTheDocument();
    expect(within(dbCard).getByText('not_configured')).toBeInTheDocument();
    expect(within(dbCard).queryByText('Operacional')).not.toBeInTheDocument();
  });

  it('trata backend indisponível sem quebrar a interface e mostra BD como Indeterminada', async () => {
    const mockFetch: typeof fetch = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    });

    render(<SystemStatusPanel apiOptions={{ fetchImpl: mockFetch }} />);

    const backendCard = screen.getByRole('article', { name: 'Backend API' });
    await waitFor(() => {
      expect(within(backendCard).getByRole('alert')).toHaveTextContent(
        /Não foi possível estabelecer ligação ao serviço backend/i,
      );
    });
    expect(within(backendCard).getAllByText('Indisponível').length).toBeGreaterThan(0);

    const dbCard = screen.getByRole('article', { name: 'Base de dados' });
    expect(within(dbCard).getByText('Indeterminada')).toBeInTheDocument();
  });

  it('trata erros HTTP devolvidos pelo backend', async () => {
    const mockFetch: typeof fetch = vi.fn(async () => {
      return new Response(
        JSON.stringify({
          error: {
            code: 'internal_server_error',
            message: 'Ocorreu um erro interno inesperado.',
            correlation_id: 'cid-500',
          },
        }),
        { status: 500, headers: { 'Content-Type': 'application/json' } },
      );
    });

    render(<SystemStatusPanel apiOptions={{ fetchImpl: mockFetch }} />);

    const backendCard = screen.getByRole('article', { name: 'Backend API' });
    await waitFor(() => {
      expect(within(backendCard).getByRole('alert')).toHaveTextContent(
        /Erro HTTP 500/i,
      );
    });
    expect(within(backendCard).getAllByText('Erro HTTP').length).toBeGreaterThan(0);
  });

  it('trata timeout na comunicação com o backend', async () => {
    const mockFetch: typeof fetch = vi.fn(
      (_input: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            const abortError = new Error('The operation was aborted.');
            abortError.name = 'AbortError';
            reject(abortError);
          });
        }),
    );

    render(
      <SystemStatusPanel apiOptions={{ fetchImpl: mockFetch, timeoutMs: 25 }} />,
    );

    const backendCard = screen.getByRole('article', { name: 'Backend API' });
    await waitFor(() => {
      expect(within(backendCard).getByRole('alert')).toHaveTextContent(
        /Tempo limite excedido/i,
      );
    });
    expect(within(backendCard).getAllByText('Timeout').length).toBeGreaterThan(0);
  });

  it('trata resposta JSON inválida e permite atualização manual', async () => {
    const user = userEvent.setup();
    let callCount = 0;
    const mockFetch: typeof fetch = vi.fn(async () => {
      callCount += 1;
      return new Response(JSON.stringify({ unexpected: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    render(<SystemStatusPanel apiOptions={{ fetchImpl: mockFetch }} />);

    const backendCard = screen.getByRole('article', { name: 'Backend API' });
    await waitFor(() => {
      expect(within(backendCard).getByRole('alert')).toHaveTextContent(
        /não respeita o contrato esperado/i,
      );
    });
    expect(callCount).toBe(3);

    await user.click(screen.getByRole('button', { name: /Atualizar estado/i }));
    await waitFor(() => {
      expect(callCount).toBe(6);
    });
  });
});
