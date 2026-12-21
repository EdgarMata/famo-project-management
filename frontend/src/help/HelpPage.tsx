import { useRef, useState } from 'react';

import general from './manual/ajuda.md?raw';
import admin from './manual/administracao.md?raw';
import library from './manual/biblioteca.md?raw';
import settings from './manual/definicoes.md?raw';
import factory from './manual/fabrico.md?raw';
import firstSteps from './manual/primeiros-passos.md?raw';
import production from './manual/producao.md?raw';
import projects from './manual/projetos.md?raw';
import prepared from './manual/em-preparacao.md?raw';
import { Markdown } from './markdown';

const topics = [
  { id: 'primeiros-passos', title: 'Primeiros passos', content: firstSteps },
  { id: 'projetos', title: 'Projetos', content: projects },
  { id: 'biblioteca', title: 'Biblioteca de artigos', content: library },
  { id: 'fabrico', title: 'Fabrico e picagens', content: factory },
  { id: 'producao', title: 'Produção', content: production },
  { id: 'administracao', title: 'Administração', content: admin },
  { id: 'definicoes', title: 'Definições', content: settings },
  { id: 'em-preparacao', title: 'Páginas em preparação', content: prepared },
  { id: 'ajuda', title: 'Usar a ajuda', content: general },
] as const;

type TopicId = typeof topics[number]['id'];

function topicForPage(hash: string): TopicId {
  if (hash.startsWith('#administracao')) return 'administracao';
  if (hash.startsWith('#definicoes')) return 'definicoes';
  if (hash === '#inicio' || hash === '#logistica' || hash === '#instalacao'
    || hash === '#lojas/documentacao' || hash === '#lojas/zonas-e-documentacao'
    || hash === '#biblioteca/bom-e-revisoes') return 'em-preparacao';
  if (hash.startsWith('#biblioteca') || hash.startsWith('#artigo-')) return 'biblioteca';
  if (hash.startsWith('#fabrico/')) return 'em-preparacao';
  if (hash.startsWith('#fabrico')) return 'fabrico';
  if (hash.startsWith('#producao/')) return 'em-preparacao';
  if (hash.startsWith('#producao')) return 'producao';
  return 'projetos';
}

const searchable = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export function HelpPage({ origin }: { origin: string }) {
  const article = useRef<HTMLElement>(null);
  const [selected, setSelected] = useState<TopicId>(() => topicForPage(origin));
  const [query, setQuery] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);
  const topic = topics.find(item => item.id === selected) ?? topics[0];
  const term = searchable(query.trim());
  const matches = topics.filter(item => searchable(item.title + ' ' + item.content).includes(term));

  return <section className="help-page" aria-label="Manual de ajuda">
    <header className="help-header">
      <p>Encontre orientações para utilizar a aplicação.</p>
      <a className="btn" href={origin}>Voltar à página anterior</a>
    </header>
      <div className="help-layout">
        <article ref={article} className="help-article" aria-label="Conteúdo da ajuda" tabIndex={-1}>
          <Markdown source={topic.content} />
        </article>
        <aside className="help-aside">
          <button type="button" className="btn help-menu-toggle" aria-expanded={menuOpen}
            aria-controls="help-topics" onClick={() => setMenuOpen(open => !open)}>
            {menuOpen ? 'Fechar tópicos' : 'Tópicos e pesquisa'}
          </button>
          <div id="help-topics" className="help-topics" data-open={menuOpen}>
            <label htmlFor="help-search">Pesquisar na ajuda</label>
            <input id="help-search" className="in" type="search" value={query}
              onChange={event => setQuery(event.currentTarget.value)} placeholder="Pesquisar tópicos…" />
            <nav aria-label="Tópicos de ajuda">
              {matches.map(item => <button key={item.id} type="button"
                aria-current={item.id === selected ? 'page' : undefined}
                onClick={() => { setSelected(item.id); setMenuOpen(false); article.current?.focus(); }}>
                {item.title}
              </button>)}
            </nav>
            {matches.length === 0 && <p role="status">Nenhum tópico encontrado. Experimente outra pesquisa.</p>}
          </div>
        </aside>
      </div>
  </section>;
}
