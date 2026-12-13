import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';

import { logout, type Identity } from '../catalogue/api';
import { DrawingViewer } from '../catalogue/Drawings';
import { AdminDialog } from './AdminDialog';
import { BackupDialog } from './BackupDialog';
import { renderMarkup } from './markup';
import { createPlatform, fileUrl, type Platform } from './platform';
import { mountWorkflows, type WorkspaceModule, type WorkspaceViewer } from './workflows';

const navigation = [
  ['lojas', 'Lojas', 'Lojas', 'M3 9l1.5-5h15L21 9M4 9v11h16V9M9 20v-6h6v6'],
  ['fabrico', 'Fabrico', 'Fabrico', 'M3 21V10l5 3V10l5 3V6l8 4v11z M8 21v-3M13 21v-3M18 21v-3'],
  ['biblioteca', 'Biblioteca de artigos', 'Artigos', 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z'],
  ['producao', 'Produção', 'Produção', 'M8 6h13M8 12h13M8 18h13 M3 6h.01M3 12h.01M3 18h.01'],
] as const;

function ModuleLinks({ activeModule, mobile = false, onSelect }: {
  activeModule: WorkspaceModule; mobile?: boolean; onSelect?: () => void;
}) {
  return navigation.map(([id, title, shortLabel, path]) => <a
    key={id}
    href={'#' + id}
    aria-label={title}
    aria-current={activeModule === id ? 'location' : undefined}
    onClick={onSelect}
  >
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={path} /></svg>
    <span className="module-label" aria-hidden="true">{mobile ? shortLabel : title}</span>
  </a>);
}

function SidebarIcon({ expanded }: { expanded: boolean }) {
  return <svg viewBox="0 0 28 24" fill="none" stroke="currentColor" strokeWidth="1.75"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="2" y="4" width="17" height="16" rx="2" />
    <path d="M8 4v16" />
    <path d={expanded ? 'm26 9-3 3 3 3' : 'm23 9 3 3-3 3'} />
  </svg>;
}

function SidebarActions({ canWrite, loggingOut, openAdmin, openData, endSession }: {
  canWrite: boolean; loggingOut: boolean; openAdmin?: () => void; openData: () => void; endSession: () => void;
}) {
  return <div className="sidebar-actions" role="group" aria-label="Ações da aplicação">
    {openAdmin && <button className="sidebar-action" type="button" aria-label="Administração" onClick={openAdmin}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
        strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M12 22s7-3 7-10V5l-7-3-7 3v7c0 7 7 10 7 10Z" />
        <path d="m9 12 2 2 4-4" />
      </svg>
      <span className="module-label" aria-hidden="true">Administração</span>
    </button>}
    <button className="sidebar-action" type="button" aria-label="Dados" aria-disabled={!canWrite}
      onClick={canWrite ? openData : undefined}>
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
  </div>;
}

export function LacosteWorkspace({ identity, onLogout }: { identity: Identity; onLogout: () => void }) {
  const [view, setView] = useState<{ revision: number; content: ReactNode }>({
    revision: 0, content: <div className="empty"><h3>A carregar dados…</h3></div>,
  });
  const [viewer, setViewer] = useState<WorkspaceViewer | null>(null);
  const [logoutError, setLogoutError] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [navigationExpanded, setNavigationExpanded] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [activeModule, setActiveModule] = useState<WorkspaceModule>('lojas');
  const navigationToggle = useRef<HTMLButtonElement>(null);
  const mobileToggle = useRef<HTMLButtonElement>(null);
  const mobileMenu = useRef<HTMLDialogElement>(null);
  const platformRef = useRef<Platform | null>(null);
  const [backupPlatform, setBackupPlatform] = useState<Platform | null>(null);
  const [adminOpen, setAdminOpen] = useState(false);

  useEffect(() => {
    const platform = createPlatform(identity, onLogout);
    platformRef.current = platform;
    const workflow = mountWorkflows({
      platform, canWrite: identity.can_write_articles, myId: identity.user.id,
      showModule: setActiveModule,
      showContent(markup) {
        const content = renderMarkup(markup);
        flushSync(() => setView(previous => ({ revision: previous.revision + 1, content })));
      },
      showViewer: setViewer,
    });
    const diagnostic = window as Window & { lacosteTrial?: unknown };
    if (import.meta.env.DEV && new URLSearchParams(location.search).has('ensaio')) diagnostic.lacosteTrial = workflow.inspect;
    return () => {
      platformRef.current = null;
      platform.close();
      workflow.close();
      delete diagnostic.lacosteTrial;
    };
  }, [identity, onLogout]);

  useEffect(() => {
    const narrow = window.matchMedia('(max-width:860px)');
    function closeOnDesktop(event: MediaQueryListEvent) {
      if (!event.matches && mobileMenu.current?.open) mobileMenu.current.close();
    }
    narrow.addEventListener('change', closeOnDesktop);
    return () => narrow.removeEventListener('change', closeOnDesktop);
  }, []);

  async function endSession() {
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
          <ModuleLinks activeModule={activeModule} />
        </nav>
        <SidebarActions canWrite={identity.can_write_articles} loggingOut={loggingOut}
          openAdmin={identity.is_superadmin ? () => setAdminOpen(true) : undefined}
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
        <div className="brand"><span className="logo" aria-hidden="true">M6</span>
          <div className="bt"><span className="sup">Média 6 · Projeto</span><h1>Lacoste</h1></div>
          <span className="brandlogo"><img src="/lacoste-logo.png" alt="Lacoste" /></span>
          <span className="sub">Gestão de Projectos</span>
        </div>
        <div id="sync" className="sync"><i aria-hidden="true" /><span>A ligar…</span></div>
      </div></header>
      <nav className="bnav" aria-label="Navegação principal">
        <ModuleLinks activeModule={activeModule} mobile />
      </nav>
      <main id="main">
        {logoutError && <p role="alert">Não foi possível terminar sessão. Tente novamente.</p>}
        <Fragment key={view.revision}>{view.content}</Fragment>
      </main>
    </div>
    <dialog ref={mobileMenu} id="workspace-mobile-menu" className="mobile-sidebar" aria-label="Menu de navegação"
      onClick={event => {
        if (event.target === event.currentTarget) closeMobileMenu();
      }}
      onClose={() => {
        setMobileMenuOpen(false);
        mobileToggle.current?.focus();
      }}>
      <div className="mobile-sidebar-content">
        <button className="sidebar-toggle" type="button" aria-label="Fechar navegação" onClick={closeMobileMenu}>
          <SidebarIcon expanded />
        </button>
        <nav aria-label="Navegação lateral">
          <ModuleLinks activeModule={activeModule} onSelect={closeMobileMenu} />
        </nav>
        <SidebarActions canWrite={identity.can_write_articles} loggingOut={loggingOut}
          openAdmin={identity.is_superadmin ? () => { closeMobileMenu(); setAdminOpen(true); } : undefined}
          openData={() => { closeMobileMenu(); openData(); }}
          endSession={() => { closeMobileMenu(); void endSession(); }} />
      </div>
    </dialog>
    {backupPlatform && <BackupDialog platform={backupPlatform} close={() => setBackupPlatform(null)} />}
    {identity.is_superadmin && adminOpen && <AdminDialog close={() => setAdminOpen(false)} />}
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
