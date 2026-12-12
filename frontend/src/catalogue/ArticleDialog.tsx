import { type FormEvent, type ReactNode, useEffect, useRef, useState } from 'react';

import { ApiError, type Article, type ArticleFields, listCategories } from './api';

export type ArticleAction = 'edit' | 'duplicate' | 'delete';

function Modal({ title, children, close, locked }: {
  title: string;
  children: ReactNode;
  close: () => void;
  locked: boolean;
}) {
  const panel = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const element = panel.current;
    element?.showModal();
    if (element && !window.matchMedia('(max-width: 720px)').matches) {
      element.querySelector<HTMLInputElement>('input')?.focus();
    }
    return () => element?.close();
  }, []);

  return <dialog ref={panel} className="article-dialog" aria-labelledby="article-dialog-title"
    onCancel={(event) => { event.preventDefault(); if (!locked) close(); }}
    onClick={(event) => { if (!locked && event.target === event.currentTarget) close(); }}>
    <div className="modal">
      <header><h2 id="article-dialog-title">{title}</h2>
        {title !== 'Confirmar' && <button className="btn ghost" type="button" aria-label="Fechar" onClick={close} disabled={locked}>✕</button>}
      </header>
      {children}
    </div>
  </dialog>;
}

function failureMessage(error: unknown) {
  if (error instanceof ApiError) {
    if (error.status === 409) return 'Já existe um artigo com esta referência.';
    if (error.status === 403) return 'A alteração foi recusada. Verifique a sua permissão e tente novamente.';
    if (error.status === 404) return 'Artigo não encontrado.';
    if (error.status === 422) return 'Verifique o preenchimento dos campos.';
  }
  return 'Não foi possível concluir a operação. Tente novamente.';
}

export function ArticleForm({ mode, article, save, close, onUnauthorized }: {
  mode: 'create' | 'edit' | 'duplicate';
  article?: Article;
  save: (fields: ArticleFields) => Promise<void>;
  close: () => void;
  onUnauthorized: () => void;
}) {
  const [categories, setCategories] = useState<string[]>([]);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const title = { create: 'Novo artigo', edit: 'Editar artigo', duplicate: 'Duplicar artigo' }[mode];
  const reference = mode === 'duplicate' && article ? article.reference.slice(0, 62) + '-B' : article?.reference ?? '';

  useEffect(() => {
    const controller = new AbortController();
    void listCategories(controller.signal).then(setCategories).catch(() => undefined);
    return () => controller.abort();
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const values = new FormData(event.currentTarget);
    const field = (name: string) => String(values.get(name) ?? '').trim();
    if (!field('ref') || !field('nome')) {
      setMessage('Preencha a referência e a designação.');
      return;
    }

    setBusy(true);
    setMessage('');
    try {
      await save({
        reference: field('ref'),
        category: field('categoria'),
        name: field('nome'),
        dimensions: field('dimensoes'),
        description: field('descricao'),
      });
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) onUnauthorized();
      else setMessage(failureMessage(error));
    } finally {
      setBusy(false);
    }
  }

  return <Modal title={title} close={close} locked={busy}>
    <form className="body form" id="f-art" onSubmit={(event) => void submit(event)}>
      <label>Referência<input className="in mono" id="fa-ref" name="ref" maxLength={64} required
        defaultValue={reference} placeholder="Ex.: LAC-MOB-001" readOnly={busy} /></label>
      <label>Categoria<input className="in" id="fa-cat" name="categoria" list="dl-cat" maxLength={100}
        defaultValue={article?.category} placeholder="Ex.: Mesa, Expositor, Balcão" readOnly={busy} />
        <datalist id="dl-cat">{categories.map((category) => <option value={category} key={category} />)}</datalist>
      </label>
      <label className="full">Designação<input className="in" id="fa-nome" name="nome" required
        defaultValue={article?.name} maxLength={180} readOnly={busy} /></label>
      <label className="full">Dimensões gerais (C × L × A mm)<input className="in mono" id="fa-dim"
        name="dimensoes" defaultValue={article?.dimensions} maxLength={120} placeholder="1200 × 600 × 900" readOnly={busy} /></label>
      <label className="full">Descrição / notas<textarea className="in" id="fa-desc" name="descricao"
        defaultValue={article?.description} maxLength={10000} rows={3} readOnly={busy} /></label>
      {message && <p className="article-dialog-error" role="alert">{message}</p>}
    </form>
    <footer><button className="btn" type="button" onClick={close} disabled={busy}>Cancelar</button>
      <button className="btn pri" form="f-art" disabled={busy}>Gravar</button>
    </footer>
  </Modal>;
}

export function ConfirmRemoval({ description, remove, close, onUnauthorized }: {
  description: ReactNode;
  remove: () => Promise<void>;
  close: () => void;
  onUnauthorized: () => void;
}) {
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  async function confirm() {
    if (busy) return;
    setBusy(true);
    setMessage('');
    try {
      await remove();
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) onUnauthorized();
      else setMessage(failureMessage(error));
    } finally {
      setBusy(false);
    }
  }

  return <Modal title="Confirmar" close={close} locked={busy}>
    <div className="body">
      <p className="article-confirmation">{description}</p>
      {message && <p className="article-dialog-error" role="alert">{message}</p>}
    </div>
    <footer><button className="btn" type="button" onClick={close} disabled={busy}>Cancelar</button>
      <button className="btn pri" type="button" onClick={() => void confirm()} disabled={busy}>Apagar</button>
    </footer>
  </Modal>;
}

export function DeleteArticle(props: {
  article: Article;
  remove: () => Promise<void>;
  close: () => void;
  onUnauthorized: () => void;
}) {
  const { article, ...actions } = props;
  return <ConfirmRemoval {...actions}
    description={<>Apagar o artigo <b>{article.reference} · {article.name}</b>, os seus desenhos e a lista de corte?</>} />;
}
