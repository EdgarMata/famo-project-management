import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import '@fontsource/ibm-plex-sans/400.css';
import '@fontsource/ibm-plex-sans/500.css';
import '@fontsource/ibm-plex-sans/600.css';
import '@fontsource/ibm-plex-sans-condensed/500.css';
import '@fontsource/ibm-plex-sans-condensed/600.css';
import '@fontsource/ibm-plex-sans-condensed/700.css';
import '@fontsource/ibm-plex-mono/400.css';
import '@fontsource/ibm-plex-mono/500.css';
import '@fontsource/ibm-plex-mono/600.css';

import './styles/lacoste.css';
import './styles/catalogue.css';

import { ThemeProvider } from './app/theme';
import { CatalogueApp } from './catalogue/CatalogueApp';
import { LacosteWorkspace } from './lacoste/LacosteWorkspace';

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error('Elemento #root não encontrado no documento HTML.');
}

const invitationToken = window.location.hash.startsWith('#convite=')
  ? window.location.hash.slice('#convite='.length)
  : undefined;
if (invitationToken !== undefined) {
  window.history.replaceState(null, '', '/login');
}

createRoot(rootElement).render(
  <StrictMode>
    <ThemeProvider>
      <CatalogueApp Workspace={LacosteWorkspace} invitationToken={invitationToken} />
    </ThemeProvider>
  </StrictMode>,
);
