import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';

import { RevisionsPage } from './RevisionsPage';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function installApi() {
  const article = {
    id: 'article-1', workspace_id: 'externo-1', reference: 'SINT-01', name: 'Artigo sintético',
    project_id: null, category: '', description: '', thumbnail: null, component_count: 1, search_terms: [],
  };
  const original: {
    id: string; article_id: string; revision_code: string; status: string; supersedes_id: string | null;
    created_by: string; created_at: string; approved_by: string | null; approved_at: string | null;
    snapshot: object | null;
  } = {
    id: 'revision-1', article_id: article.id, revision_code: 'R0', status: 'draft',
    supersedes_id: null, created_by: 'tecnico', created_at: '2026-01-01T10:00:00Z',
    approved_by: null, approved_at: null, snapshot: null,
  };
  let revisions = [original];
  const fetchMock = vi.fn(async (path: string, init?: RequestInit) => {
    if (path === '/api/v1/auth/csrf') return Response.json({ csrf_token: 'csrf-sintetico' });
    if (path === '/api/v1/articles') return Response.json([article]);
    if (path.endsWith('/revisions') && !init?.method) return Response.json(revisions);
    if (path.endsWith('/approve') && init?.method === 'POST') {
      revisions = revisions.map(row => ({
        ...row, status: 'approved', approved_by: 'tecnico', approved_at: '2026-01-02T10:00:00Z',
        snapshot: {
          article: { components: [{ id: 'costa', code: 'COSTA-12', quantity: 1 }],
            documents: [{ id: 'desenho', name: 'Desenho sintético' }] },
          workspace: {},
        },
      }));
      return Response.json(revisions[0]);
    }
    if (path.endsWith('/revisions') && init?.method === 'POST') {
      const { revision_code } = JSON.parse(String(init.body)) as { revision_code: string };
      const next = {
        ...original, id: 'revision-2', revision_code, supersedes_id: original.id,
      };
      revisions = [...revisions, next];
      return Response.json(next, { status: 201 });
    }
    throw new Error('Pedido inesperado: ' + path);
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

it('aprova a revisão, consulta o desenho histórico e cria novo rascunho', async () => {
  const fetchMock = installApi();
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  const refresh = vi.fn();
  const user = userEvent.setup();
  render(<RevisionsPage workspaceId="externo-1" canEdit canApprove refresh={refresh} />);

  await user.click(await screen.findByRole('button', { name: 'Aprovar R0' }));
  expect(await screen.findByText(/1 componentes · 1 desenhos/)).toBeVisible();
  expect(screen.getByText('COSTA-12 · 1 un.')).toBeVisible();
  expect(screen.getByRole('link', { name: 'Desenho sintético' })).toHaveAttribute(
    'href', '/api/v1/articles/article-1/revisions/revision-1/documents/desenho',
  );
  await user.type(screen.getByRole('textbox', { name: 'Nova revisão' }), 'R1');
  await user.click(screen.getByRole('button', { name: 'Criar rascunho' }));
  await waitFor(() => expect(within(screen.getByRole('combobox', { name: 'Histórico' }))
    .getByRole('option', { name: 'R1 · Rascunho' })).toBeInTheDocument());
  expect(refresh).toHaveBeenCalledTimes(2);
  expect(fetchMock.mock.calls.some(([path, init]) => path.endsWith('/approve') && init?.method === 'POST')).toBe(true);
});

it('permite consulta sem apresentar comandos de escrita', async () => {
  installApi();
  render(<RevisionsPage workspaceId={null} canEdit={false} canApprove={false} refresh={vi.fn()} />);
  const selector = await screen.findByRole('combobox', { name: 'Artigo' });
  fireEvent.change(selector, { target: { value: 'article-1' } });
  expect(await screen.findByText(/Edite os dados e desenhos/)).toBeVisible();
  expect(screen.queryByRole('button', { name: /Aprovar|Criar rascunho/ })).not.toBeInTheDocument();
});
