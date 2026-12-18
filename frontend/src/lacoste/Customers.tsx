import { useEffect, useState, type FormEvent } from 'react';
import { loadCustomers, saveCustomers } from '../catalogue/api';
import type { Customer, CustomerSettings } from './platform';

export function CustomersPanel({ refresh }: { refresh: () => void }) {
  const [saved, setSaved] = useState<CustomerSettings>();
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    void loadCustomers(controller.signal).then(value => {
      if (!controller.signal.aborted) { setSaved(value); setCustomers(value.customers); }
    }).catch((failure: Error) => {
      if (!controller.signal.aborted) setError(failure.message);
    });
    return () => controller.abort();
  }, []);

  function updateCustomer(id: string, change: Partial<Customer>) {
    setCustomers(rows => rows.map(row => row.id === id ? { ...row, ...change } : row));
    setNotice('');
  }

  function move(index: number, direction: number) {
    setCustomers(rows => {
      const next = [...rows];
      [next[index], next[index + direction]] = [next[index + direction], next[index]];
      return next;
    });
    setNotice('');
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!saved) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const result = await saveCustomers({ revision: saved.revision, customers });
      setSaved(result); setCustomers(result.customers); setNotice('Clientes guardados.'); refresh();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Não foi possível guardar.');
    } finally { setBusy(false); }
  }

  return <section>
    <h3>Clientes</h3>
    {error && <p role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    {!saved && !error && <p role="status">A carregar clientes…</p>}
    {saved && <form onSubmit={submit}>
      <fieldset className="routing-editor" disabled={busy}>
        {!customers.length && <p className="muted">Ainda não existem clientes configurados. Adicione um cliente para organizar os projetos e a biblioteca de artigos.</p>}
        <ol className="routing-list">{customers.map((customer, index) => <li key={customer.id}>
          <div className="bar">
            <label>Nome do cliente<input className="in" value={customer.name} maxLength={80} required
              onChange={event => updateCustomer(customer.id, { name: event.currentTarget.value })} /></label>
            <span className="tag">{customer.active ? 'Ativo' : 'Arquivado'}</span>
            <button type="button" className="btn sm" aria-label={`Subir ${customer.name}`} disabled={index === 0}
              onClick={() => move(index, -1)}>↑</button>
            <button type="button" className="btn sm" aria-label={`Descer ${customer.name}`} disabled={index === customers.length - 1}
              onClick={() => move(index, 1)}>↓</button>
            <button type="button" className="btn sm" onClick={() => updateCustomer(customer.id, { active: !customer.active })}>
              {customer.active ? 'Arquivar' : 'Reativar'}
            </button>
            <button type="button" className="btn sm danger" onClick={() => {
              setCustomers(rows => rows.filter(row => row.id !== customer.id)); setNotice('');
            }}>Eliminar</button>
          </div>
        </li>)}</ol>
        <div className="bar">
          <button type="button" className="btn" onClick={() => {
            setCustomers(rows => [...rows, { id: crypto.randomUUID(), name: '', active: true }]); setNotice('');
          }}>Novo cliente</button>
          <span className="grow" />
          <button type="button" className="btn" onClick={() => { setCustomers(saved.customers); setError(''); setNotice(''); }}>Cancelar alterações</button>
          <button type="submit" className="btn pri" disabled={JSON.stringify(customers) === JSON.stringify(saved.customers)}>Guardar clientes</button>
        </div>
      </fieldset>
    </form>}
  </section>;
}
