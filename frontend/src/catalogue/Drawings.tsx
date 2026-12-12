import { useEffect, useRef, useState } from 'react';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

import { type Drawing, drawingUrl } from './api';

export function Thumbnail({ articleId, drawing }: { articleId: string; drawing?: Drawing | null }) {
  if (!drawing) return <span className="ph">sem desenho</span>;
  if (drawing.media_type === 'image/png') {
    return <img src={drawingUrl(articleId, drawing)} alt={drawing.name} loading="lazy" />;
  }
  return <PdfPages url={drawingUrl(articleId, drawing)} name={drawing.name} thumbnail />;
}

function PdfPages({ url, name, thumbnail = false }: { url: string; name: string; thumbnail?: boolean }) {
  const target = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const box = target.current;
    if (!box) return;
    let active = true;
    let task: { destroy: () => Promise<void> } | undefined;
    const rendering = new Set<{ cancel: () => void }>();

    async function render() {
      const { getDocument, GlobalWorkerOptions } = await import('pdfjs-dist');
      if (!active) return;
      GlobalWorkerOptions.workerSrc = workerUrl;
      const loadingTask = getDocument({ url, useSystemFonts: true });
      task = loadingTask;
      const pdf = await loadingTask.promise;
      if (!active || !box) return;
      const width = thumbnail ? 340 : Math.min(2400, Math.max(1000, box.clientWidth * 2));
      for (let index = 1; index <= (thumbnail ? 1 : pdf.numPages); index++) {
        const page = await pdf.getPage(index);
        if (!active) return;
        const viewport = page.getViewport({ scale: width / page.getViewport({ scale: 1 }).width });
        const canvas = document.createElement('canvas');
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        canvas.setAttribute('role', 'img');
        canvas.setAttribute('aria-label', name + ' · página ' + index);
        const job = page.render({ canvas, viewport });
        rendering.add(job);
        try {
          await job.promise;
        } finally {
          rendering.delete(job);
        }
        if (!active) return;
        box.append(canvas);
        setLoading(false);
      }
    }

    void render().catch(() => {
      if (active) {
        setLoading(false);
        setFailed(true);
      }
    });

    return () => {
      active = false;
      for (const job of rendering) job.cancel();
      void task?.destroy().catch(() => undefined);
      box.replaceChildren();
    };
  }, [name, thumbnail, url]);

  return <>
    {loading && <span className="ph">{thumbnail ? 'PDF…' : 'A abrir PDF…'}</span>}
    {failed && <span className="muted">{thumbnail ? 'PDF' : 'Não consegui mostrar o PDF aqui. Use “Abrir original”.'}</span>}
    <div ref={target} className={thumbnail ? 'pdf-thumb-pages' : 'pdf-pages'} />
  </>;
}

export interface Selection {
  documents: Drawing[];
  index: number;
}

export function DrawingViewer({ articleId, reference, selection, close }: {
  articleId: string;
  reference: string;
  selection: Selection;
  close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [index, setIndex] = useState(selection.index);
  const [zoom, setZoom] = useState(false);
  const drawing = selection.documents[index];
  const url = drawingUrl(articleId, drawing);
  const count = selection.documents.length;

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  return <dialog ref={dialog} className="drawing-dialog" aria-labelledby="vw-t"
    onCancel={(event) => { event.preventDefault(); close(); }}
    onClick={(event) => { if (event.target === event.currentTarget) close(); }}>
    <div className="modal view">
      <header>
        <h2 id="vw-t">{reference} · {drawing.name} ({index + 1}/{count})</h2>
        <button className="btn sm" aria-label="Desenho anterior" onClick={() => setIndex((index + count - 1) % count)}>◂</button>
        <button className="btn sm" aria-label="Desenho seguinte" onClick={() => setIndex((index + 1) % count)}>▸</button>
        <a className="btn sm pri" href={url} target="_blank" rel="noopener" title="Abrir PDF para imprimir no navegador">🖨 Imprimir</a>
        <button className="btn sm" aria-pressed={zoom} onClick={() => setZoom(!zoom)}>Zoom</button>
        <a className="btn sm" href={url} target="_blank" rel="noopener">Abrir original</a>
        <button className="btn ghost" aria-label="Fechar desenho" onClick={close}>✕</button>
      </header>
      <div className="body">
        <div className={'viewer' + (zoom ? ' zoom' : '')} id="vw">
          {drawing.media_type === 'application/pdf'
            ? <PdfPages key={url} url={url} name={drawing.name} />
            : <img src={url} alt={drawing.name} />}
        </div>
      </div>
    </div>
  </dialog>;
}

export function DrawingCards({ articleId, documents, onOpen, component = false }: {
  articleId: string;
  documents: Drawing[];
  onOpen: (index: number) => void;
  component?: boolean;
}) {
  return <>
    <div className="notice">Carregamento de desenhos indisponível neste ambiente de ensaio.</div>
    {documents.length
      ? <div className="dgrid">{documents.map((drawing, index) =>
          <div className="card dcard" key={drawing.id}>
            <button type="button" className="thumb drawing-thumb" title="Abrir" aria-label={'Abrir ' + drawing.name}
              onClick={() => onOpen(index)}><Thumbnail articleId={articleId} drawing={drawing} /></button>
            <div className="row"><span className="tag">{drawing.media_type === 'application/pdf' ? 'PDF' : 'IMG'}</span>
              <input value={drawing.name} aria-label="Nome do desenho" readOnly />
            </div>
          </div>)}</div>
      : <div className="card empty"><h3>Sem {component ? 'desenhos de componentes' : 'desenho geral'}</h3>
          <p>{component ? 'Junte um desenho por componente e dê-lhe o nome da peça.' : 'O primeiro desenho geral é usado como miniatura do artigo.'}</p>
        </div>}
  </>;
}
