import { BrandLogo } from '../components/BrandLogo';
import { ThemeSelect } from '../components/ThemeSelect';
import { type ComponentType, useCallback, useEffect, useState } from 'react';
import {
  ApiError, type Article, type ArticleCard, type ArticleFields, type Identity,
  copyArticle, createArticle, listArticles, logout, readArticle, removeArticle, updateArticle, whoAmI,
} from './api';
import { ArticleDetail } from './ArticleDetail';
import { type ArticleAction, ArticleForm, DeleteArticle } from './ArticleDialog';
import { Thumbnail } from './Drawings';
import { FirstPassword, Login } from './Login';
import { InvitationAcceptance } from './InvitationAcceptance';

const routes = [
  { id: 'lojas', label: 'Projetos', mobile: 'Projetos', path: 'M3 9l1.5-5h15L21 9M4 9v11h16V9M9 20v-6h6v6' },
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

function Library({ articles, canWrite, onCreate }: {
  articles: ArticleCard[];
  canWrite: boolean;
  onCreate: () => void;
}) {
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
      {['Importar pasta de referências', 'Tipos de placa', 'Gama operatória automática', 'Importar Excel'].map((label) =>
        <button className="btn" key={label} disabled title="Migração pendente">{label}</button>)}
      <button className="btn pri" disabled={!canWrite} onClick={onCreate}>+ Novo artigo</button>
    </div>
    {results.length
      ? <div className="grid">{results.map((article) =>
          <a className="card art" key={article.id} href={'#artigo-' + article.id}>
            <div className="thumb"><Thumbnail articleId={article.id} drawing={article.thumbnail} /></div>
            <div className="meta"><span className="ref">{article.reference}</span><span className="nm">{article.name}</span>
              <span className="ft"><span>{article.component_count} componentes</span><span>0 projetos</span>
                {article.category && <span>{article.category}</span>}</span>
            </div>
          </a>)}</div>
      : <div className="card empty"><h3>{articles.length ? 'Nenhum artigo encontrado' : 'A biblioteca está vazia'}</h3>
          {articles.length > 0 && <p>Experimente outra pesquisa.</p>}</div>}
  </>;
}

function Page({ articleId, canWrite, onUnauthorized }: {
  articleId: string | null;
  canWrite: boolean;
  onUnauthorized: () => void;
}) {
  const [action, setAction] = useState<ArticleAction | 'create' | null>(null);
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
  const close = () => setAction(null);
  if (Array.isArray(data)) {
    return <>
      <Library articles={data} canWrite={canWrite} onCreate={() => setAction('create')} />
      {canWrite && action === 'create' && <ArticleForm mode="create" close={close} onUnauthorized={onUnauthorized}
        save={async (fields) => {
          const saved = await createArticle(fields);
          close();
          window.location.hash = '#artigo-' + saved.id;
        }} />}
    </>;
  }

  const article = data;
  async function save(fields: ArticleFields) {
    if (action === 'duplicate') {
      const copy = await copyArticle(article.id, fields);
      close();
      window.location.hash = '#artigo-' + copy.id;
    } else {
      setData(await updateArticle(article.id, fields));
      close();
    }
  }

  return <>
    <ArticleDetail article={article} canWrite={canWrite} onAction={setAction} onChange={setData} onUnauthorized={onUnauthorized} />
    {canWrite && (action === 'edit' || action === 'duplicate') &&
      <ArticleForm mode={action} article={article} save={save} close={close} onUnauthorized={onUnauthorized} />}
    {canWrite && action === 'delete' && <DeleteArticle article={article} close={close} onUnauthorized={onUnauthorized}
      remove={async () => {
        await removeArticle(article.id);
        close();
        window.location.hash = '#biblioteca';
      }} />}
  </>;
}

function currentArticle() {
  const prefix = '#artigo-';
  return window.location.hash.startsWith(prefix) ? window.location.hash.slice(prefix.length) : null;
}

function Catalogue({ canWrite, onLogout }: { canWrite: boolean; onLogout: () => void }) {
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
      <div className="brand"><BrandLogo darkSurface />
        <div className="bt"><span className="sup">Gestão de</span><h1>Projeto</h1></div>
      </div>
      <Navigation />
      <button type="button" className="btn sm data-menu" title="Migração pendente" disabled>Dados</button>
      <button type="button" className="btn sm" disabled={busy} onClick={() => void endSession()}>Terminar sessão</button>
      <ThemeSelect />
      <div className="sync ok" role="status"><span>Sessão ativa</span><i aria-hidden="true" /></div>
    </div></header>
    <Navigation mobile />
    <main id="main">
      {logoutError && <p role="alert">Não foi possível terminar sessão. Tente novamente.</p>}
      <Page key={articleId ?? 'biblioteca'} articleId={articleId} canWrite={canWrite} onUnauthorized={onLogout} />
    </main>
  </>;
}

export function CatalogueApp({ Workspace, invitationToken }: {
  Workspace?: ComponentType<{ identity: Identity; onLogout: () => void }>;
  invitationToken?: string;
} = {}) {
  const [identity, setIdentity] = useState<Identity | null | undefined>();
  const [failed, setFailed] = useState(false);
  const [acceptedUsername, setAcceptedUsername] = useState('');
  const [pendingInvite, setPendingInvite] = useState(invitationToken);

  useEffect(() => {
    const controller = new AbortController();
    void whoAmI(controller.signal).then(setIdentity).catch((error: unknown) => {
      if (controller.signal.aborted) return;
      if (error instanceof ApiError && error.status === 401) setIdentity(null);
      else setFailed(true);
    });
    return () => controller.abort();
  }, [invitationToken]);

  function signedIn(session: Identity) {
    window.history.replaceState(null, '', '/' + window.location.search + (window.location.hash || (Workspace ? '#lojas' : '#biblioteca')));
    setPendingInvite(undefined);
    setAcceptedUsername('');
    setIdentity(session);
  }

  const signedOut = useCallback(() => {
    window.history.replaceState(null, '', '/login' + window.location.search);
    setPendingInvite(undefined);
    setIdentity(null);
  }, []);

  if (failed) return <main className="empty"><p role="alert">Não foi possível verificar a sessão.</p>
    <button className="btn" onClick={() => window.location.reload()}>Tentar novamente</button></main>;
  if (identity === undefined) return <main className="empty">A carregar dados…</main>;
  if (identity?.must_change_password) return <FirstPassword onComplete={signedIn} onLogout={signedOut} />;
  if (pendingInvite) {
    return <InvitationAcceptance token={pendingInvite} onAccepted={(username) => {
      window.history.replaceState(null, '', '/login');
      setAcceptedUsername(username);
      setPendingInvite(undefined);
      setIdentity(null);
    }} />;
  }
  return identity
    ? Workspace ? <Workspace identity={identity} onLogout={signedOut} />
      : <Catalogue canWrite={identity.can_write_articles} onLogout={signedOut} />
    : <Login onLogin={signedIn} defaultUsername={acceptedUsername} />;
}
