import { frontendConfig } from '../services/config';
import type { FetchSystemOptions } from '../services/systemApi';
import { SystemStatusPanel } from '../components/SystemStatusPanel';

interface PlannedModuleInfo {
  readonly id: string;
  readonly name: string;
  readonly milestone: string;
  readonly summary: string;
}

const PLANNED_MODULES: readonly PlannedModuleInfo[] = [
  {
    id: 'projects',
    name: 'Projetos',
    milestone: 'M2 (FAM-020)',
    summary: 'Criação de projetos, árvore livre de zonas, prazos, prioridades e linhas de fornecimento.',
  },
  {
    id: 'library',
    name: 'Biblioteca',
    milestone: 'M2 (FAM-021–025)',
    summary: 'Biblioteca híbrida FAMO, BOM multinível, revisões imutáveis após aprovação e importação LM.',
  },
  {
    id: 'manufacturing',
    name: 'Fabrico',
    milestone: 'M3 (FAM-030–036)',
    summary: 'Percursos operacionais, libertações parciais, regra RF-CORTE-001 e exportação XLSX.',
  },
  {
    id: 'production',
    name: 'Produção',
    milestone: 'M4 (FAM-040–048)',
    summary: 'Fila de trabalho em terminal tátil, picagens OK/NOK, ocorrências, bloqueios e refabrico.',
  },
];

interface OverviewPageProps {
  apiOptions?: FetchSystemOptions;
}

export function OverviewPage({ apiOptions }: OverviewPageProps) {
  return (
    <>
      <section className="page-hero" aria-labelledby="titulo-pagina-inicial">
        <div>
          <h1 id="titulo-pagina-inicial" className="page-title">
            Gestão de Projetos
          </h1>
          <p className="page-lead">
            Fundação do frontend da plataforma interna FAMO para acompanhamento do ciclo
            técnico e produtivo do MVP. Os módulos de negócio serão disponibilizados de forma
            incremental nas próximas etapas do roadmap.
          </p>
        </div>

        <div className="version-meta">
          <span className="meta-chip">MVP alvo: v{frontendConfig.appVersion}</span>
          <span className="meta-chip">Fase: FAM-011B</span>
          <span className="meta-chip">Ambiente: {frontendConfig.appEnv}</span>
        </div>
      </section>

      <SystemStatusPanel apiOptions={apiOptions} />

      <section className="section-block" aria-labelledby="titulo-modulos-previstos">
        <div className="section-header">
          <div>
            <h2 id="titulo-modulos-previstos" className="section-title">
              Módulos previstos no MVP
            </h2>
            <p className="section-subtitle">
              Módulos estruturais planeados no roadmap; encontram-se indisponíveis até à
              conclusão das respetivas fases de implementação.
            </p>
          </div>
        </div>

        <div className="modules-grid">
          {PLANNED_MODULES.map((mod) => (
            <article key={mod.id} className="card" aria-labelledby={`mod-${mod.id}`}>
              <div className="card-header">
                <h3 id={`mod-${mod.id}`} className="card-title">
                  {mod.name}
                </h3>
                <span className="status-badge status-badge--neutral">Indisponível</span>
              </div>
              <p className="card-description">{mod.summary}</p>
              <p className="status-note mono">Previsto em: {mod.milestone}</p>
            </article>
          ))}
        </div>
      </section>
    </>
  );
}
