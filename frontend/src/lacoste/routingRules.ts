export const materialLabels = { melamina: 'Melamina', folha: 'Folha', mdf: 'MDF / Valchromat', ferragem: 'Ferragem' };
export type MaterialType = keyof typeof materialLabels;
export type Pole = { id: string; name: string; active: boolean };
export type Operation = { id: string; name: string; short: string; active: boolean; poles: string[] };
export type Template = { id: string; name: string; active: boolean; steps: string[] };
export type RuleKey = 'edges' | 'cnc' | 'assembly_single' | 'assembly_multiple';
export type Rules = Record<RuleKey, string[]> & { piece: Record<MaterialType, string[]> };
export type RoutingSettings = {
  revision: number; poles: Pole[]; operations: Operation[]; templates: Template[]; rules: Rules;
};
export type PieceInput = {
  placa?: unknown; grupo?: unknown; cc?: unknown; cf?: unknown; lc?: unknown; lf?: unknown;
  c1?: unknown; c2?: unknown; l1?: unknown; l2?: unknown; cnc?: unknown; qtd?: unknown;
  processo?: string[]; gamaId?: string; gamaManual?: boolean;
};
export type ArticleRouting = {
  codigos?: PieceInput[]; processoArtigo?: string[]; gamaId?: string; gamaManual?: boolean;
};

export function eligibleOperationPoles(config: RoutingSettings | undefined, sector: string) {
  const operation = config?.operations.find(entry => entry.id === sector && entry.active);
  return operation?.poles.filter(id => config?.poles.some(pole => pole.id === id && pole.active)) ?? [];
}

export function operationPoleBadge(pole: string | null | undefined, poleName: string | null, eligible: string[]) {
  if (pole) {
    const label = pole === 'polo-1' ? 'Polo 1' : pole === 'polo-2' ? 'Polo 2' : poleName || pole;
    return { label, description: label };
  }
  if (eligible.length === 2 && eligible.includes('polo-1') && eligible.includes('polo-2')) {
    return { label: 'Polo 1/2', description: 'Elegível para Polo 1 e Polo 2. Atribuição pendente.' };
  }
  return { label: 'Indefinido', description: 'Polo indefinido. Atribuição pendente.' };
}

export function materialType(row: PieceInput): MaterialType {
  const name = [row.placa, row.grupo].join(' ').toLowerCase();
  if (/ferragem/.test(name) || (!row.cc && !row.cf && !row.lc && !row.lf)) return 'ferragem';
  if (/melamina|mel_/.test(name)) return 'melamina';
  if (/freixo|folha|folhead/.test(name)) return 'folha';
  return 'mdf';
}

function ordered(config: RoutingSettings, steps: string[]): string[] {
  return config.operations.filter(operation => operation.active && steps.includes(operation.id)).map(operation => operation.id);
}

export function pieceSteps(config: RoutingSettings, row: PieceInput): string[] {
  const type = materialType(row);
  const steps = [...config.rules.piece[type]];
  if (type !== 'ferragem') {
    if ([row.c1, row.c2, row.l1, row.l2].some(value => /x/i.test(String(value || '')))) steps.push(...config.rules.edges);
    if (/x/i.test(String(row.cnc || ''))) steps.push(...config.rules.cnc);
  }
  return ordered(config, steps);
}

export function assemblySteps(config: RoutingSettings, article: ArticleRouting): string[] {
  const count = (article.codigos ?? []).filter(row => materialType(row) !== 'ferragem').reduce((total, row) => {
    const value = Number.parseFloat(String(row.qtd ?? '').replace(',', '.'));
    return total + (Number.isFinite(value) && value !== 0 ? value : 1);
  }, 0);
  return ordered(config, config.rules[count > 1 ? 'assembly_multiple' : 'assembly_single']);
}

export function applyRouting<T extends ArticleRouting>(config: RoutingSettings, article: T, onlyEmpty: boolean) {
  const result = structuredClone(article);
  let pieces = 0;
  let assembly = false;
  for (const row of result.codigos ?? []) {
    if (onlyEmpty && (row.processo?.length || row.gamaManual || row.gamaId)) continue;
    const steps = pieceSteps(config, row);
    if (JSON.stringify(steps) !== JSON.stringify(row.processo ?? []) || row.gamaId || row.gamaManual) {
      row.processo = steps;
      delete row.gamaId;
      delete row.gamaManual;
      pieces++;
    }
  }
  if (!onlyEmpty || !((result.processoArtigo ?? []).length || result.gamaId || result.gamaManual)) {
    const steps = assemblySteps(config, result);
    assembly = JSON.stringify(steps) !== JSON.stringify(result.processoArtigo ?? []) || Boolean(result.gamaId || result.gamaManual);
    if (assembly) {
      result.processoArtigo = steps;
      delete result.gamaId;
      delete result.gamaManual;
    }
  }
  return { article: result, pieces, assembly, changed: pieces > 0 || assembly };
}

export function associateCnc(config: RoutingSettings | undefined, row: PieceInput): void {
  if (config && row.processo?.length && !row.gamaManual && !row.gamaId) {
    const without = pieceSteps(config, { ...row, cnc: '' });
    const withCnc = pieceSteps(config, { ...row, cnc: 'X' });
    const existing = new Set(row.processo);
    const sequence = new Set([...row.processo, ...withCnc.filter(step => !without.includes(step))]);
    row.processo = [...config.operations.map(operation => operation.id).filter(step => sequence.has(step)),
      ...[...existing].filter(step => !config.operations.some(operation => operation.id === step))];
  }
  row.cnc = 'X';
}

export function mergeCutRows<T extends PieceInput & { uid?: string; peca?: unknown }>(
  previous: T[], incoming: T[], normalize: (value: unknown) => string, preserveMachine: (old: T, next: T) => void,
): T[] {
  const indexed = new Map<string, { row: T; id: string }[]>();
  previous.forEach((row, position) => {
    const key = normalize(row.peca);
    if (key) indexed.set(key, [...(indexed.get(key) ?? []), { row, id: row.uid || `r${position}` }]);
  });
  return incoming.map(row => {
    const match = indexed.get(normalize(row.peca))?.shift();
    if (!match) return row;
    const next = { ...row, uid: match.id };
    if (match.row.processo?.length || match.row.gamaManual || match.row.gamaId) {
      next.processo = [...(match.row.processo ?? [])];
      next.gamaManual = match.row.gamaManual;
      next.gamaId = match.row.gamaId;
    }
    preserveMachine(match.row, next);
    return next;
  });
}
