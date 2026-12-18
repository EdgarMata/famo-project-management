import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';

import { ThemeProvider } from '../app/theme';
import { LacosteWorkspace } from './LacosteWorkspace';

afterEach(() => {
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

function buildSnapshot(savedCorte = false, sentQty = 0) {
  return {
    collections: {
      artigos: [{
        id: 'art-1',
        data: {
          id: 'art-1',
          ref: 'REF-SYN-01',
          nome: 'Móvel sintético',
          codigos: [{
            uid: 'c1',
            peca: 'PECA-01',
            obs: 'Tampo',
            placa: 'MDF',
            qtd: 1,
            processo: ['corte', 'orlagem'],
          }],
          processoArtigo: ['embalagem'],
        },
      }],
      lojas: [{
        id: 'proj-1',
        data: {
          id: 'proj-1',
          nome: 'Projeto Sintético',
          estado: 'Em produção',
          itens: [{ uid: 'it-1', artigoId: 'art-1', qtd: 2 }],
        },
      }],
      picagens: savedCorte ? [{
        id: 'proj-1~it-1~corte',
        data: {
          lojaId: 'proj-1',
          itemUid: 'it-1',
          artigoId: 'art-1',
          setor: 'corte',
          comps: { c1: { em: '2026-12-18T10:00:00Z', por: 'admin' } },
          atualizadoEm: 'v1',
        },
      }] : [],
      envios: sentQty > 0 ? [{
        id: 'env-1',
        data: {
          lojaId: 'proj-1',
          itemUid: 'it-1',
          artigoId: 'art-1',
          ref: 'REF-SYN-01',
          loja: 'Projeto Sintético',
          qtd: sentQty,
          destino: 'Polo 1',
          em: '2026-12-18T11:00:00Z',
          por: 'admin',
        },
      }] : [],
    },
    project_poles: { 'proj-1': 'polo2' },
    operation_poles: {},
    routing: {
      revision: 1,
      poles: [{ id: 'polo1', name: 'Polo 1', active: true }, { id: 'polo2', name: 'Polo 2', active: true }],
      operations: [
        { id: 'corte', name: 'Corte', short: 'COR', active: true, poles: ['polo2'] },
        { id: 'orlagem', name: 'Orlagem', short: 'ORL', active: true, poles: ['polo2'] },
        { id: 'embalagem', name: 'Embalagem', short: 'EMB', active: true, poles: ['polo1', 'polo2'] },
      ],
      templates: [],
      rules: { piece: { mdf: [] }, assembly_single: [] },
    },
  };
}

it('marca vistos diretamente na janela do artigo, seleciona todos e grava pela API auditada sem abrir Gerir picagens', async () => {
  window.history.replaceState(null, '', '/#fabrico');
  vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);

  const savedBySector: Record<string, string[]> = { corte: ['c1'], orlagem: [], embalagem: [] };
  const postedMarks: { sector: string; body: Record<string, unknown> }[] = [];

  vi.stubGlobal('fetch', vi.fn(async (input: string, init?: RequestInit) => {
    const url = String(input);
    if (url.endsWith('/auth/csrf')) return Response.json({ csrf_token: 'csrf-token' });
    if (url.endsWith('/lacoste/snapshot')) return Response.json(buildSnapshot(true));
    if (url.endsWith('/pilot/projects/proj-1/items/it-1/marks')) {
      return Response.json([
        {
          sector: 'corte', sector_label: 'Corte', pole: 'polo2', pole_label: 'Polo 2',
          eligible_poles: [{ id: 'polo2', name: 'Polo 2' }],
          components: [{ id: 'c1', name: 'PECA-01' }],
          completed: savedBySector.corte, version: 'v1',
          can_export: true, can_record: true, can_record_all: true,
          can_correct: true, can_annul_all: true, can_flag: true,
          flagged: false, flag_reason: null,
        },
        {
          sector: 'orlagem', sector_label: 'Orlagem', pole: 'polo2', pole_label: 'Polo 2',
          eligible_poles: [{ id: 'polo2', name: 'Polo 2' }],
          components: [{ id: 'c1', name: 'PECA-01' }],
          completed: savedBySector.orlagem, version: '',
          can_export: false, can_record: true, can_record_all: true,
          can_correct: true, can_annul_all: true, can_flag: false,
          flagged: false, flag_reason: null,
        },
        {
          sector: 'embalagem', sector_label: 'Embalagem', pole: null, pole_label: null,
          eligible_poles: [{ id: 'polo1', name: 'Polo 1' }, { id: 'polo2', name: 'Polo 2' }],
          components: [{ id: '__art', name: 'Artigo completo (conjunto)' }],
          completed: savedBySector.embalagem, version: '',
          can_export: false, can_record: false, can_record_all: false,
          can_correct: false, can_annul_all: false, can_flag: false,
          flagged: false, flag_reason: null,
        },
      ]);
    }
    const markMatch = url.match(/\/pilot\/projects\/proj-1\/items\/it-1\/marks\/([^/?]+)$/);
    if (markMatch && init?.method === 'POST') {
      const sector = decodeURIComponent(markMatch[1]);
      const body = JSON.parse(String(init.body)) as Record<string, unknown>;
      postedMarks.push({ sector, body });
      savedBySector[sector] = [...new Set([...(savedBySector[sector] || []), ...((body.components as string[]) || [])])];
      return new Response(null, { status: 204 });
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

  const refButton = await screen.findByRole('button', { name: /REF-SYN-01/ });
  const histBar = screen.getByRole('tab', { name: /Em curso/ }).closest('.bar');
  expect(histBar).not.toBeNull();
  expect(within(histBar as HTMLElement).getByRole('combobox', { name: 'Projeto' })).toBeVisible();
  expect(within(histBar as HTMLElement).getByRole('link', { name: 'Abrir projeto' })).toBeVisible();
  const modeGroup = screen.getByRole('group', { name: 'Vista' });
  expect(modeGroup).toHaveClass('subtabs');
  expect(modeGroup.closest('.bar')).toBe(screen.getByRole('tab', { name: /Em fabrico/ }).closest('.bar'));
  await user.click(refButton);

  const dialog = await screen.findByRole('dialog');
  const modal = within(dialog);
  await waitFor(() => {
    expect(modal.getByRole('button', { name: /Embalagem/ })).toHaveClass('step-blocked');
  });

  // Clicking an already-saved mark keeps it protected and does NOT open MarksDialog.
  const corteBtn = modal.getByRole('button', { name: /Corte/ });
  expect(corteBtn).toHaveAttribute('aria-pressed', 'true');
  await user.click(corteBtn);
  expect(screen.queryByRole('heading', { name: /Picagens · REF-SYN-01/ })).not.toBeInTheDocument();
  expect(modal.getByRole('alert')).toHaveTextContent(/Picagem já gravada.*Gerir picagens/);
  expect(modal.getByRole('button', { name: /Gravar picagens/ })).toBeDisabled();

  // Clicking an unchecked step toggles its checkmark without opening MarksDialog.
  const orlagemBtn = modal.getByRole('button', { name: /Orlagem/ });
  expect(orlagemBtn).toHaveAttribute('aria-pressed', 'false');
  await user.click(orlagemBtn);
  expect(screen.queryByRole('heading', { name: /Picagens · REF-SYN-01/ })).not.toBeInTheDocument();
  expect(modal.getByRole('button', { name: /Orlagem/ })).toHaveAttribute('aria-pressed', 'true');
  expect(modal.getByRole('button', { name: /Orlagem/ })).toHaveClass('on', 'chg');
  expect(modal.getByRole('button', { name: 'Gravar picagens (1)' })).toBeEnabled();

  // Clicking Limpar seleção clears unsaved selection; Selecionar todos selects all eligible pending steps.
  const selectAllBtn = modal.getByRole('button', { name: 'Limpar seleção' });
  await user.click(selectAllBtn);
  expect(modal.getByRole('button', { name: /Orlagem/ })).toHaveAttribute('aria-pressed', 'false');
  expect(modal.getByRole('button', { name: 'Selecionar todos' })).toBeEnabled();

  await user.click(modal.getByRole('button', { name: 'Selecionar todos' }));
  expect(modal.getByRole('button', { name: /Orlagem/ })).toHaveAttribute('aria-pressed', 'true');
  expect(modal.getByRole('button', { name: /Embalagem/ })).toHaveAttribute('aria-pressed', 'false');
  expect(modal.getByRole('alert')).toHaveTextContent(/Embalagem precisa de polo atribuído/);

  // Clicking Gravar picagens sends the audited POST and turns the step solid green.
  await user.click(modal.getByRole('button', { name: 'Gravar picagens (1)' }));
  await waitFor(() => {
    expect(postedMarks).toEqual([{
      sector: 'orlagem',
      body: { action: 'record', components: ['c1'], version: '' },
    }]);
  });
  await waitFor(() => {
    const savedOrlagem = modal.getByRole('button', { name: /Orlagem/ });
    expect(savedOrlagem).toHaveAttribute('aria-pressed', 'true');
    expect(savedOrlagem).not.toHaveClass('chg');
    expect(modal.getByRole('button', { name: 'Gravar picagens' })).toBeDisabled();
  });
});

it('oculta Envio para Polo 1, Só registar e Anular envio em Histórico Fabrico mantendo Envios e Imprimir etiqueta', async () => {
  window.history.replaceState(null, '', '/#fabrico');
  vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);

  vi.stubGlobal('fetch', vi.fn(async (input: string) => {
    const url = String(input);
    if (url.endsWith('/lacoste/snapshot')) return Response.json(buildSnapshot(true, 2));
    if (url.endsWith('/pilot/projects/proj-1/items/it-1/marks')) return Response.json([]);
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

  await user.click(await screen.findByRole('tab', { name: /Histórico Fabrico/ }));
  await user.click(await screen.findByRole('button', { name: /REF-SYN-01/ }));

  const modal = within(await screen.findByRole('dialog'));
  expect(modal.getByRole('button', { name: 'Gerir picagens' })).toBeVisible();
  expect(modal.getByRole('button', { name: /Imprimir etiqueta/ })).toBeVisible();
  expect(modal.getByRole('button', { name: 'Envios' })).toBeVisible();
  expect(modal.getByRole('button', { name: 'Fechar' })).toBeVisible();
  expect(modal.getByRole('button', { name: 'Gravar picagens' })).toBeDisabled();
  expect(modal.queryByRole('button', { name: 'Envio para Polo 1' })).not.toBeInTheDocument();
  expect(modal.queryByRole('button', { name: /Só registar/ })).not.toBeInTheDocument();
  expect(modal.queryByRole('button', { name: 'Anular envio' })).not.toBeInTheDocument();
});
