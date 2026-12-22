export type WorkspaceModule = 'lojas' | 'fabrico' | 'biblioteca' | 'producao';
export type AdminSection = 'utilizadores' | 'convites' | 'permissoes' | 'auditoria';
export type SettingsSection = 'gamas-operatorias' | 'tipos-de-projeto' | 'clientes';

export const moduleSections = {
  lojas: { path: 'lojas/zonas-e-documentacao', title: 'Zonas e documentação' },
  biblioteca: { path: 'biblioteca/bom-e-revisoes', title: 'BOM e Revisões' },
  fabrico: { path: 'fabrico/ocorrencias-tarefas-refabrico', title: 'Ocorrências, tarefas e refabrico' },
  producao: { path: 'producao/libertacao-prioridades-lotes', title: 'Libertação, prioridades e lotes' },
} satisfies Record<WorkspaceModule, { path: string; title: string }>;

export const importPreviewPath = 'biblioteca/assistente-de-importacao';

export interface ModuleSubmenuItem {
  path: string;
  label: string;
  requiresWriteArticles?: boolean;
}

export const moduleSubmenus: Partial<Record<WorkspaceModule, readonly ModuleSubmenuItem[]>> = {
  lojas: [
    { path: 'lojas/zonas', label: 'Zonas' },
    { path: 'lojas/documentacao', label: 'Documentação' },
  ],
  fabrico: [
    { path: 'fabrico/ocorrencias', label: 'Ocorrências' },
    { path: 'fabrico/tarefas', label: 'Tarefas' },
    { path: 'fabrico/retrabalho', label: 'Retrabalho' },
  ],
  biblioteca: [
    { path: moduleSections.biblioteca.path, label: 'BOM e Revisões' },
    { path: importPreviewPath, label: 'Assistente de Importação', requiresWriteArticles: true },
  ],
  producao: [
    { path: 'producao/libertacao', label: 'Libertação' },
    { path: 'producao/prioridades', label: 'Prioridades' },
    { path: 'producao/lotes', label: 'Lotes' },
  ],
};

export type FuturePage =
  | WorkspaceModule
  | 'inicio'
  | 'logistica'
  | 'instalacao'
  | 'lojas-zonas'
  | 'lojas-documentacao'
  | 'fabrico-ocorrencias'
  | 'fabrico-tarefas'
  | 'fabrico-retrabalho'
  | 'producao-libertacao'
  | 'producao-prioridades'
  | 'producao-lotes';

export type WorkspacePage =
  | { kind: 'admin'; section: AdminSection }
  | { kind: 'settings'; section: SettingsSection }
  | { kind: 'future'; area: FuturePage }
  | { kind: 'help' }
  | { kind: 'import-preview' };

export function workspacePage(hash: string): WorkspacePage | undefined {
  if (hash === '#ajuda' || hash.startsWith('#ajuda?')) return { kind: 'help' };
  switch (hash.slice(1).split('?')[0]) {
    case 'administracao':
    case 'administracao/convites': return { kind: 'admin', section: 'convites' };
    case 'administracao/utilizadores': return { kind: 'admin', section: 'utilizadores' };
    case 'administracao/permissoes': return { kind: 'admin', section: 'permissoes' };
    case 'administracao/auditoria': return { kind: 'admin', section: 'auditoria' };
    case 'definicoes':
    case 'definicoes/gamas-operatorias': return { kind: 'settings', section: 'gamas-operatorias' };
    case 'definicoes/tipos-de-projeto': return { kind: 'settings', section: 'tipos-de-projeto' };
    case 'definicoes/clientes': return { kind: 'settings', section: 'clientes' };
    case 'inicio': return { kind: 'future', area: 'inicio' };
    case 'logistica': return { kind: 'future', area: 'logistica' };
    case 'instalacao': return { kind: 'future', area: 'instalacao' };
    case 'lojas/zonas': return { kind: 'future', area: 'lojas-zonas' };
    case 'lojas/documentacao': return { kind: 'future', area: 'lojas-documentacao' };
    case moduleSections.lojas.path: return { kind: 'future', area: 'lojas' };
    case moduleSections.biblioteca.path: return { kind: 'future', area: 'biblioteca' };
    case 'fabrico/ocorrencias': return { kind: 'future', area: 'fabrico-ocorrencias' };
    case 'fabrico/tarefas': return { kind: 'future', area: 'fabrico-tarefas' };
    case 'fabrico/retrabalho': return { kind: 'future', area: 'fabrico-retrabalho' };
    case moduleSections.fabrico.path: return { kind: 'future', area: 'fabrico' };
    case 'producao/libertacao': return { kind: 'future', area: 'producao-libertacao' };
    case 'producao/prioridades': return { kind: 'future', area: 'producao-prioridades' };
    case 'producao/lotes': return { kind: 'future', area: 'producao-lotes' };
    case moduleSections.producao.path: return { kind: 'future', area: 'producao' };
    case importPreviewPath: return { kind: 'import-preview' };
  }
}

export const futurePageTitles: Record<FuturePage, string> = {
  inicio: 'Acompanhamento',
  lojas: moduleSections.lojas.title,
  'lojas-zonas': 'Zonas',
  'lojas-documentacao': 'Documentação',
  biblioteca: moduleSections.biblioteca.title,
  fabrico: moduleSections.fabrico.title,
  'fabrico-ocorrencias': 'Ocorrências',
  'fabrico-tarefas': 'Tarefas',
  'fabrico-retrabalho': 'Retrabalho',
  producao: moduleSections.producao.title,
  'producao-libertacao': 'Libertação',
  'producao-prioridades': 'Prioridades',
  'producao-lotes': 'Lotes',
  logistica: 'Logística',
  instalacao: 'Instalação',
};

export function operationalModule(hash: string): WorkspaceModule {
  const path = hash.slice(1);
  if (path === 'biblioteca' || path.startsWith('artigo-') || path.startsWith('biblioteca/')) return 'biblioteca';
  if (path === 'fabrico' || path.startsWith('fabrico/')) return 'fabrico';
  if (path === 'producao' || path.startsWith('producao/')) return 'producao';
  return 'lojas';
}
