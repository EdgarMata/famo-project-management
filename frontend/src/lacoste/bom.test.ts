import { expect, it } from 'vitest';
import { destination, explode, move, type Line } from './bom';

function line(id: string, parent_id: string | null, fields: Partial<Line> = {}): Line {
  return { id, parent_id, name: id, quantity: 1, child_revision_id: null, reference: '',
    material: '', finish: '', kind: 'assembly', ...fields };
}

const body = line('Corpo', null);
const drawer = line('Gaveta', null);
const back = line('Costa', body.id, { kind: 'part', raw_thickness: 12 });
const screw = line('Parafuso', body.id, { kind: 'hardware', reference: 'SIM-F08', child_revision_id: 'a', quantity: 2 });
const shared = { ...screw, id: 'outra', parent_id: drawer.id, quantity: 4 };
const branches = {
  a: { revision_code: 'R0', article_id: 'SIM-F08', lines: [] },
  b: { revision_code: 'R1', article_id: 'SIM-F08', lines: [] },
};

it('calcula parcelas por caminho mesmo com o conjunto recolhido e separa revisões e especificações', () => {
  const lines = [
    body, drawer, back, screw, shared,
    { ...shared, id: 'nova', child_revision_id: 'b' },
    { ...shared, id: 'inox', material: 'Inox' },
    { ...shared, id: 'mate', finish: 'Mate' },
    { ...back, id: 'outra-costa', raw_thickness: 19 },
  ];
  const { rows, groups } = explode({ lines, branches, version: 1 }, 3, new Set(['Corpo']));
  expect(rows.find(row => row.line === drawer)?.total).toBe(3n);
  expect(rows.find(row => row.line === back)).toMatchObject({ hidden: true, total: 3n });
  expect(groups).toHaveLength(6);
  const screws = groups.find(group => group.first.line === screw)!;
  expect(screws.total).toBe(18n);
  expect(screws.sources.map(row => [row.path, row.total])).toEqual([
    ['1. Corpo › 2. Parafuso', 6n], ['2. Gaveta › 1. Parafuso', 12n],
  ]);
  expect(shared.quantity).toBe(4);
});

it('expande uma revisão ligada em cada posição e multiplica todos os níveis sem arredondar', () => {
  const child = line('Suporte', null, { kind: 'part', quantity: 3, reference: 'S1' });
  const linked = line('Conjunto', null, { child_revision_id: 'c', quantity: 2 });
  const bom = { version: 0, lines: [linked, { ...linked, id: '2', quantity: 1 }],
    branches: { c: { article_id: 'C', revision_code: 'R0', lines: [child] } } };
  const { rows, groups } = explode(bom, 5);
  expect(groups[0].total).toBe(45n);
  expect(rows.filter(row => row.inherited).map(row => row.total)).toEqual([30n, 15n]);
  expect(new Set(rows.map(row => row.key)).size).toBe(4);
  expect(destination(bom.lines, bom.lines[1], 'right')).toBeUndefined();
  const max = 2147483647;
  expect(explode({ ...bom, lines: [{ ...linked, quantity: max }] }, max).groups[0].total)
    .toBe(BigInt(max) ** 2n * 3n);
});

it('ordena irmãos, sobe a seguir ao pai e entra no conjunto anterior com toda a subárvore', () => {
  const lines = [body, back, screw, drawer];
  expect(move(lines, body, 'up')).toBe(lines);
  expect(move(lines, screw, 'right')).toBe(lines);
  expect(move(lines, drawer, 'down')).toBe(lines);
  expect(move(lines, drawer, 'left')).toBe(lines);
  const moved = move(lines, body, 'down');
  const nested = move(moved, body, 'right');
  const paths = (list: Line[]) => explode({ lines: list, branches, version: 0 }, 1).rows.map(row => row.path);
  expect(paths(nested)[2]).toBe('1. Gaveta › 1. Corpo › 1. Costa');
  const raised = move(nested, nested.find(row => row.id === body.id)!, 'left');
  expect(paths(raised)).toEqual(paths(moved));
  expect(paths(move(raised, body, 'up'))).toEqual(paths(lines));
});

it('mantém a costa no corpo e a frente na gaveta no móvel sintético completo', () => {
  const part = (name: string, parent: string, material: string, thickness: number, quantity = 1) =>
    line(name, parent, { kind: 'part', material, raw_thickness: thickness, cut_thickness: thickness, quantity });
  const lines = [
    body, part('Tampo', body.id, 'MDF', 40), back, part('Laterais', body.id, 'Melamina', 19, 2), screw,
    drawer, { ...part('Frente', drawer.id, 'MDF', 19), finish: 'Para lacar' }, shared,
    line('Interior', drawer.id), part('Laterais interiores', 'Interior', 'Contraplacado', 12, 2),
    part('Fundo', 'Interior', 'Contraplacado', 12),
  ];
  const { rows, groups } = explode({ lines, branches, version: 1 }, 3);
  expect(rows.map(row => row.total)).toEqual([3n, 3n, 3n, 6n, 6n, 3n, 3n, 12n, 3n, 6n, 3n]);
  expect(rows[2].path).toBe('1. Corpo › 2. Costa');
  expect(rows[6].path).toBe('2. Gaveta › 1. Frente');
  expect(groups.find(group => group.first.line === screw)?.total).toBe(18n);
});
