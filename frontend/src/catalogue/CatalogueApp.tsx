import { useEffect, useState } from 'react';
import { ApiError, type Article, type ArticleCard, type Identity, listArticles, logout, readArticle, whoAmI } from './api';
import { ArticleDetail } from './ArticleDetail';
import { Thumbnail } from './Drawings';
import { Login } from './Login';

const routes = [
  { id: 'lojas', label: 'Lojas', mobile: 'Lojas', path: 'M3 9l1.5-5h15L21 9M4 9v11h16V9M9 20v-6h6v6' },
  { id: 'fabrico', label: 'Fabrico', mobile: 'Fabrico', path: 'M3 21V10l5 3V10l5 3V6l8 4v11z M8 21v-3M13 21v-3M18 21v-3' },
  { id: 'biblioteca', label: 'Biblioteca de artigos', mobile: 'Artigos', path: 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z' },
  { id: 'producao', label: 'Produção', mobile: 'Produção', path: 'M8 6h13M8 12h13M8 18h13 M3 6h.01M3 12h.01M3 18h.01' },
];

function Navigation({ mobile }: { mobile?: boolean }) {
  return <nav className={mobile ? 'bnav' : 'tabs'} aria-label={mobile ? 'Navegação' : 'Navegação principal'}>
    {routes.map(({ id, label, mobile: shortLabel, path }) => <a
      key={id}
      href={id === 'biblioteca' ? '#biblioteca' : undefined}
      aria-current={id === 'biblioteca' ? 'page' : undefined}
      aria-disabled={id !== 'biblioteca' || undefined}
      className={id === 'biblioteca' ? 'on' : ''}
      title={id !== 'biblioteca' ? 'Migração pendente' : undefined}>
      {mobile && <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
        strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={path} /></svg>}
      {mobile ? shortLabel : label}
    </a>)}
  </nav>;
}

function Library({ articles }: { articles: ArticleCard[] }) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('');
  const categories = [...new Set(articles.map((article) => article.category).filter(Boolean))].sort();
  const term = query.toLowerCase();
  const results = articles.filter((article) =>
    (!category || article.category === category)
    && (!term || [article.reference, article.name, article.category, article.description, ...article.search_terms]
      .join(' ').toLowerCase().includes(term)))
    .sort((left, right) => left.reference.localeCompare(right.reference, 'pt', { numeric: true }));

  return <>
    <div className="bar">
      <h2>Biblioteca de artigos</h2><span className="muted">{articles.length} artigos</span><span className="grow" />
      <input className="in search" aria-label="Pesquisar artigos" placeholder="Procurar referência, nome ou peça…"
        value={query} onChange={(event) => setQuery(event.target.value)} />
      {categories.length > 0 && <select className="in" aria-label="Categoria" value={category} onChange={(event) => setCategory(event.target.value)}>
        <option value="">Todas as categorias</option>
        {categories.map((name) => <option key={name}>{name}</option>)}
      </select>}
      {['Importar pasta de referências', 'Tipos de placa', 'Gama operatória automática', 'Importar Excel', '+ Novo artigo'].map((label, index) =>
        <button className={'btn' + (index === 4 ? ' pri' : '')} key={label} disabled title="Migração pendente">{label}</button>)}
    </div>
    {results.length
      ? <div className="grid">{results.map((article) =>
          <a className="card art" key={article.id} href={'#artigo-' + article.id}>
            <div className="thumb"><Thumbnail articleId={article.id} drawing={article.thumbnail} /></div>
            <div className="meta"><span className="ref">{article.reference}</span><span className="nm">{article.name}</span>
              <span className="ft"><span>{article.component_count} componentes</span><span>0 lojas</span>
                {article.category && <span>{article.category}</span>}</span>
            </div>
          </a>)}</div>
      : <div className="card empty"><h3>{articles.length ? 'Nenhum artigo encontrado' : 'A biblioteca está vazia'}</h3>
          {articles.length > 0 && <p>Experimente outra pesquisa.</p>}</div>}
  </>;
}

function Page({ articleId, onUnauthorized }: { articleId: string | null; onUnauthorized: () => void }) {
  const [data, setData] = useState<ArticleCard[] | Article | null>(null);
  const [error, setError] = useState<number | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const pending = articleId ? readArticle(articleId, controller.signal) : listArticles(controller.signal);
    void pending.then(setData).catch((failure: unknown) => {
      if (controller.signal.aborted) return;
      if (failure instanceof ApiError && failure.status === 401) onUnauthorized();
      else setError(failure instanceof ApiError ? failure.status : 0);
    });
    return () => controller.abort();
  }, [articleId, onUnauthorized]);

  if (error !== null) return <div className="card empty">
    <h3>{error === 404 || error === 422 ? 'Artigo não encontrado' : 'Não foi possível carregar os dados.'}</h3>
    <a className="btn" href="#biblioteca">Voltar à biblioteca</a>
  </div>;
  if (!data) return <div className="empty"><h3>A carregar dados…</h3></div>;
  return Array.isArray(data) ? <Library articles={data} /> : <ArticleDetail article={data} />;
}

function currentArticle() {
  const prefix = '#artigo-';
  return window.location.hash.startsWith(prefix) ? window.location.hash.slice(prefix.length) : null;
}

function Catalogue({ onLogout }: { onLogout: () => void }) {
  const [articleId, setArticleId] = useState(currentArticle);
  const [logoutError, setLogoutError] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    function route() {
      setArticleId(currentArticle());
      window.scrollTo(0, 0);
    }
    window.addEventListener('hashchange', route);
    return () => window.removeEventListener('hashchange', route);
  }, []);

  async function endSession() {
    setBusy(true);
    setLogoutError(false);
    try {
      await logout();
      onLogout();
    } catch {
      setLogoutError(true);
    } finally {
      setBusy(false);
    }
  }

  return <>
    <header className="top"><div className="top-in">
      <div className="brand"><span className="logo" aria-hidden="true">M6</span>
        <div className="bt"><span className="sup">Média 6 · Projeto</span><h1>Lacoste</h1></div>
        <span className="brandlogo"><img src="/lacoste-logo.png" alt="Lacoste" /></span>
        <span className="sub">Gestão de Projectos</span>
      </div>
      <Navigation />
      <button type="button" className="btn sm data-menu" title="Migração pendente" disabled>Dados</button>
      <button type="button" className="btn sm" disabled={busy} onClick={() => void endSession()}>Terminar sessão</button>
      <div className="sync ok"><i aria-hidden="true" /><span>Sessão ativa</span></div>
    </div></header>
    <Navigation mobile />
    <main id="main">
      {logoutError && <p role="alert">Não foi possível terminar sessão. Tente novamente.</p>}
      <Page key={articleId ?? 'biblioteca'} articleId={articleId} onUnauthorized={onLogout} />
    </main>
  </>;
}

export function CatalogueApp() {
  const [identity, setIdentity] = useState<Identity | null | undefined>();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    void whoAmI(controller.signal).then(setIdentity).catch((error: unknown) => {
      if (controller.signal.aborted) return;
      if (error instanceof ApiError && error.status === 401) setIdentity(null);
      else setFailed(true);
    });
    return () => controller.abort();
  }, []);

  function signedIn(session: Identity) {
    window.history.replaceState(null, '', '/' + (currentArticle() ? window.location.hash : '#biblioteca'));
    setIdentity(session);
  }

  function signedOut() {
    window.history.replaceState(null, '', '/login');
    setIdentity(null);
  }

  if (failed) return <main className="empty"><p role="alert">Não foi possível verificar a sessão.</p>
    <button className="btn" onClick={() => window.location.reload()}>Tentar novamente</button></main>;
  if (identity === undefined) return <main className="empty">A carregar dados…</main>;
  return identity
    ? <Catalogue onLogout={signedOut} />
    : <Login onLogin={signedIn} />;
}
