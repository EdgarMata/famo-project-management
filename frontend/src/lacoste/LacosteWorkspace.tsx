import { ThemeSelect } from '../components/ThemeSelect';
import { BrandLogo } from '../components/BrandLogo';
import { Fragment, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';

import { ApiError, getPilotMarks, logout, savePilotMark, whoAmI, type Identity } from '../catalogue/api';
import { DrawingViewer } from '../catalogue/Drawings';
import { frontendConfig } from '../services/config';
import { HelpPage } from '../help/HelpPage';
import { AdminPage } from './AdminPage';
import { BackupDialog } from './BackupDialog';
import { MarksDialog, type MarkSelection } from './MarkActions';
import { PilotWorkspace } from './PilotWorkspace';
import { ProjectZonesPage } from './ProjectZonesPage';
import type { PickGesture } from './pickGestures';
import { SettingsPage } from './RoutingSettings';
import { FutureWorkspacePage, ImportWizardPreview, ModuleSectionLinks, WorkspacePageFrame } from './WorkspacePages';
import { RevisionsPage } from './RevisionsPage';
import { TopBarTitleContext } from './topBarTitle';
import { renderMarkup } from './markup';
import { createPlatform, fileUrl, type Platform } from './platform';
import { mountWorkflows, type WorkspaceViewer } from './workflows';
import { futurePageTitles, moduleSubmenus, operationalModule, workspacePage, type WorkspaceModule } from './workspaceRoutes';

const modulePageTitles: Record<WorkspaceModule, string> = {
  lojas: 'Projetos / encomendas',
  fabrico: 'Fabrico',
  biblioteca: 'Biblioteca de artigos',
  producao: 'Lista de produção',
};

const navigation = [
  ['lojas', 'Projetos', 'Projetos', 'M3 9l1.5-5h15L21 9M4 9v11h16V9M9 20v-6h6v6'],
  ['fabrico', 'Fabrico', 'Fabrico', 'M3 21V10l5 3V10l5 3V6l8 4v11z M8 21v-3M13 21v-3M18 21v-3'],
  ['biblioteca', 'Biblioteca de artigos', 'Artigos', 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z'],
  ['producao', 'Produção', 'Produção', 'M8 6h13M8 12h13M8 18h13 M3 6h.01M3 12h.01M3 18h.01'],
] as const;

function ModuleLinks({ activeModule, allowedModules, hash = '', canPreviewImport = false, expanded = false, mobile = false, onSelect }: {
  activeModule?: WorkspaceModule; allowedModules?: WorkspaceModule[]; hash?: string; canPreviewImport?: boolean; expanded?: boolean; mobile?: boolean; onSelect?: () => void;
}) {
  const [openMenus, setOpenMenus] = useState<Partial<Record<WorkspaceModule, boolean>>>({});
  const currentPath = hash.slice(1);
  const items = allowedModules ? navigation.filter(([id]) => allowedModules.includes(id)) : navigation;

  if (mobile || !expanded) {
    return items.map(([id, title, shortLabel, path]) => <a
      key={id}
      href={'#' + id}
      aria-label={title}
      title={mobile ? undefined : title}
      aria-current={activeModule === id ? 'location' : undefined}
      onClick={onSelect}
    >
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
        strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={path} /></svg>
      <span className="module-label" aria-hidden="true">{mobile ? shortLabel : title}</span>
    </a>);
  }

  return items.map(([id, title, , path]) => {
    const subitems = (moduleSubmenus[id] ?? []).filter(item => !item.requiresWriteArticles || canPreviewImport);
    const hasSubmenu = subitems.length > 0;
    const isSubActive = subitems.some(item => item.path === currentPath);
    const isOpen = hasSubmenu && (openMenus[id] ?? isSubActive);
    return <div key={id} className="module-group">
      <div className="module-row">
        <a
          href={'#' + id}
          aria-label={title}
          title={title}
          aria-current={activeModule === id ? 'location' : undefined}
          onClick={onSelect}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
            strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={path} /></svg>
          <span className="module-label" aria-hidden="true">{title}</span>
        </a>
        {hasSubmenu && <button
          type="button"
          className="submenu-toggle"
          aria-expanded={isOpen}
          aria-label={isOpen ? `Recolher submenus de ${title}` : `Expandir submenus de ${title}`}
          onClick={() => setOpenMenus(current => ({ ...current, [id]: !isOpen }))}
        >
          <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2"
            strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 4 4 4-4 4" /></svg>
        </button>}
      </div>
      {isOpen && <div className="module-submenu">
        {subitems.map(item => <a
          key={item.path}
          href={'#' + item.path}
          aria-label={item.label}
          aria-current={currentPath === item.path ? 'page' : undefined}
          title={item.label}
          onClick={onSelect}
        >
          {item.label}
        </a>)}
      </div>}
    </div>;
  });
}

function PageLink({ route, label, icon, active, onSelect }: {
  route: string; label: string; icon: string; active?: boolean; onSelect?: () => void;
}) {
  return <a href={'#' + route} aria-label={label} aria-current={active ? 'page' : undefined}
    title={label} onClick={onSelect}>
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={icon} /></svg>
    <span className="module-label" aria-hidden="true">{label}</span>
  </a>;
}

function FutureLinks({ hash, allowedAreas, onSelect }: { hash: string; allowedAreas?: Set<string>; onSelect?: () => void }) {
  const links = [
    ['inicio', 'Acompanhamento', 'M3 11 12 3l9 8v9h-6v-6H9v6H3z'],
    ['logistica', 'Logística', 'M3 5h12v12H3z M15 9h3l3 3v5h-6 M8 17v2m10-2v2'],
    ['instalacao', 'Instalação', 'M3 20h18 M5 20V9l7-6 7 6v11 M9 13l2 2 4-4'],
  ] as const;
  const visible = allowedAreas ? links.filter(([route]) => allowedAreas.has(route)) : links;
  if (!visible.length) return null;
  return <nav className="future-links" aria-label="Outras áreas">
    {visible.map(([route, label, icon]) => <PageLink key={route} route={route} label={label} active={hash === '#' + route}
      icon={icon} onSelect={onSelect} />)}
  </nav>;
}

function SidebarIcon({ expanded }: { expanded: boolean }) {
  return <svg viewBox="0 0 28 24" fill="none" stroke="currentColor" strokeWidth="1.75"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="2" y="4" width="17" height="16" rx="2" />
    <path d="M8 4v16" />
    <path d={expanded ? 'm26 9-3 3 3 3' : 'm23 9 3 3-3 3'} />
  </svg>;
}

function SidebarActions({ canBackup, loggingOut, canManageAccess, canManageSettings, expanded, activePage, onSelect, openData, endSession }: {
  canBackup: boolean; loggingOut: boolean; canManageAccess: boolean; canManageSettings: boolean; expanded: boolean;
  activePage?: string; onSelect?: () => void;
  openData: () => void; endSession: () => void;
}) {
  return <div className="sidebar-actions" role="group" aria-label="Ações da aplicação">
    {canManageAccess && <PageLink route="administracao" label="Administração" active={activePage === 'admin'} onSelect={onSelect}
      icon="M12 22s7-3 7-10V5l-7-3-7 3v7c0 7 7 10 7 10Z M9 12l2 2 4-4" />}
    {canManageSettings && <PageLink route="definicoes" label="Definições" active={activePage === 'settings'} onSelect={onSelect}
      icon="M4 6h16M4 12h16M4 18h16M8 3v6m8 0v6m-6 0v6" />}
    <button className="sidebar-action" type="button" aria-label="Dados" aria-disabled={!canBackup}
      onClick={canBackup ? openData : undefined}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
        <ellipse cx="12" cy="5" rx="8" ry="3" />
        <path d="M4 5v14a8 3 0 0 0 16 0V5M4 12a8 3 0 0 0 16 0" />
      </svg>
      <span className="module-label" aria-hidden="true">Dados</span>
    </button>
    <button className="sidebar-action" type="button" aria-label="Terminar sessão" disabled={loggingOut}
      onClick={endSession}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
        strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M10 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5m5 5 4 4-4 4m4-4H8" />
      </svg>
      <span className="module-label" aria-hidden="true">Terminar sessão</span>
    </button>
    {expanded && <div className="sidebar-footer">
      <span>v{frontendConfig.appVersion}</span>
      <a href="https://www.famo.pt/" target="_blank" rel="noopener noreferrer">famo.pt</a>
    </div>}
  </div>;
}

function CurrentAccount({ identity }: { identity: Identity }) {
  const displayName = identity.user.display_name || identity.user.username;
  const profileNames = identity.profile_names?.join(' · ')
    || (identity.is_superadmin ? 'Superadmin' : 'Sem perfil atribuído');

  return <div className="top-account" role="group" aria-label="Utilizador atual">
    <span className="top-account-avatar" aria-hidden="true" />
    <div className="top-account-details">
      <span className="top-account-name" title={displayName}>{displayName}</span>
      <span className="top-account-profiles" title={profileNames}>{profileNames}</span>
    </div>
  </div>;
}

export function LacosteWorkspace({ identity: initialIdentity, onLogout }: { identity: Identity; onLogout: () => void }) {
  const [identity, setIdentity] = useState(initialIdentity);
  const [view, setView] = useState<{ revision: number; content: ReactNode }>({
    revision: 0, content: <div className="empty"><h3>A carregar dados…</h3></div>,
  });
  const [markSelection, setMarkSelection] = useState<MarkSelection | null>(null);
  const [markNotice, setMarkNotice] = useState<{ id: number; message: string; error: boolean }>();
  const markNoticeId = useRef(0);
  const [markRevision, setMarkRevision] = useState(0);
  const [viewer, setViewer] = useState<WorkspaceViewer | null>(null);
  const [logoutError, setLogoutError] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [navigationExpanded, setNavigationExpanded] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [hash, setHash] = useState(() => window.location.hash);
  const bomGuard = useRef<(() => boolean) | null>(null);
  const navigationToggle = useRef<HTMLButtonElement>(null);
  const mobileToggle = useRef<HTMLButtonElement>(null);
  const mobileMenu = useRef<HTMLDialogElement>(null);
  const platformRef = useRef<Platform | null>(null);
  const [backupPlatform, setBackupPlatform] = useState<Platform | null>(null);

  const hasGlobal = (action: string) => Boolean(identity.profile_actions?.includes(action));
  const hasAny = (action: string) => hasGlobal(action) || Boolean(identity.scoped_actions?.includes(action));
  const filterByActions = initialIdentity.profile_actions !== undefined && !identity.is_superadmin;
  const legacyView = initialIdentity.profile_actions === undefined
    || identity.is_superadmin
    || identity.can_write_articles
    || ['work.read', 'library.read', 'fabrico.read', 'production.read'].some(hasGlobal);
  const canBackup = identity.is_superadmin;
  const canRouting = identity.is_superadmin || hasGlobal('routing.manage');
  const canProjectTypes = identity.is_superadmin || hasGlobal('project_types.manage');
  const canCustomers = identity.is_superadmin || hasGlobal('customers.manage');
  const canManageSettings = canRouting || canProjectTypes || canCustomers;
  const canAssignPole = identity.is_superadmin || hasAny('operation_pole.assign');
  const canPreviewImport = identity.is_superadmin || identity.can_write_articles || hasGlobal('library.import');
  const canWriteWorkflow = identity.is_superadmin || identity.can_write_articles || [
    'projects.edit', 'projects.state', 'projects.zones', 'projects.items', 'projects.delete',
    'technical.edit', 'library.import', 'library.bom', 'drawings.manage', 'shipments.record', 'shipments.annul',
  ].some(hasAny);
  const auditedShipments = !identity.is_superadmin && (
    identity.can_write_articles || hasAny('shipments.record') || hasAny('shipments.annul')
  );
  const allowedModules: WorkspaceModule[] | undefined = filterByActions
    ? ([
      ...(hasAny('work.read') ? (['lojas'] as const) : []),
      ...(hasAny('fabrico.read') ? (['fabrico'] as const) : []),
      ...(hasAny('library.read') ? (['biblioteca'] as const) : []),
      ...(hasAny('production.read') ? (['producao'] as const) : []),
    ])
    : undefined;
  const allowedFutureAreas = filterByActions
    ? new Set([
      ...(hasAny('work.read') ? ['inicio'] : []),
      ...(hasAny('logistics.manage') || hasAny('shipments.record') ? ['logistica'] : []),
      ...(hasAny('installation.record') ? ['instalacao'] : []),
    ])
    : undefined;
  const page = workspacePage(hash);
  const requestedOrigin = page?.kind === 'help' ? new URLSearchParams(hash.split('?')[1]).get('origem') : null;
  const helpOrigin = requestedOrigin?.startsWith('#') && workspacePage(requestedOrigin)?.kind !== 'help'
    ? requestedOrigin : '#' + (allowedModules?.[0] ?? 'lojas');
  const parsedModule = operationalModule(hash);
  const module: WorkspaceModule = !hash && allowedModules && allowedModules.length > 0 && !allowedModules.includes(parsedModule)
    ? allowedModules[0] : parsedModule;
  const moduleAllowed = !allowedModules || allowedModules.length === 0 || allowedModules.includes(module);
  const activeModule = !page || page.kind === 'import-preview' || (
    page.kind === 'future' && !['inicio', 'logistica', 'instalacao'].includes(page.area)
  ) ? module : undefined;

  const refreshSettings = useCallback(() => { void platformRef.current?.poll(true); }, []);

  const refreshMarks = useCallback(() => {
    void platformRef.current?.poll(true);
    setMarkRevision(value => value + 1);
  }, []);

  const showMarks = useCallback(async (selection: MarkSelection, gesture: PickGesture = 'open') => {
    setMarkNotice(undefined);
    if (gesture === 'open' || !selection.sector) {
      setMarkSelection(selection);
      return;
    }

    try {
      const operations = await getPilotMarks(selection.project, selection.item);
      const operation = operations.find(candidate => candidate.sector === selection.sector);
      if (!operation || !(gesture === 'record_all' ? operation.can_record_all : operation.can_annul_all)) {
        setMarkSelection(selection);
        return;
      }
      if (gesture === 'annul_all') {
        setMarkSelection({ ...selection, confirmAnnul: true });
        return;
      }
      if (operation.completed.length === operation.components.length) {
        setMarkNotice({ id: ++markNoticeId.current, message: 'A operação já está concluída.', error: false });
        return;
      }
      await savePilotMark(selection.project, selection.item, operation.sector, {
        action: 'record_all', version: operation.version,
      });
      setMarkNotice({ id: ++markNoticeId.current, message: `${selection.title} · ${operation.sector_label} concluída.`, error: false });
      refreshMarks();
    } catch (error) {
      setMarkNotice({ id: ++markNoticeId.current, message: error instanceof Error ? error.message : 'Não foi possível concluir o pedido.', error: true });
    }
  }, [refreshMarks]);

  useEffect(() => {
    if (!markNotice || markNotice.error) return;
    const timer = window.setTimeout(() => setMarkNotice(undefined), 2200);
    return () => window.clearTimeout(timer);
  }, [markNotice]);

  useEffect(() => {
    function navigate(event: HashChangeEvent) {
      if (bomGuard.current && !bomGuard.current()) {
        window.history.replaceState(null, '', event.oldURL);
        event.stopImmediatePropagation();
        return;
      }
      flushSync(() => {
        setHash(window.location.hash);
        setMarkSelection(null);
        setViewer(null);
      });
    }
    window.addEventListener('hashchange', navigate);
    return () => window.removeEventListener('hashchange', navigate);
  }, []);

  useEffect(() => {
    if (!workspacePage(hash)) return;
    const frame = window.requestAnimationFrame(() => {
      window.scrollTo(0, 0);
      document.getElementById('workspace-title')?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [hash]);

  useEffect(() => {
    const platform = createPlatform(identity, onLogout);
    platformRef.current = platform;
    if (!legacyView) return () => { platform.close(); platformRef.current = null; };
    const workflowActions = identity.profile_actions
      ? [...new Set([...identity.profile_actions, ...(identity.scoped_actions ?? [])])]
      : undefined;
    const workflow = mountWorkflows({
      platform, canWrite: canWriteWorkflow, actions: workflowActions, myId: identity.user.id,
      auditedShipments,
      showContent(markup) {
        const content = renderMarkup(markup);
        flushSync(() => setView(previous => ({ revision: previous.revision + 1, content })));
      },
      showViewer: setViewer,
      showMarks,
    });
    const diagnostic = window as Window & { lacosteTrial?: unknown };
    if (import.meta.env.DEV && new URLSearchParams(location.search).has('ensaio')) diagnostic.lacosteTrial = workflow.inspect;
    return () => {
      platformRef.current = null;
      platform.close();
      workflow.close();
      delete diagnostic.lacosteTrial;
    };
  }, [auditedShipments, canWriteWorkflow, identity, legacyView, onLogout, showMarks]);

  useEffect(() => {
    if (initialIdentity.profile_actions === undefined) return;
    const controller = new AbortController();
    let timeout: number;
    async function refreshIdentity() {
      try {
        const next = await whoAmI(controller.signal);
        if (controller.signal.aborted) return;
        setIdentity(current => current.is_superadmin === next.is_superadmin
          && current.can_write_articles === next.can_write_articles
          && current.access_pending === next.access_pending
          && current.user.display_name === next.user.display_name
          && current.user.username === next.user.username
          && current.profile_names?.join() === next.profile_names?.join()
          && current.profile_actions?.join() === next.profile_actions?.join()
          && current.scoped_actions?.join() === next.scoped_actions?.join() ? current : next);
        if (!next.is_superadmin) setBackupPlatform(null);
      } catch (error) {
        if (!controller.signal.aborted && error instanceof ApiError && error.status === 401) onLogout();
      } finally {
        if (!controller.signal.aborted) timeout = window.setTimeout(() => void refreshIdentity(), 3000);
      }
    }
    timeout = window.setTimeout(() => void refreshIdentity(), 3000);
    return () => { controller.abort(); window.clearTimeout(timeout); };
  }, [initialIdentity, onLogout]);

  useEffect(() => {
    const narrow = window.matchMedia('(max-width:860px)');
    function closeOnDesktop(event: MediaQueryListEvent) {
      if (!event.matches && mobileMenu.current?.open) mobileMenu.current.close();
    }
    narrow.addEventListener('change', closeOnDesktop);
    return () => narrow.removeEventListener('change', closeOnDesktop);
  }, []);

  async function endSession() {
    if (bomGuard.current && !bomGuard.current()) return;
    setLoggingOut(true);
    setLogoutError(false);
    try {
      await logout();
      onLogout();
    } catch {
      setLogoutError(true);
    } finally {
      setLoggingOut(false);
    }
  }

  function closeMobileMenu() {
    mobileMenu.current?.close();
  }

  function openData() {
    setBackupPlatform(platformRef.current);
  }

  let content: ReactNode;
  let pageTitle = modulePageTitles[module];
  if (!page) {
    if (!moduleAllowed) {
      pageTitle = 'Acesso reservado';
      content = <WorkspacePageFrame title="Acesso reservado">
        <p>Esta página requer permissões adicionais.</p>
        {allowedModules && allowedModules[0] && <a className="workspace-back" href={'#' + allowedModules[0]}>Voltar ao módulo</a>}
      </WorkspacePageFrame>;
    } else {
      content = <>
        <ModuleSectionLinks module={module} />
        {legacyView ? <Fragment key={view.revision}>{view.content}</Fragment>
          : <PilotWorkspace module={module} onLogout={onLogout} markRevision={markRevision} showMarks={showMarks} />}
      </>;
    }
  } else if (page.kind === 'help') {
    pageTitle = 'Ajuda';
    content = <HelpPage key={helpOrigin} origin={helpOrigin} />;
  } else if (page.kind === 'future') {
    pageTitle = futurePageTitles[page.area];
    content = page.area === 'biblioteca' && legacyView
      ? <RevisionsPage key={hash} guardRef={bomGuard} workspaceId={new URLSearchParams(hash.split('?')[1]).get('artigo')}
          canEditBom={identity.is_superadmin || hasGlobal('library.bom')}
          canEdit={identity.is_superadmin || hasGlobal('technical.edit')}
          canApprove={identity.is_superadmin || hasGlobal('revision.validate')} refresh={refreshSettings} />
      : page.area === 'lojas-zonas' && legacyView
      ? <ProjectZonesPage canWrite={identity.is_superadmin || hasGlobal('projects.zones') || hasGlobal('projects.edit') || (initialIdentity.profile_actions === undefined && identity.can_write_articles)} refresh={refreshSettings} />
      : <FutureWorkspacePage area={page.area} />;
  } else if (page.kind === 'import-preview' ? canPreviewImport
    : page.kind === 'settings' ? canManageSettings : identity.is_superadmin) {
    pageTitle = page.kind === 'admin' ? 'Administração'
      : page.kind === 'settings' ? 'Definições'
      : 'Assistente de importação';
    content = page.kind === 'admin' ? <AdminPage section={page.section} />
      : page.kind === 'settings' ? <SettingsPage section={page.section} refresh={refreshSettings}
          canRouting={canRouting} canProjectTypes={canProjectTypes} canCustomers={canCustomers} />
      : <ImportWizardPreview />;
  } else {
    pageTitle = 'Acesso reservado';
    content = <WorkspacePageFrame title="Acesso reservado">
      <p>Esta página requer permissões adicionais.</p>
      <a className="workspace-back" href={'#' + (allowedModules?.[0] ?? module)}>Voltar ao módulo</a>
    </WorkspacePageFrame>;
  }

  return <>
    <div className="lacoste-workspace" data-navigation-expanded={navigationExpanded}>
      <aside className="module-sidebar" onKeyDown={event => {
        if (event.key === 'Escape' && navigationExpanded) {
          setNavigationExpanded(false);
          navigationToggle.current?.focus();
        }
      }}>
        <button ref={navigationToggle} className="sidebar-toggle" type="button"
          aria-label={navigationExpanded ? 'Recolher navegação' : 'Expandir navegação'}
          aria-expanded={navigationExpanded} aria-controls="workspace-modules"
          onClick={() => setNavigationExpanded(expanded => !expanded)}>
          <SidebarIcon expanded={navigationExpanded} />
        </button>
        <nav id="workspace-modules" aria-label="Navegação principal">
          <ModuleLinks activeModule={activeModule} allowedModules={allowedModules} hash={hash} canPreviewImport={canPreviewImport} expanded={navigationExpanded} />
        </nav>
        <FutureLinks hash={hash} allowedAreas={allowedFutureAreas} />
        <SidebarActions canBackup={canBackup} loggingOut={loggingOut} canManageAccess={identity.is_superadmin}
          canManageSettings={canManageSettings} expanded={navigationExpanded} activePage={page?.kind}
          openData={openData} endSession={() => void endSession()} />
      </aside>
      <header className="top"><div className="top-in">
        <button ref={mobileToggle} className="sidebar-toggle mobile-sidebar-toggle" type="button"
          aria-label="Abrir navegação" aria-expanded={mobileMenuOpen} aria-controls="workspace-mobile-menu"
          onClick={() => {
            mobileMenu.current?.showModal();
            setMobileMenuOpen(true);
          }}>
          <SidebarIcon expanded={false} />
        </button>
        <div className="brand"><BrandLogo darkSurface />
          <div className="bt"><span className="sup">Gestão de</span><h1>Projeto</h1></div>
        </div>
        <h2 id="workspace-title" className="top-page-title" tabIndex={-1}>{pageTitle}</h2>
        <div className="top-tools">
          <a className="theme-toggle help-open"
            href={page?.kind === 'help' ? hash : '#ajuda?origem=' + encodeURIComponent(hash || '#' + module)}
            aria-label="Abrir ajuda" title="Ajuda" aria-current={page?.kind === 'help' ? 'page' : undefined}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"
              strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="12" cy="12" r="9" /><path d="M9.6 9a2.5 2.5 0 0 1 4.8 1c0 1.7-2.4 2-2.4 4M12 17.5h.01" />
            </svg>
          </a>
          <ThemeSelect />
        </div>
        <div className="top-session">
          <div id="sync" className="sync" role="status"><span>{legacyView ? 'A ligar…' : 'Âmbito da conta'}</span><i aria-hidden="true" /></div>
          <CurrentAccount identity={identity} />
        </div>
      </div></header>
      <nav className="bnav" aria-label="Navegação principal">
        <ModuleLinks activeModule={activeModule} allowedModules={allowedModules} mobile />
      </nav>
      <main id="main">
        {logoutError && <p role="alert">Não foi possível terminar sessão. Tente novamente.</p>}
        <TopBarTitleContext.Provider value={true}>{content}</TopBarTitleContext.Provider>
      </main>
    </div>
    {markNotice && <div key={markNotice.id} className={markNotice.error ? 'mark-notice' : 'mark-notice auto'} role={markNotice.error ? 'alert' : 'status'}>
      {markNotice.message}{markNotice.error && <> <button type="button" className="btn sm" onClick={() => setMarkNotice(undefined)}>Fechar</button></>}
    </div>}
    <dialog ref={mobileMenu} id="workspace-mobile-menu" className="mobile-sidebar" aria-label="Menu de navegação"
      onClick={event => {
        if (event.target === event.currentTarget) closeMobileMenu();
      }}
      onClose={() => {
        setMobileMenuOpen(false);
        mobileToggle.current?.focus();
      }}>
      <div className="mobile-sidebar-content">
        <div className="mobile-sidebar-header">
          <button className="sidebar-toggle" type="button" aria-label="Fechar navegação" onClick={closeMobileMenu}>
            <SidebarIcon expanded />
          </button>
          <CurrentAccount identity={identity} />
        </div>
        <nav aria-label="Navegação lateral">
          <ModuleLinks activeModule={activeModule} allowedModules={allowedModules} hash={hash} canPreviewImport={canPreviewImport} expanded onSelect={closeMobileMenu} />
        </nav>
        <FutureLinks hash={hash} allowedAreas={allowedFutureAreas} onSelect={closeMobileMenu} />
        <SidebarActions canBackup={canBackup} loggingOut={loggingOut} canManageAccess={identity.is_superadmin}
          canManageSettings={canManageSettings} expanded
          activePage={page?.kind} onSelect={closeMobileMenu}
          openData={() => { closeMobileMenu(); openData(); }}
          endSession={() => { closeMobileMenu(); void endSession(); }} />
      </div>
    </dialog>
    {markSelection && <MarksDialog selection={markSelection} manage={canAssignPole}
      onSaved={refreshMarks} close={() => setMarkSelection(null)} />}
    {canBackup && backupPlatform && <BackupDialog platform={backupPlatform} close={() => setBackupPlatform(null)} />}
    <div id="modal-root" />
    <div id="viewer-root" />
    <div id="drawing-overlay">
      {viewer && <DrawingViewer articleId="" reference={viewer.reference} selection={viewer.selection}
        resolveUrl={(drawing) => fileUrl(drawing.id)} onPrint={viewer.print} close={() => {
          document.querySelector('#choice-root')?.remove();
          setViewer(null);
        }} />}
    </div>
  </>;
}
