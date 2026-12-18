import { useContext, useId, useRef, useState, type ReactNode } from 'react';

import { TopBarTitleContext } from './topBarTitle';
import { futurePageTitles, moduleSections, moduleSubmenus, type FuturePage, type WorkspaceModule } from './workspaceRoutes';

export function WorkspacePageFrame({ title, children }: { title: string; children: ReactNode }) {
  const inTopBar = useContext(TopBarTitleContext);
  return <section className="workspace-page" aria-labelledby={inTopBar ? 'workspace-title' : 'workspace-page-title'}>
    {!inTopBar && <h2 id="workspace-page-title" tabIndex={-1}>{title}</h2>}
    {children}
  </section>;
}

export function PreparedSection({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return <section className="card prepared-section" aria-labelledby={id}>
    <div className="bar"><h3 id={id}>{title}</h3><span className="pill">Em preparação</span></div>
    <p>{children}</p>
  </section>;
}

const futureContent = {
  inicio: {
    title: futurePageTitles.inicio,
    sections: [
      ['Estado dos projetos', 'Consultar o estado dos projetos, o trabalho pendente e os bloqueios.'],
    ],
  },
  lojas: {
    title: moduleSections.lojas.title, parent: 'lojas',
    sections: [
      ['Zonas', 'Organizar as áreas de cada projeto e as respetivas linhas de fornecimento.'],
      ['Documentação', 'Consultar a documentação técnica nas zonas e no projeto.'],
    ],
  },
  'lojas-zonas': {
    title: 'Zonas', parent: 'lojas',
    sections: [
      ['Zonas', 'Organizar as áreas de cada projeto e as respetivas linhas de fornecimento.'],
    ],
  },
  'lojas-documentacao': {
    title: 'Documentação', parent: 'lojas',
    sections: [
      ['Documentação', 'Consultar a documentação técnica nas zonas e no projeto.'],
    ],
  },
  biblioteca: {
    title: moduleSections.biblioteca.title, parent: 'biblioteca',
    sections: [
      ['BOM', 'Consultar a estrutura de materiais e componentes de um artigo.'],
      ['Revisões', 'Preparar, comparar e consultar revisões dos artigos.'],
    ],
  },
  fabrico: {
    title: moduleSections.fabrico.title, parent: 'fabrico',
    sections: [
      ['Ocorrências', 'Registar e acompanhar incidentes do fabrico.'],
      ['Tarefas', 'Consultar trabalhos atribuídos e o respetivo estado.'],
      ['Retrabalho', 'Acompanhar necessidades de retrabalho ligadas ao trabalho original.'],
    ],
  },
  'fabrico-ocorrencias': {
    title: 'Ocorrências', parent: 'fabrico',
    sections: [
      ['Ocorrências', 'Registar e acompanhar incidentes do fabrico.'],
    ],
  },
  'fabrico-tarefas': {
    title: 'Tarefas', parent: 'fabrico',
    sections: [
      ['Tarefas', 'Consultar trabalhos atribuídos e o respetivo estado.'],
    ],
  },
  'fabrico-retrabalho': {
    title: 'Retrabalho', parent: 'fabrico',
    sections: [
      ['Retrabalho', 'Acompanhar necessidades de retrabalho ligadas ao trabalho original.'],
    ],
  },
  producao: {
    title: moduleSections.producao.title, parent: 'producao',
    sections: [
      ['Libertação', 'Confirmar as necessidades e as operações elegíveis antes de libertar trabalho.'],
      ['Prioridades', 'Organizar a sequência do trabalho libertado.'],
      ['Lotes', 'Consultar os grupos de trabalho e acompanhar a execução.'],
    ],
  },
  'producao-libertacao': {
    title: 'Libertação', parent: 'producao',
    sections: [
      ['Libertação', 'Confirmar as necessidades e as operações elegíveis antes de libertar trabalho.'],
    ],
  },
  'producao-prioridades': {
    title: 'Prioridades', parent: 'producao',
    sections: [
      ['Prioridades', 'Organizar a sequência do trabalho libertado.'],
    ],
  },
  'producao-lotes': {
    title: 'Lotes', parent: 'producao',
    sections: [
      ['Lotes', 'Consultar os grupos de trabalho e acompanhar a execução.'],
    ],
  },
  logistica: {
    title: 'Logística',
    sections: [
      ['Transferências', 'Acompanhar saídas e receções entre polos.'],
      ['Embalagem', 'Organizar volumes e listas de embalagem.'],
      ['Expedição', 'Preparar o carregamento e acompanhar as saídas.'],
    ],
  },
  instalacao: {
    title: 'Instalação',
    sections: [
      ['Acompanhamento da instalação', 'Consultar trabalhos em obra e acompanhar quantidades instaladas.'],
    ],
  },
} satisfies Record<FuturePage, { title: string; parent?: WorkspaceModule; sections: string[][] }>;

const moduleNames: Record<WorkspaceModule, string> = {
  lojas: 'Projetos', biblioteca: 'Biblioteca de artigos', fabrico: 'Fabrico', producao: 'Produção',
};

export function FutureWorkspacePage({ area }: { area: FuturePage }) {
  const content = futureContent[area];
  return <WorkspacePageFrame title={content.title}>
    {'parent' in content && <a className="workspace-back" href={'#' + content.parent}>Voltar a {moduleNames[content.parent]}</a>}
    <div className="prepared-grid">
      {content.sections.map(([title, description]) => <PreparedSection key={title} title={title}>{description}</PreparedSection>)}
    </div>
    {area === 'logistica' && <p>Os envios para Polo 1 continuam disponíveis em <a href="#fabrico">Fabrico</a>.</p>}
  </WorkspacePageFrame>;
}

export function ModuleSectionLinks({ module }: { module: WorkspaceModule }) {
  if (moduleSubmenus[module]?.length) return null;
  const section = moduleSections[module];
  return <nav className="workspace-sections module-section-links" aria-label="Secções do módulo">
    <a className="btn sm" href={'#' + section.path}>{section.title}</a>
  </nav>;
}

const importSteps = [
  ['Origem', 'Escolher a pasta ou os ficheiros técnicos a importar.'],
  ['Mapeamento', 'Relacionar os campos da origem com os dados do artigo.'],
  ['Pré-visualização', 'Rever os dados propostos e as validações antes de confirmar.'],
  ['Resultado', 'Consultar o resumo da importação e identificar linhas a rever.'],
] as const;

export function ImportWizardPreview() {
  const [step, setStep] = useState(0);
  const stepHeading = useRef<HTMLHeadingElement>(null);
  const [title, description] = importSteps[step];

  function move(next: number) {
    setStep(next);
    window.requestAnimationFrame(() => stepHeading.current?.focus());
  }

  return <WorkspacePageFrame title="Assistente de importação">
    <p>Pré-visualização do percurso. A importação atual continua disponível na Biblioteca.</p>
    <ol className="import-steps" aria-label="Etapas da importação">
      {importSteps.map(([label], index) => <li key={label} aria-current={index === step ? 'step' : undefined}>{label}</li>)}
    </ol>
    <section className="card prepared-section" aria-labelledby="import-step-title">
      <div className="bar"><h3 ref={stepHeading} id="import-step-title" tabIndex={-1}>{title}</h3>
        <span className="pill">Em preparação</span></div>
      <p>{description}</p>
      <div className="bar import-controls">
        <a className="btn" href="#biblioteca">Voltar à Biblioteca</a>
        <span className="grow" />
        <button type="button" className="btn" disabled={step === 0} onClick={() => move(step - 1)}>Anterior</button>
        <button type="button" className="btn pri" disabled={step === importSteps.length - 1} onClick={() => move(step + 1)}>Seguinte</button>
      </div>
    </section>
  </WorkspacePageFrame>;
}
