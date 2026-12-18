import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';

import { ThemeProvider } from '../app/theme';
import { LacosteWorkspace } from './LacosteWorkspace';

afterEach(() => {
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

it('gere clientes em Definições, filtra a Biblioteca por cliente e organiza zonas de um projeto', async () => {
  window.history.replaceState(null, '', '/#definicoes/clientes');
  vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);

  let customers = [
    { id: 'cli-alpha', name: 'Cliente Alpha', active: true },
  ];
  let customerRevision = 1;
  let generalArticle: Record<string, unknown> = {
    id: 'art-geral', ref: 'GER-01', nome: 'Mesa Geral', customerId: '', codigos: [],
  };
  let projectData: Record<string, unknown> = {
    id: 'proj-1',
    nome: 'Hotel Sintético',
    estado: 'Em preparação',
    customerId: 'cli-alpha',
    projectTypeId: 'hotelaria',
    zonas: [{ id: 'z-p1', nome: 'Piso 1', parentId: '' }],
    itens: [
      { uid: 'it-1', artigoId: 'art-alpha', qtd: 2, zonaId: 'z-p1', obs: '' },
      { uid: 'it-2', artigoId: 'art-geral', qtd: 4, zonaId: '', obs: '' },
    ],
  };

  vi.stubGlobal('fetch', vi.fn(async (input: string, init?: RequestInit) => {
    const url = String(input);
    if (url.endsWith('/auth/csrf')) return Response.json({ csrf_token: 'csrf-token' });
    if (url.endsWith('/routing/settings')) {
      return Response.json({
        revision: 1, poles: [], operations: [], templates: [],
        rules: { piece: { mdf: [] }, assembly_single: [] },
      });
    }
    if (url.endsWith('/lacoste/project-types')) {
      return Response.json({ revision: 1, types: [{ id: 'hotelaria', name: 'Hotelaria', active: true }] });
    }
    if (url.endsWith('/lacoste/customers')) {
      if (init?.method === 'PUT') {
        const body = JSON.parse(String(init.body)) as { revision: number; customers: typeof customers };
        customers = body.customers;
        customerRevision += 1;
      }
      return Response.json({ revision: customerRevision, customers });
    }
    if (url.endsWith('/lacoste/docs/lojas/proj-1') && init?.method === 'PUT') {
      projectData = { ...projectData, ...(JSON.parse(String(init.body)) as Record<string, unknown>) };
      return new Response(null, { status: 204 });
    }
    if (url.endsWith('/lacoste/docs/artigos/art-geral') && init?.method === 'PUT') {
      generalArticle = { ...generalArticle, ...(JSON.parse(String(init.body)) as Record<string, unknown>) };
      return new Response(null, { status: 204 });
    }
    if (url.endsWith('/lacoste/snapshot')) {
      return Response.json({
        project_types: [{ id: 'hotelaria', name: 'Hotelaria', active: true }],
        customers,
        collections: {
          artigos: [
            {
              id: 'art-alpha',
              data: { id: 'art-alpha', ref: 'ALP-01', nome: 'Balcão Alpha', customerId: 'cli-alpha', codigos: [] },
            },
            {
              id: 'art-geral',
              data: generalArticle,
            },
          ],
          lojas: [{ id: 'proj-1', data: projectData }],
          picagens: [],
          envios: [],
        },
      });
    }
    return Response.json({});
  }));

  const user = userEvent.setup();
  render(<ThemeProvider><LacosteWorkspace
    identity={{
      can_write_articles: true,
      is_superadmin: true,
      user: { id: 'admin', username: 'admin', display_name: 'Admin' },
    }}
    onLogout={vi.fn()}
  /></ThemeProvider>);

  // 1. Definições -> Clientes: adicionar novo cliente e guardar.
  await screen.findByDisplayValue('Cliente Alpha');
  await user.click(screen.getByRole('button', { name: 'Novo cliente' }));
  const nameInputs = screen.getAllByLabelText('Nome do cliente');
  await user.type(nameInputs[nameInputs.length - 1], 'Cliente Beta');
  await user.click(screen.getByRole('button', { name: 'Guardar clientes' }));
  expect(await screen.findByText('Clientes guardados.')).toBeVisible();
  expect(customers.map(c => c.name)).toEqual(['Cliente Alpha', 'Cliente Beta']);

  // 2. Biblioteca de artigos: dropdowns Cliente, Zona e Categoria, vista Lista e atribuição em massa.
  window.location.hash = '#biblioteca';
  expect(await screen.findByText('ALP-01')).toBeVisible();
  expect(screen.getByText('GER-01')).toBeVisible();
  await user.selectOptions(screen.getByRole('combobox', { name: 'Filtrar por cliente' }), 'cli-alpha');
  expect(screen.getByText('ALP-01')).toBeVisible();
  expect(screen.queryByText('GER-01')).not.toBeInTheDocument();
  await user.selectOptions(screen.getByRole('combobox', { name: 'Filtrar por zona' }), 'proj-1~z-p1');
  expect(screen.getByText('ALP-01')).toBeVisible();
  await user.selectOptions(screen.getByRole('combobox', { name: 'Filtrar por zona' }), '');
  await user.selectOptions(screen.getByRole('combobox', { name: 'Filtrar por cliente' }), '!sem-cliente');
  expect(screen.getByText('GER-01')).toBeVisible();
  expect(screen.queryByText('ALP-01')).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Lista' }));
  await user.click(screen.getByRole('checkbox', { name: 'Selecionar GER-01' }));
  await user.selectOptions(screen.getByRole('combobox', { name: 'Cliente a atribuir' }), 'cli-alpha');
  await user.click(screen.getByRole('button', { name: 'Atribuir cliente' }));
  await waitFor(() => expect(generalArticle.customerId).toBe('cli-alpha'));
  await user.selectOptions(screen.getByRole('combobox', { name: 'Filtrar por cliente' }), 'cli-alpha');
  expect(await screen.findByText('GER-01')).toBeVisible();

  // 3. Projetos -> Zonas: criar subzona "Receção" dentro de "Piso 1" e guardar.
  window.location.hash = '#lojas/zonas';
  expect(await screen.findByDisplayValue('Piso 1')).toBeVisible();
  await user.type(screen.getByLabelText('Nome da nova zona'), 'Receção');
  await user.selectOptions(screen.getByLabelText('Zona pai da nova zona'), 'z-p1');
  await user.click(screen.getByRole('button', { name: '+ Adicionar zona' }));
  await user.click(screen.getByRole('button', { name: 'Guardar zonas' }));
  expect(await screen.findByText('Zonas guardadas.')).toBeVisible();
  await waitFor(() => {
    expect((projectData.zonas as { nome: string }[]).map(z => z.nome)).toEqual(['Piso 1', 'Receção']);
  });

  // 4. Ficha do projeto: mostra Cliente e filtra artigos por Zona.
  window.location.hash = '#loja-proj-1';
  expect(await screen.findByRole('heading', { name: 'Hotel Sintético' })).toBeVisible();
  expect(screen.getByText('ALP-01')).toBeVisible();
  expect(screen.getByText('GER-01')).toBeVisible();
  const zoneFilter = screen.getByRole('combobox', { name: 'Filtrar por zona' });
  await user.selectOptions(zoneFilter, 'z-p1');
  expect(screen.getByText('ALP-01')).toBeVisible();
  expect(screen.queryByText('GER-01')).not.toBeInTheDocument();

  // 5. Projetos: mostra Cliente na tabela de projetos.
  window.location.hash = '#lojas';
  await screen.findByRole('heading', { name: 'Projetos / encomendas', level: 2 });
  const table = within(await screen.findByRole('table'));
  expect(await table.findByText('Cliente Alpha')).toBeVisible();
});
