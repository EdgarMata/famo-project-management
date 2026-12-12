import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';

import { logout, type Identity } from '../catalogue/api';
import { DrawingViewer } from '../catalogue/Drawings';
import { BackupDialog } from './BackupDialog';
import { renderMarkup } from './markup';
import { createPlatform, fileUrl, type Platform } from './platform';
import { mountWorkflows, type WorkspaceViewer } from './workflows';

const navigation = [
  ['lojas', 'Lojas', 'Lojas', 'M3 9l1.5-5h15L21 9M4 9v11h16V9M9 20v-6h6v6'],
  ['fabrico', 'Fabrico', 'Fabrico', 'M3 21V10l5 3V10l5 3V6l8 4v11z M8 21v-3M13 21v-3M18 21v-3'],
  ['biblioteca', 'Biblioteca de artigos', 'Artigos', 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z'],
  ['producao', 'Produção', 'Produção', 'M8 6h13M8 12h13M8 18h13 M3 6h.01M3 12h.01M3 18h.01'],
] as const;

export function LacosteWorkspace({ identity, onLogout }: { identity: Identity; onLogout: () => void }) {
  const [view, setView] = useState<{ revision: number; content: ReactNode }>({
    revision: 0, content: <div className="empty"><h3>A carregar dados…</h3></div>,
  });
  const [viewer, setViewer] = useState<WorkspaceViewer | null>(null);
  const [logoutError, setLogoutError] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const platformRef = useRef<Platform | null>(null);
  const [backupPlatform, setBackupPlatform] = useState<Platform | null>(null);

  useEffect(() => {
    const platform = createPlatform(identity, onLogout);
    platformRef.current = platform;
    const workflow = mountWorkflows({
      platform, canWrite: identity.can_write_articles, myId: identity.user.id,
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

  return <>
    <header className="top"><div className="top-in">
      <div className="brand"><span className="logo" aria-hidden="true">M6</span>
        <div className="bt"><span className="sup">Média 6 · Projeto</span><h1>Lacoste</h1></div>
        <span className="brandlogo"><img src="/lacoste-logo.png" alt="Lacoste" /></span>
        <span className="sub">Gestão de Projectos</span>
      </div>
      <nav id="tabs" className="tabs" aria-label="Navegação principal">
        {navigation.map(([id, title]) => <a key={id} href={'#' + id} data-v={id}>{title}</a>)}
      </nav>
      <button className="btn sm data-menu" type="button" disabled={!identity.can_write_articles}
        title="Importar e exportar a cópia completa" onClick={() => setBackupPlatform(platformRef.current)}>Dados</button>
      <button className="btn sm" type="button" disabled={loggingOut}
        onClick={() => void endSession()}>Terminar sessão</button>
      <div id="sync" className="sync"><i aria-hidden="true" /><span>A ligar…</span></div>
    </div></header>
    <nav id="bnav" className="bnav" aria-label="Navegação">
      {navigation.map(([id, , label, svg]) => <a key={id} href={'#' + id} data-v={id}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
          strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={svg} /></svg>
        {label}
      </a>)}
    </nav>
    <main id="main">
      {logoutError && <p role="alert">Não foi possível terminar sessão. Tente novamente.</p>}
      <Fragment key={view.revision}>{view.content}</Fragment>
    </main>
    {backupPlatform && <BackupDialog platform={backupPlatform} close={() => setBackupPlatform(null)} />}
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
