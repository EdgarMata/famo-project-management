import { useEffect, useRef, useState } from 'react';

import { type Backup, exportBackup, previewBackup, restoreBackup } from './backup';
import { type Platform, collections } from './platform';

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : 'Não foi possível concluir o pedido.';
}

export function BackupDialog({ platform, close }: { platform: Platform; close: () => void }) {
  const panel = useRef<HTMLDialogElement>(null);
  const [backup, setBackup] = useState<Backup | null>(null);
  const [status, setStatus] = useState('Selecione o ZIP para verificar o conteúdo antes de importar.');
  const [replace, setReplace] = useState(false);
  const [busy, setBusy] = useState(false);
  const existing = backup?.records.filter(record => backup.existing.has(record.collection + '/' + record.id)).length ?? 0;

  useEffect(() => {
    const current = panel.current;
    current?.showModal();
    return () => current?.close();
  }, []);

  async function prepare(file: File | undefined) {
    setBackup(null);
    setReplace(false);
    if (!file) return;
    setStatus('A verificar o ZIP e as relações entre registos…');
    setBusy(true);
    try {
      const result = await previewBackup(platform, file);
      const counts = collections.map(collection =>
        result.records.filter(record => record.collection === collection).length + ' ' + collection).join(' · ');
      const collisions = result.records.filter(record => result.existing.has(record.collection + '/' + record.id)).length;
      setStatus(counts + '. ' + result.files.length + ' ficheiros incluídos. ' + result.missing.length
        + ' ficheiros referenciados em falta. ' + collisions + ' registos já existem.');
      setBackup(result);
    } catch (error) {
      setStatus(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  async function restore() {
    if (!backup || busy) return;
    setBusy(true);
    try {
      const result = await restoreBackup(platform, backup, replace, setStatus);
      setStatus('Importação concluída: ' + result.written + ' registos e ' + result.uploaded + ' ficheiros. '
        + result.skipped + ' registos preservados. ' + backup.missing.length + ' ficheiros continuam em falta na exportação de origem.');
      setBackup(null);
    } catch (error) {
      setStatus('Importação interrompida: ' + errorMessage(error) + ' Pode repetir o ZIP para continuar.');
    } finally {
      setBusy(false);
    }
  }

  async function download() {
    if (busy) return;
    setBusy(true);
    try {
      const result = await exportBackup(platform, setStatus);
      setStatus('Cópia exportada. ' + result.included + ' ficheiros incluídos e ' + result.missing + ' em falta.');
    } catch (error) {
      setStatus('Exportação interrompida: ' + errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  return <dialog id="sites-data" className="card lacoste-backup" ref={panel} aria-labelledby="sd-title"
    onCancel={(event) => {
      if (event.target !== event.currentTarget) return;
      event.preventDefault();
      if (!busy) close();
    }}>
    <div className="bar"><h2 id="sd-title">Cópia de dados</h2><span className="grow" />
      <button className="btn sm" id="sd-close" type="button" onClick={close} disabled={busy}>Fechar</button>
    </div>
    <p>Importe a exportação da aplicação original. Os identificadores de artigos, projetos, linhas, picagens, envios e ficheiros são preservados.</p>
    <input className="in" type="file" accept=".zip,application/zip" id="sd-file" aria-label="Ficheiro ZIP"
      disabled={busy} onChange={(event) => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = '';
        void prepare(file);
      }} />
    <p id="sd-status" role="status" aria-live="polite">{status}</p>
    <label id="sd-option" hidden={!existing}><input type="checkbox" id="sd-replace" checked={replace}
      disabled={busy} onChange={(event) => setReplace(event.target.checked)} />
      {' '}Substituir registos com o mesmo ID. Por defeito, os registos existentes são preservados.
    </label>
    <div className="bar">
      <button className="btn pri" id="sd-import" type="button" disabled={!backup || busy} onClick={() => void restore()}>Importar cópia</button>
      <button className="btn" id="sd-export" type="button" disabled={busy} onClick={() => void download()}>Exportar cópia completa</button>
    </div>
    <p className="muted lacoste-backup-note">Um ficheiro ausente no ZIP não pode ser recuperado a partir do seu ID. A importação pode ser repetida para acrescentar os ficheiros restantes.</p>
  </dialog>;
}
