import { useEffect, useRef, type ReactNode } from 'react';

export function AdminConfirmation({ title, action, busy, children, onCancel, onConfirm }: {
  title: string;
  action: 'Apagar' | 'Desativar' | 'Reativar';
  busy: boolean;
  children: ReactNode;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const panel = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = panel.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);

  return <dialog ref={panel} className="card admin-confirm" aria-labelledby="admin-confirm-title"
    aria-describedby="admin-confirm-body" onCancel={event => {
      event.preventDefault();
      if (!busy) onCancel();
    }}>
    <h2 id="admin-confirm-title">{title}</h2>
    <p id="admin-confirm-body">{children}</p>
    <div className="bar">
      <button className="btn" type="button" disabled={busy} onClick={onCancel}>Cancelar</button>
      <button className={action === 'Reativar' ? 'btn pri' : 'btn danger'} type="button"
        disabled={busy} onClick={onConfirm}>{action}</button>
    </div>
  </dialog>;
}
