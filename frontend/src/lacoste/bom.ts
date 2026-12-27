import type { ArticleCard } from '../catalogue/api';

export const types = { assembly: 'Conjunto', part: 'Componente', hardware: 'Ferragem' };
export const dimensions = ['raw_length', 'raw_width', 'raw_thickness', 'cut_length', 'cut_width', 'cut_thickness'] as const;
export type Kind = keyof typeof types;
export type Line = {
  id: string;
  parent_id: string | null;
  child_revision_id: string | null;
  kind: Kind;
  name: string;
  reference: string;
  material: string;
  finish: string;
  quantity: number | null;
} & Partial<Record<typeof dimensions[number], number | null>>;
export type Branch = {
  article_id: string;
  revision_code: string;
  project_id?: string | null;
  lines: Line[];
};
export type Bom = { version: number; lines: Line[]; branches: Record<string, Branch>; template?: boolean };

export function scope(article: Pick<ArticleCard, 'project_id'>) {
  return article.project_id ? 'Projeto ' + article.project_id : 'Global';
}

export function searchArticles(articles: ArticleCard[], query: string) {
  const normalize = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const term = normalize(query.trim());
  return articles.filter(row => normalize(row.reference + ' ' + row.name).includes(term));
}

export function internal(line?: Line) {
  return line?.kind === 'assembly' && !line.child_revision_id;
}

export const moves = {
  up: ['↑', 'Mover para cima'], down: ['↓', 'Mover para baixo'],
  right: ['→', 'Colocar no conjunto anterior'], left: ['←', 'Subir um nível'],
};
export type Direction = keyof typeof moves;

// The order of siblings is their order in the flat list. Descendants keep their parent IDs.
export function destination(lines: Line[], line: Line, direction: Direction) {
  const siblings = lines.filter(other => other.parent_id === line.parent_id);
  const index = siblings.findIndex(other => other.id === line.id);
  const previous = siblings[index - 1];
  const next = siblings[index + 1];
  const parent = lines.find(other => other.id === line.parent_id);
  switch (direction) {
    case 'up': return previous && { target: previous, after: false, parent: line.parent_id };
    case 'down': return next && { target: next, after: true, parent: line.parent_id };
    case 'left': return parent && { target: parent, after: true, parent: parent.parent_id };
    case 'right': return internal(previous) ? { target: null, after: true, parent: previous.id } : undefined;
  }
}

export function move(lines: Line[], line: Line, direction: Direction) {
  const to = destination(lines, line, direction);
  if (!to) return lines;
  const result = lines.filter(other => other.id !== line.id);
  const index = to.target ? result.indexOf(to.target) + Number(to.after) : result.length;
  result.splice(index, 0, { ...line, parent_id: to.parent });
  return result;
}

export type Row = {
  line: Line;
  key: string;
  linked?: Branch;
  depth: number;
  path: string;
  total: bigint;
  inherited: boolean;
  owner?: string;
  hidden: boolean;
  expandable: boolean;
};
export type Group = { first: Row; total: bigint; sources: Row[] };

function compatibility({ line, owner }: Row) {
  return JSON.stringify([
    line.child_revision_id || [owner, line.reference || line.id], line.kind, line.name,
    line.material.trim(), line.finish.trim(),
    ...dimensions.map(field => line[field]),
  ]);
}

export function explode(bom: Bom, count: number, collapsed = new Set<string>()) {
  const rows: Row[] = [];
  const groups = new Map<string, Group>();
  const children = new Map<Line[], Map<string | null, Line[]>>();
  function index(lines: Line[]) {
    let byParent = children.get(lines);
    if (!byParent) {
      byParent = new Map();
      for (const line of lines) {
        const list = byParent.get(line.parent_id) ?? [];
        list.push(line);
        byParent.set(line.parent_id, list);
      }
      children.set(lines, byParent);
    }
    return byParent;
  }

  function visit(lines: Line[], siblings: Line[], parent?: Row) {
    siblings.forEach((line, i) => {
      const linked = line.child_revision_id ? bom.branches[line.child_revision_id] : undefined;
      const branch = linked?.lines ?? lines;
      const descendants = index(branch).get(linked ? null : line.id) ?? [];
      const row: Row = {
        line, linked, key: parent ? parent.key + '/' + line.id : line.id,
        depth: parent ? parent.depth + 1 : 0,
        path: (parent ? parent.path + ' › ' : '') + (i + 1) + '. ' + line.name,
        total: (parent?.total ?? BigInt(count)) * BigInt(line.quantity ?? 0),
        inherited: !!(parent?.inherited || parent?.linked),
        owner: parent?.line.child_revision_id ?? parent?.owner,
        hidden: !!parent && (parent.hidden || collapsed.has(parent.key)),
        expandable: descendants.length > 0,
      };
      rows.push(row);
      if (line.kind !== 'assembly') {
        const key = compatibility(row);
        const group = groups.get(key) ?? { first: row, total: 0n, sources: [] };
        group.total += row.total;
        group.sources.push(row);
        groups.set(key, group);
      }
      if (descendants.length) visit(branch, descendants, row);
    });
  }
  visit(bom.lines, index(bom.lines).get(null) ?? []);
  return { rows, groups: [...groups.values()] };
}
