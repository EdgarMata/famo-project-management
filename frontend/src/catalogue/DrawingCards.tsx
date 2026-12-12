import { useRef, useState } from 'react';

import type { Drawing, DrawingGroup } from './api';
import { Thumbnail } from './Drawings';

export function DrawingCards({ articleId, documents, onOpen, group, canWrite, busy, onUpload, onRename, onMove, onRemove }: {
  articleId: string;
  documents: Drawing[];
  onOpen: (index: number) => void;
  group: DrawingGroup;
  canWrite: boolean;
  busy: boolean;
  onUpload: (files: File[]) => void;
  onRename: (id: string, name: string) => Promise<boolean>;
  onMove: (id: string) => void;
  onRemove: (drawing: Drawing) => void;
}) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const component = group === 'component';
  const label = component ? 'desenho de componente' : 'desenho geral';

  return <>
    {canWrite
      ? <div className={'drop' + (over && !busy ? ' over' : '')}
          onDragOver={(event) => {
            event.preventDefault();
            event.dataTransfer.dropEffect = busy ? 'none' : 'copy';
            setOver(!busy);
          }}
          onDragLeave={(event) => {
            if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) setOver(false);
          }}
          onDrop={(event) => {
            event.preventDefault();
            setOver(false);
            if (!busy) onUpload(Array.from(event.dataTransfer.files));
          }}>
          Arraste para aqui imagens ou PDF do {label}, ou{' '}
          <button className="btn sm" type="button" onClick={() => fileInput.current?.click()} disabled={busy}>escolher ficheiros</button>
          <input ref={fileInput} type="file" accept="image/*,application/pdf" aria-label={'Ficheiros do ' + label}
            multiple hidden disabled={busy} onChange={(event) => {
              const files = Array.from(event.currentTarget.files ?? []);
              event.currentTarget.value = '';
              if (files.length) onUpload(files);
            }} />
        </div>
      : <div className="notice">Só quem pode editar esta página consegue carregar desenhos.</div>}
    {documents.length
      ? <div className="dgrid">{documents.map((drawing, index) =>
          <div className="card dcard" key={drawing.id}>
            <button type="button" className="thumb drawing-thumb" title="Abrir" aria-label={'Abrir ' + drawing.name}
              onClick={() => onOpen(index)}><Thumbnail articleId={articleId} drawing={drawing} /></button>
            <div className="row"><span className="tag">{drawing.media_type === 'application/pdf' ? 'PDF' : 'IMG'}</span>
              <input key={drawing.name} defaultValue={drawing.name} aria-label="Nome do desenho" maxLength={180}
                readOnly={!canWrite || busy} onBlur={(event) => {
                  if (!canWrite || busy) return;
                  const input = event.currentTarget;
                  const name = input.value.trim();
                  if (name === drawing.name) {
                    input.value = drawing.name;
                  } else {
                    void onRename(drawing.id, name).then((saved) => {
                      if (!saved) input.value = drawing.name;
                    });
                  }
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === 'Escape') {
                    if (event.key === 'Escape') event.currentTarget.value = drawing.name;
                    event.currentTarget.blur();
                  }
                }} />
              {canWrite && index > 0 && <button className="btn sm ghost" type="button" title="Mover para a frente"
                aria-label="Mover para a frente" disabled={busy} onClick={() => onMove(drawing.id)}>◂</button>}
              {canWrite && <button className="btn sm ghost danger" type="button" title="Apagar desenho"
                aria-label="Apagar desenho" disabled={busy} onClick={() => onRemove(drawing)}>✕</button>}
            </div>
          </div>)}</div>
      : <div className="card empty"><h3>Sem {component ? 'desenhos de componentes' : 'desenho geral'}</h3>
          <p>{component ? 'Junte um desenho por componente e dê-lhe o nome da peça.' : 'O primeiro desenho geral é usado como miniatura do artigo.'}</p>
        </div>}
  </>;
}
