import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';

import { RevisionsPage } from './RevisionsPage';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function installApi(withBom = false, template = false) {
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
    if (path === '/api/v1/articles') return Response.json(withBom ? [article,
      { ...article, id: 'article-2', project_id: 'P1', name: 'Outro artigo' }] : [article]);
    if (path.endsWith('/revisions') && !init?.method) return Response.json(revisions);
    if (path.endsWith('/bom') && init?.method === 'PUT') {
      if (template) return Response.json({
        ...JSON.parse(String(init.body)), version: 1, branches: {}, template: false,
      });
      return Response.json({ error: { message: 'Conflito de versão' } }, { status: 409 });
    }
    if (path.endsWith('/bom')) return Response.json({ version: 0, branches: {}, template, lines: template ? [
      { id: 'template-back', name: 'Costa existente', parent_id: null, child_revision_id: null, quantity: 1,
        kind: 'part', reference: 'SIM-C-01', material: 'MDF', finish: '' },
    ] : withBom ? [
      { id: 'a', name: 'Corpo', parent_id: null, child_revision_id: null, quantity: 1,
        kind: 'assembly', reference: '', material: '', finish: '' },
      { id: 'b', name: 'Costa', parent_id: 'a', child_revision_id: null, quantity: 1,
        kind: 'part', reference: 'SIM-C', material: '', finish: '' },
    ] : [] });
    if (path.startsWith('/api/v1/articles/article-1/revisions/revision-1/approve?bom_version=0') && init?.method === 'POST') {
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
  expect(await screen.findByText(/1 na lista de corte · 1 desenho/)).toBeVisible();
  await user.click(screen.getByText(/1 na lista de corte · 1 desenho/));
  expect(screen.getByText('COSTA-12 · 1 un.')).toBeVisible();
  expect(screen.getByRole('link', { name: 'Desenho sintético' })).toHaveAttribute(
    'href', '/api/v1/articles/article-1/revisions/revision-1/documents/desenho',
  );
  await user.type(screen.getByRole('textbox', { name: 'Nova revisão' }), 'R1');
  await user.click(screen.getByRole('button', { name: 'Criar rascunho' }));
  await waitFor(() => expect(within(screen.getByRole('combobox', { name: 'Histórico' }))
    .getByRole('option', { name: 'R1 · Rascunho' })).toBeInTheDocument());
  expect(refresh).toHaveBeenCalledTimes(2);
  expect(fetchMock.mock.calls.some(([path, init]) => path.includes('/approve?bom_version=0') && init?.method === 'POST')).toBe(true);
});

it('permite consulta sem apresentar comandos de escrita', async () => {
  installApi();
  render(<RevisionsPage workspaceId={null} canEdit={false} canApprove={false} refresh={vi.fn()} />);
  const selector = await screen.findByRole('combobox', { name: 'Artigo' });
  fireEvent.change(selector, { target: { value: 'article-1' } });
  expect(await screen.findByText(/Consulte os dados e desenhos/)).toBeVisible();
  expect(screen.queryByRole('button', { name: /Aprovar|Criar rascunho/ })).not.toBeInTheDocument();
});

it('mantém a edição após conflito, impede aprovação e avisa ao mudar de artigo ou apagar um ramo', async () => {
  const fetchMock = installApi(true);
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
  render(<RevisionsPage workspaceId="externo-1" canEdit canApprove refresh={vi.fn()} />);
  const row = await screen.findByRole('group', { name: /Corpo.*Costa/ });
  const units = within(row).getByRole('spinbutton', { name: 'Qtd. por conjunto' });
  const save = screen.getByRole('button', { name: 'Gravar BOM' });
  fireEvent.change(screen.getByLabelText('Qtd. de móveis'), { target: { value: '3' } });
  expect(save).toBeDisabled();
  fireEvent.change(units, { target: { value: '2' } });
  expect(within(row).getByText('6')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Aprovar R0' })).toBeDisabled();
  fireEvent.click(save);
  expect(await screen.findByRole('alert')).toHaveTextContent('Conflito de versão');
  expect(units).toHaveValue(2);
  const request = fetchMock.mock.calls.find(([, init]) => init?.method === 'PUT');
  expect(JSON.parse(String(request?.[1]?.body))).toMatchObject({ version: 0, lines: [{ quantity: 1 }, { quantity: 2 }] });
  fireEvent.click(screen.getByRole('button', { name: 'Artigo seguinte' }));
  expect(confirm).toHaveBeenCalledWith(expect.stringContaining('alterações por gravar'));
  expect(units).toHaveValue(2);
  fireEvent.click(screen.getByRole('button', { name: 'Remover Corpo' }));
  expect(confirm).toHaveBeenCalledWith(expect.stringContaining('1 descendente'));
  expect(row).toBeVisible();
  confirm.mockReturnValue(true);
  fireEvent.click(screen.getByRole('button', { name: 'Remover Corpo' }));
  expect(row).not.toBeInTheDocument();
});

it('filtra homónimos, identifica o âmbito e conserva a pesquisa entre artigos', async () => {
  installApi(true);
  render(<RevisionsPage workspaceId="externo-1" canEdit canApprove refresh={vi.fn()} />);
  const search = await screen.findByLabelText('Pesquisar artigo');
  await screen.findByText('Corpo');
  fireEvent.change(search, { target: { value: 'sint-01' } });
  expect(screen.getByRole('option', { name: /Outro artigo · Projeto P1/ })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Artigo seguinte' }));
  expect(search).toHaveValue('sint-01');
  expect(screen.getByRole('button', { name: 'Artigo seguinte' })).toBeDisabled();
  fireEvent.change(search, { target: { value: 'inexistente' } });
  expect(screen.getByText('Sem resultados para esta pesquisa.')).toBeVisible();
  await screen.findByText('Corpo');
});


it('mostra o modelo 00 protegido na revisão aprovada e permite gravá-lo num novo rascunho', async () => {
  const fetchMock = installApi(false, true);
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  const user = userEvent.setup();
  render(<RevisionsPage workspaceId="externo-1" canEdit canApprove refresh={vi.fn()} />);
  expect(await screen.findByRole('heading', { name: 'BOM 00 · Por validar' })).toBeVisible();
  expect(within(screen.getByRole('group', { name: 'Artigo principal' })).getByText('Artigo sintético')).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Aprovar R0' }));
  const edit = await screen.findByRole('button', { name: 'Editar numa nova revisão' });
  const historical = screen.getByRole('group', { name: /Costa existente/ });
  expect(within(historical).queryByRole('spinbutton')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Gravar BOM' })).not.toBeInTheDocument();
  await user.click(edit);
  const code = screen.getByRole('textbox', { name: 'Nova revisão' });
  expect(code).toHaveFocus();
  await user.type(code, 'R1');
  await user.click(screen.getByRole('button', { name: 'Criar rascunho' }));
  const save = await screen.findByRole('button', { name: 'Gravar BOM' });
  expect(save).toBeEnabled();
  expect(within(screen.getByRole('group', { name: /Costa existente/ })).getByRole('spinbutton')).toHaveValue(1);
  await user.click(save);
  await waitFor(() => expect(screen.queryByRole('heading', { name: 'BOM 00 · Por validar' })).not.toBeInTheDocument());
  const request = fetchMock.mock.calls.find(([, init]) => init?.method === 'PUT');
  expect(request?.[0]).toContain('/revisions/revision-2/bom');
  expect(JSON.parse(String(request?.[1]?.body))).toMatchObject({
    version: 0, lines: [{ reference: 'SIM-C-01', quantity: 1 }],
  });
});

it('insere no fim, na raiz, dentro de um conjunto e ao nível de um componente, sem abrir diálogo', async () => {
  const fetchMock = installApi(true);
  const user = userEvent.setup();
  render(<RevisionsPage workspaceId="externo-1" canEdit canApprove refresh={vi.fn()} />);
  const root = await screen.findByRole('group', { name: 'Artigo principal' });
  expect(screen.queryByLabelText('Adicionar a')).not.toBeInTheDocument();

  async function fill(name: string, type: string) {
    const row = screen.getByRole('form', { name: 'Nova linha · ' + type });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    const confirm = within(row).getByRole('button', { name: 'Confirmar nova linha' });
    expect(confirm).toBeDisabled();
    await user.type(within(row).getByRole('textbox', { name: 'Designação' }), name);
    expect(screen.getByRole('button', { name: 'Gravar BOM' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Aprovar R0' })).toBeDisabled();
    await user.click(confirm);
  }

  await user.click(screen.getByRole('button', { name: 'Adicionar Ferragem' }));
  await fill('Parafuso novo', 'Ferragem');
  expect(screen.getByRole('group', { name: '2. Parafuso novo' })).toBeVisible();

  await user.click(within(root).getByRole('button', { name: 'Adicionar na raiz' }));
  let types = screen.getByRole('group', { name: 'Tipo da nova linha' });
  await user.click(within(types).getByRole('button', { name: 'Conjunto' }));
  await fill('Base', 'Conjunto');
  expect(screen.getByRole('group', { name: '1. Base' })).toBeVisible();

  await user.click(screen.getByRole('button', { name: 'Recolher Corpo' }));
  await user.click(screen.getByRole('button', { name: 'Adicionar abaixo de Corpo' }));
  types = screen.getByRole('group', { name: 'Tipo da nova linha' });
  await user.click(within(types).getByRole('button', { name: 'Componente' }));
  await fill('Travessa', 'Componente');
  expect(screen.getByRole('group', { name: '2. Corpo › 1. Travessa' })).toBeVisible();

  await user.click(screen.getByRole('button', { name: 'Adicionar abaixo de Costa' }));
  types = screen.getByRole('group', { name: 'Tipo da nova linha' });
  await user.click(within(types).getByRole('button', { name: 'Ferragem' }));
  const canceled = screen.getByRole('form', { name: 'Nova linha · Ferragem' });
  await user.type(within(canceled).getByRole('textbox', { name: 'Designação' }), 'Por cancelar');
  await user.click(within(canceled).getByRole('button', { name: 'Cancelar nova linha' }));
  expect(canceled).not.toBeInTheDocument();
  expect(screen.queryByText('Por cancelar')).not.toBeInTheDocument();

  await user.click(screen.getByRole('button', { name: 'Adicionar abaixo de Costa' }));
  types = screen.getByRole('group', { name: 'Tipo da nova linha' });
  await user.click(within(types).getByRole('button', { name: 'Ferragem' }));
  await fill('Parafuso da Costa', 'Ferragem');
  expect(screen.getByRole('group', { name: '2. Corpo › 3. Parafuso da Costa' })).toBeVisible();

  await user.click(screen.getByRole('button', { name: 'Gravar BOM' }));
  await screen.findByRole('alert');
  const request = fetchMock.mock.calls.find(([, init]) => init?.method === 'PUT');
  expect(JSON.parse(String(request?.[1]?.body)).lines.map(
    ({ name, parent_id }: { name: string; parent_id: string | null }) => [name, parent_id],
  )).toEqual([
    ['Base', null], ['Corpo', null], ['Travessa', 'a'], ['Costa', 'a'], ['Parafuso da Costa', 'a'], ['Parafuso novo', null],
  ]);
});
