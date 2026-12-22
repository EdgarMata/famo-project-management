import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';

import { ThemeProvider } from '../app/theme';
import { LacosteWorkspace } from './LacosteWorkspace';

vi.mock('pdfjs-dist', () => ({
  GlobalWorkerOptions: {},
  getDocument: ({ data }: { data: Uint8Array }) => ({
    promise: Promise.resolve({
      numPages: 1,
      getPage: async () => ({
        getTextContent: async () => ({
          items: ['2', '100', '50', '19', '110', '60', '19', 'PDF-' + data[0]].map((str, index) => ({
            str, width: 10, transform: [1, 0, 0, 1, index * 30, 200],
          })),
        }),
      }),
    }),
  }),
}));

const snapshot = {
  collections: { lojas: [], artigos: [], picagens: [], envios: [] },
  routing: {
    revision: 1, poles: [], operations: [], templates: [],
    rules: { piece: { mdf: [], melamina: [], folha: [], ferragem: [] }, cnc: [], edges: [], assembly_single: [], assembly_multiple: [] },
  },
};

afterEach(() => {
  document.getElementById('in-pasta')?.remove();
  document.querySelectorAll('script[src$="/xlsx.js"]').forEach(script => script.remove());
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

function folderFile(ref: string, name: string, version: number) {
  const file = new File([], name, { lastModified: Date.UTC(2026, 0, version) });
  Object.defineProperties(file, {
    webkitRelativePath: { value: `Projeto sintético/${ref}/${name}` },
    arrayBuffer: { value: vi.fn(async () => Uint8Array.of(version).buffer) },
  });
  return file;
}

async function openFolderImport(files: File[]) {
  window.history.replaceState(null, '', '/#biblioteca');
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith('/lacoste/assets')) return Response.json([]);
    if (url.endsWith('/auth/csrf')) return Response.json({ csrf_token: 'ensaio-csrf' });
    if (init?.method === 'PUT') return new Response(null, { status: 204 });
    return Response.json(snapshot);
  });
  vi.stubGlobal('fetch', fetchMock);

  render(<ThemeProvider><LacosteWorkspace
    identity={{ can_write_articles: true, is_superadmin: true, user: { id: 'ensaio', username: 'ensaio', display_name: 'Ensaio' } }}
    onLogout={vi.fn()}
  /></ThemeProvider>);

  const user = userEvent.setup();
  await user.click(await screen.findByText(/Importar \/ Ferramentas/));
  await user.click(screen.getByRole('menuitem', { name: 'Importar pasta de referências' }));
  fireEvent.change(document.getElementById('in-pasta')!, { target: { files } });
  return { user, fetchMock };
}

it('pede uma escolha por referência, dá prioridade ao PDF e cancela sem ler ou guardar ficheiros', async () => {
  const files = [
    folderFile('FAM101', 'Lista de corte A.pdf', 1),
    folderFile('FAM101', 'Lista de corte B.pdf', 2),
    folderFile('FAM101', 'Lista de corte ignorada.xlsx', 3),
    folderFile('FAM102', 'Lista de corte C.xlsx', 1),
    folderFile('FAM102', 'Lista de corte D.xlsm', 2),
    folderFile('FAM102', '~$Lista de corte temporária.xlsx', 3),
    folderFile('FAM103', 'Lista de corte única.pdf', 1),
    folderFile('FAM103', 'Lista de corte alternativa A.xlsx', 2),
    folderFile('FAM103', 'Lista de corte alternativa B.xlsx', 3),
  ];
  const { user, fetchMock } = await openFolderImport(files);
  const dialog = within(screen.getByRole('dialog', { name: 'Escolher listas de corte' }));
  const pdfSelect = dialog.getByRole('combobox', { name: 'FAM101 · PDF' });
  const excelSelect = dialog.getByRole('combobox', { name: 'FAM102 · Excel' });
  expect(dialog.getAllByRole('combobox')).toHaveLength(2);
  expect(within(pdfSelect).getAllByRole('option')).toHaveLength(3);
  expect(within(pdfSelect).getByRole('option', { name: /Lista de corte B\.pdf.*\d{2}\/\d{2}\/2026/ })).toBeVisible();
  expect(within(excelSelect).getAllByRole('option')).toHaveLength(3);
  expect(within(excelSelect).getByRole('option', { name: /Lista de corte D\.xlsm/ })).toBeVisible();
  expect(pdfSelect).toHaveValue('');
  await user.selectOptions(pdfSelect, within(pdfSelect).getByRole('option', { name: /Lista de corte A\.pdf/ }));
  await user.click(dialog.getByRole('button', { name: 'Importar' }));
  expect(screen.getByRole('dialog', { name: 'Escolher listas de corte' })).toBeVisible();

  await user.keyboard('{Escape}');
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(fetchMock.mock.calls.some(([url, init]) => url.endsWith('/assets') || init?.method === 'PUT')).toBe(false);
  for (const file of files) expect(file.arrayBuffer).not.toHaveBeenCalled();
});

it('guarda a lista dos PDFs e Excel escolhidos mesmo quando são os mais antigos', async () => {
  const oldPdf = folderFile('FAM101', 'Lista de corte original.pdf', 1);
  const newPdf = folderFile('FAM101', 'Lista de corte revista.pdf', 3);
  const oldExcel = folderFile('FAM102', 'Lista de corte original.xlsx', 2);
  const newExcel = folderFile('FAM102', 'Lista de corte revista.xlsx', 4);
  vi.stubGlobal('XLSX', {
    read: (bytes: ArrayBuffer) => ({
      SheetNames: ['CORTE'],
      Sheets: { CORTE: [[2, 100, 50, 19, 110, 60, 19, 'EXCEL-' + new Uint8Array(bytes)[0]]] },
    }),
    utils: { sheet_to_json: (rows: unknown[]) => rows },
  });
  const append = document.head.appendChild.bind(document.head);
  vi.spyOn(document.head, 'appendChild').mockImplementation(element => {
    const appended = append(element);
    if (element instanceof HTMLScriptElement && element.src.endsWith('/xlsx.js')) {
      queueMicrotask(() => element.dispatchEvent(new Event('load')));
    }
    return appended;
  });

  const { user, fetchMock } = await openFolderImport([oldPdf, newPdf, oldExcel, newExcel]);
  const dialog = within(screen.getByRole('dialog', { name: 'Escolher listas de corte' }));
  const pdfSelect = dialog.getByRole('combobox', { name: 'FAM101 · PDF' });
  const excelSelect = dialog.getByRole('combobox', { name: 'FAM102 · Excel' });
  await user.selectOptions(pdfSelect, within(pdfSelect).getByRole('option', { name: /original\.pdf/ }));
  await user.selectOptions(excelSelect, within(excelSelect).getByRole('option', { name: /original\.xlsx/ }));
  await user.click(dialog.getByRole('button', { name: 'Importar' }));
  await screen.findByRole('heading', { name: 'Importação concluída' });

  const saved = fetchMock.mock.calls.filter(([url, init]) => url.includes('/docs/artigos/') && init?.method === 'PUT')
    .map(([, init]) => {
      const body = JSON.parse(String(init?.body)) as { ref: string; listaCorteFicheiro?: string; codigos: Array<{ peca: string }> };
      return { ref: body.ref, source: body.listaCorteFicheiro, pieces: body.codigos.map(row => row.peca) };
    });
  expect(saved).toEqual([
    { ref: 'FAM101', source: oldPdf.name, pieces: ['PDF-1'] },
    { ref: 'FAM102', source: oldExcel.name, pieces: ['EXCEL-2'] },
  ]);
  expect(newPdf.arrayBuffer).not.toHaveBeenCalled();
  expect(newExcel.arrayBuffer).not.toHaveBeenCalled();
});

it('mantém a confirmação simples quando há apenas um PDF elegível', async () => {
  const { user } = await openFolderImport([
    folderFile('FAM101', 'Lista de corte única.pdf', 1),
    folderFile('FAM101', 'Lista de corte A.xlsx', 2),
    folderFile('FAM101', 'Lista de corte B.xlsx', 3),
  ]);
  expect(screen.getByRole('heading', { name: 'Confirmar' })).toBeVisible();
  expect(screen.queryByRole('combobox', { name: /FAM101/ })).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Cancelar' }));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});
