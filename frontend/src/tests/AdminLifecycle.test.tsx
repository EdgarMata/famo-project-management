import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { AdminPage } from '../lacoste/AdminPage';

beforeEach(() => {
  Object.defineProperties(HTMLDialogElement.prototype, {
    showModal: { configurable: true, value(this: HTMLDialogElement) { this.open = true; } },
    close: { configurable: true, value(this: HTMLDialogElement) { this.open = false; } },
  });
});

afterEach(() => { vi.unstubAllGlobals(); });

it('confirma o e-mail e apaga apenas o convite expirado', async () => {
  const user = userEvent.setup();
  const invitations = ['expired', 'pending', 'accepted', 'revoked'].map(status => ({
    id: status, email: status + '@example.test', status, delivery: 'sent', expires_at: '2026-12-17T10:00:00Z',
  }));
  const remove = vi.fn();
  vi.stubGlobal('fetch', vi.fn(async (path: string, init?: RequestInit) => {
    if (path.endsWith('/csrf')) return Response.json({ csrf_token: 'csrf-fixture' });
    if (path.endsWith('/invitations')) return Response.json(invitations);
    remove(path, init);
    return new Response(null, { status: 204 });
  }));
  render(<AdminPage section="convites" />);
  const button = await screen.findByRole('button', { name: 'Apagar' });
  const inviteList = within(screen.getByRole('region', { name: 'Lista de convites' }));
  expect(inviteList.getByRole('cell', { name: 'expired@example.test' })).toHaveAttribute('data-label', 'E-mail');
  expect(screen.getAllByRole('button', { name: 'Reenviar' })).toHaveLength(3);
  expect(screen.getByRole('button', { name: 'Revogar' })).toBeVisible();
  await user.click(button);
  const dialog = within(screen.getByRole('dialog'));
  expect(dialog.getByText('expired@example.test')).toBeVisible();
  await user.click(dialog.getByRole('button', { name: 'Cancelar' }));
  expect(remove).not.toHaveBeenCalled();
  await user.click(button);
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Apagar' }));
  expect(remove).toHaveBeenCalledWith('/api/v1/admin/invitations/expired', expect.objectContaining({
    method: 'DELETE', headers: expect.objectContaining({ 'X-CSRF-Token': 'csrf-fixture' }),
  }));
  expect(screen.queryByText('expired@example.test')).not.toBeInTheDocument();
  expect(screen.getByText('pending@example.test')).toBeVisible();
});

it('protege a sessão atual, oculta a eliminação de contas com histórico e exige confirmação para alterar contas', async () => {
  const user = userEvent.setup();
  const accounts = ['atual', 'historico', 'nova'].map(id => ({
    id, username: id, email: id + '@example.test', active: true, display_name: id, is_current: id === 'atual',
    deletion_blocked_reason: id === 'historico' ? 'Tem histórico de picagens.' : null,
  }));
  const changes = vi.fn();
  vi.stubGlobal('fetch', vi.fn(async (path: string, init?: RequestInit) => {
    if (path.endsWith('/projects')) return Response.json({ projects: [], sectors: {} });
    if (path.endsWith('/users')) return Response.json(accounts);
    if (path.endsWith('/csrf')) return Response.json({ csrf_token: 'csrf-fixture' });
    expect(init?.headers).toHaveProperty('X-CSRF-Token', 'csrf-fixture');
    changes(path, init?.method, init?.body);
    if (path.endsWith('/historico/status')) return Response.json({ ...accounts[1], ...JSON.parse(String(init?.body)) });
    return new Response(null, { status: 204 });
  }));
  render(<AdminPage section="utilizadores" />);
  await screen.findByText('Conta da sessão atual');
  const row = (name: string) => within(screen.getByText(name + '@example.test').closest('tr')!);
  expect(row('historico').getByRole('cell', { name: 'historico@example.test' })).toHaveAttribute('data-label', 'Utilizador');
  expect(row('atual').queryByRole('button')).not.toBeInTheDocument();
  expect(row('historico').queryByText(/Não pode apagar|histórico de picagens/)).not.toBeInTheDocument();
  expect(screen.getAllByRole('button', { name: 'Apagar' })).toHaveLength(1);
  for (const action of ['Desativar', 'Reativar']) {
    expect(row('historico').queryByRole('button', { name: 'Apagar' })).not.toBeInTheDocument();
    await user.click(row('historico').getByRole('button', { name: action }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: action }));
    expect(changes).toHaveBeenLastCalledWith('/api/v1/admin/users/historico/status', 'PATCH',
      JSON.stringify({ active: action === 'Reativar' }));
  }
  await user.click(row('nova').getByRole('button', { name: 'Apagar' }));
  const dialog = within(screen.getByRole('dialog'));
  expect(dialog.getByText('nova@example.test')).toBeVisible();
  await user.click(dialog.getByRole('button', { name: 'Apagar' }));
  expect(changes).toHaveBeenLastCalledWith('/api/v1/admin/users/nova', 'DELETE', undefined);
  expect(screen.queryByText('nova@example.test')).not.toBeInTheDocument();
});
