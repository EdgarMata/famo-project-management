export type WorkspaceModule = 'lojas' | 'fabrico' | 'biblioteca' | 'producao';
export type AdminSection = 'utilizadores' | 'convites' | 'permissoes' | 'auditoria';
export type SettingsSection = 'gamas-operatorias' | 'tipos-de-projeto';

export const moduleSections = {
  lojas: { path: 'lojas/zonas-e-documentacao', title: 'Zonas e documentação' },
  biblioteca: { path: 'biblioteca/bom-e-revisoes', title: 'BOM e Revisões' },
  fabrico: { path: 'fabrico/ocorrencias-tarefas-refabrico', title: 'Ocorrências, tarefas e refabrico' },
  producao: { path: 'producao/libertacao-prioridades-lotes', title: 'Libertação, prioridades e lotes' },
} satisfies Record<WorkspaceModule, { path: string; title: string }>;

export const importPreviewPath = 'biblioteca/assistente-de-importacao';
export type FuturePage = WorkspaceModule | 'inicio' | 'logistica' | 'instalacao';

export type WorkspacePage =
  | { kind: 'admin'; section: AdminSection }
  | { kind: 'settings'; section: SettingsSection }
  | { kind: 'future'; area: FuturePage }
  | { kind: 'import-preview' };

export function workspacePage(hash: string): WorkspacePage | undefined {
  switch (hash.slice(1)) {
    case 'administracao':
    case 'administracao/convites': return { kind: 'admin', section: 'convites' };
    case 'administracao/utilizadores': return { kind: 'admin', section: 'utilizadores' };
    case 'administracao/permissoes': return { kind: 'admin', section: 'permissoes' };
    case 'administracao/auditoria': return { kind: 'admin', section: 'auditoria' };
    case 'definicoes':
    case 'definicoes/gamas-operatorias': return { kind: 'settings', section: 'gamas-operatorias' };
    case 'definicoes/tipos-de-projeto': return { kind: 'settings', section: 'tipos-de-projeto' };
    case 'inicio': return { kind: 'future', area: 'inicio' };
    case 'logistica': return { kind: 'future', area: 'logistica' };
    case 'instalacao': return { kind: 'future', area: 'instalacao' };
    case moduleSections.lojas.path: return { kind: 'future', area: 'lojas' };
    case moduleSections.biblioteca.path: return { kind: 'future', area: 'biblioteca' };
    case moduleSections.fabrico.path: return { kind: 'future', area: 'fabrico' };
    case moduleSections.producao.path: return { kind: 'future', area: 'producao' };
    case importPreviewPath: return { kind: 'import-preview' };
  }
}

export function operationalModule(hash: string): WorkspaceModule {
  const path = hash.slice(1);
  if (path === 'biblioteca' || path.startsWith('artigo-') || path.startsWith('biblioteca/')) return 'biblioteca';
  if (path === 'fabrico' || path.startsWith('fabrico/')) return 'fabrico';
  if (path === 'producao' || path.startsWith('producao/')) return 'producao';
  return 'lojas';
}
