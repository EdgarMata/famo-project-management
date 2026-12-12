import { useEffect, useRef, useState } from 'react';

import { ApiError, type Article, type DrawingGroup, uploadDrawing } from './api';

const maxSize = 20 * 1024 * 1024;

function fileError(error: unknown) {
  switch (error instanceof ApiError ? error.status : 0) {
    case 413: return 'ficheiro acima de 20 MB';
    case 415: return 'formato não suportado';
    case 507: return 'armazenamento cheio';
    case 403: return 'A alteração foi recusada.';
    default: return 'Não foi possível carregar o ficheiro.';
  }
}

export function useDrawingCommands(articleId: string, onChange: (article: Article) => void, onUnauthorized: () => void) {
  const running = useRef(false);
  const timer = useRef<number | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');

  useEffect(() => () => window.clearTimeout(timer.current), []);

  function notify(message: string) {
    window.clearTimeout(timer.current);
    setFeedback(message);
    timer.current = window.setTimeout(() => setFeedback(''), 3500);
  }

  async function run(operation: () => Promise<void>, failure: string): Promise<boolean> {
    if (running.current) return false;
    running.current = true;
    setBusy(true);
    try {
      await operation();
      return true;
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) onUnauthorized();
      else notify(failure);
      return false;
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  function upload(group: DrawingGroup, files: File[]) {
    const accepted = files.filter((file) => file.type.startsWith('image/')
      || file.type === 'application/pdf' || /\.pdf$/i.test(file.name));
    if (accepted.length === 0) {
      notify('Só imagens (PNG, JPG…) ou PDF.');
      return;
    }

    void run(async () => {
      notify('A carregar ' + accepted.length + ' ficheiro(s)…');
      const failures: string[] = [];
      let uploaded = 0;
      for (const file of accepted) {
        try {
          if (file.size > maxSize) throw new ApiError(413);
          onChange(await uploadDrawing(articleId, group, file));
          uploaded++;
        } catch (error) {
          if (error instanceof ApiError && error.status === 401) throw error;
          failures.push(file.name + ': ' + fileError(error));
        }
      }
      if (uploaded) failures.push(uploaded + ' desenho(s) carregados.');
      notify(failures.join('\n'));
    }, 'Não foi possível carregar os desenhos.');
  }

  function mutate(operation: () => Promise<Article>, failure: string) {
    return run(async () => { onChange(await operation()); }, failure);
  }

  return { busy, feedback, upload, mutate };
}
