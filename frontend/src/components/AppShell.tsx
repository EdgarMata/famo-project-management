import { useState, type ReactNode } from 'react';
import { useTheme } from '../app/theme';
import { frontendConfig } from '../services/config';

export interface NavItemDefinition {
  readonly id: string;
  readonly label: string;
  readonly available: boolean;
  readonly statusLabel?: string;
}

export const PRIMARY_NAV_ITEMS: readonly NavItemDefinition[] = [
  { id: 'overview', label: 'Visão geral', available: true },
  { id: 'projects', label: 'Projetos', available: false, statusLabel: 'Em preparação' },
  { id: 'library', label: 'Biblioteca', available: false, statusLabel: 'Em preparação' },
  { id: 'manufacturing', label: 'Fabrico', available: false, statusLabel: 'Em preparação' },
  { id: 'production', label: 'Produção', available: false, statusLabel: 'Em preparação' },
];

function formatEnvironmentLabel(env: string): string {
  switch (env.toLowerCase()) {
    case 'development':
      return 'Desenvolvimento';
    case 'staging':
      return 'Staging';
    case 'production':
      return 'Produção';
    case 'test':
      return 'Teste';
    default:
      return env;
  }
}

export function AppShell({ children }: { children: ReactNode }) {
  const { theme, toggleTheme } = useTheme();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const envLabel = formatEnvironmentLabel(frontendConfig.appEnv);
  const nextThemeLabel = theme === 'light' ? 'Tema escuro' : 'Tema claro';

  return (
    <div className="app-shell">
      <a className="skip-link" href="#conteudo-principal">
        Saltar para o conteúdo principal
      </a>

      <header className="app-header">
        <div className="app-header-inner">
          <div className="brand-block">
            <span className="brand-mark" aria-label="FAMO">
              FAMO
            </span>
            <div className="brand-titles">
              <span className="brand-name">Gestão de Projetos</span>
              <span className="brand-subtitle">Plataforma interna industrial</span>
            </div>
          </div>

          <div className="header-controls">
            <span className="env-pill" aria-label={`Ambiente: ${envLabel}`}>
              {envLabel}
            </span>

            <button
              type="button"
              className="header-btn"
              onClick={toggleTheme}
              aria-label={`Alternar para ${nextThemeLabel.toLowerCase()}`}
              aria-pressed={theme === 'dark'}
            >
              {nextThemeLabel}
            </button>

            <button
              type="button"
              className="header-btn nav-toggle-btn"
              aria-expanded={mobileNavOpen}
              aria-controls="navegacao-principal"
              onClick={() => setMobileNavOpen((prev) => !prev)}
            >
              {mobileNavOpen ? 'Fechar menu' : 'Menu'}
            </button>
          </div>
        </div>
      </header>

      <nav
        id="navegacao-principal"
        aria-label="Navegação principal"
        className={`app-nav-bar${mobileNavOpen ? ' app-nav-bar--open' : ''}`}
      >
        <div className="app-nav-inner">
          <ul className="nav-list">
            {PRIMARY_NAV_ITEMS.map((item) => (
              <li key={item.id}>
                {item.available ? (
                  <button
                    type="button"
                    className="nav-item-btn nav-item-btn--active"
                    aria-current="page"
                    onClick={() => setMobileNavOpen(false)}
                  >
                    <span>{item.label}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    className="nav-item-btn nav-item-btn--disabled"
                    disabled
                    aria-disabled="true"
                    title={`${item.label} — módulo indisponível nesta fase`}
                  >
                    <span>{item.label}</span>
                    <span className="nav-item-tag">{item.statusLabel}</span>
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>
      </nav>

      <main id="conteudo-principal" className="app-main">
        {children}
      </main>

      <footer className="app-footer">
        <div className="app-footer-inner">
          <span>FAMO — Aplicação interna de gestão de projetos</span>
          <div className="footer-meta">
            <span>Versão v{frontendConfig.appVersion}</span>
            <span>Ambiente: {frontendConfig.appEnv}</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
