import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, vi, expect, it } from 'vitest';

import {
  loadMatrix, loadProjectOptions, resetAdminUserPassword, saveMatrix, updateAdminUser,
  type AdminUser, type Matrix,
} from '../catalogue/api';
import { PermissionsPanel, UsersPanel } from './AccessAdmin';

vi.mock('../catalogue/api', () => ({
  loadMatrix: vi.fn(),
  loadProjectOptions: vi.fn(),
  resetAdminUserPassword: vi.fn(),
  saveMatrix: vi.fn(),
  updateAdminUser: vi.fn(),
}));

beforeEach(() => {
  Object.defineProperties(HTMLDialogElement.prototype, {
    showModal: { configurable: true, value(this: HTMLDialogElement) { this.open = true; } },
    close: { configurable: true, value(this: HTMLDialogElement) { this.open = false; } },
  });
});

it('edita a matriz de 9 perfis pelo teclado, cancela o rascunho e apresenta o histórico guardado', async () => {
  const matrix: Matrix = {
    roles: {
      superadmin: 'Superadmin', admin: 'Admin', manager: 'Gestor de Projeto',
      technical: 'Gabinete Técnico', production: 'Resp. Produção', operator: 'Operador',
      logistics: 'Logística', installation: 'Instalação', viewer: 'Consulta',
    },
    history: [],
    actions: [
      { key: 'access.manage', label: 'Gerir acessos', area: 'Definições e Administração', state: 'fixed',
        editable_roles: [],
        allowed: {
          superadmin: true, admin: false, manager: false, technical: false, production: false,
          operator: false, logistics: false, installation: false, viewer: false,
        } },
      { key: 'marks.record', label: 'Registar picagens', area: 'Fabrico, Picagens e Envios Polo 1', state: 'available',
        editable_roles: ['manager', 'technical', 'production', 'operator', 'logistics', 'installation', 'viewer'],
        allowed: {
          superadmin: true, admin: true, manager: false, technical: false, production: true,
          operator: true, logistics: false, installation: false, viewer: false,
        } },
      { key: 'marks.record_all', label: 'Concluir uma operação em lote', area: 'Fabrico, Picagens e Envios Polo 1', state: 'available',
        editable_roles: ['manager', 'technical', 'production', 'operator', 'logistics', 'installation', 'viewer'],
        allowed: {
          superadmin: true, admin: true, manager: false, technical: false, production: true,
          operator: false, logistics: false, installation: false, viewer: false,
        } },
    ],
  };
  vi.mocked(loadMatrix).mockResolvedValue(matrix);
  vi.mocked(saveMatrix).mockResolvedValue({
    ...matrix, actions: matrix.actions.map(row => row.key === 'marks.record'
      ? { ...row, allowed: { ...row.allowed, operator: false } } : row),
    history: [{
      id: 'change', role: 'operator', action: 'marks.record', allowed: false,
      changed_by: 'Admin de teste', changed_at: '2026-12-13T10:00:00Z',
    }],
  });
  const user = userEvent.setup();
  render(<PermissionsPanel />);

  const table = within(await screen.findByRole('table'));
  expect(table.getByRole('checkbox', { name: 'Gerir acessos · Superadmin' })).toBeDisabled();
  const adminAccess = table.getByRole('checkbox', { name: 'Gerir acessos · Admin' });
  expect(adminAccess).not.toBeChecked();
  expect(adminAccess).toBeDisabled();
  const adminBatch = table.getByRole('checkbox', { name: 'Concluir uma operação em lote · Admin' });
  expect(adminBatch).toBeChecked();
  expect(adminBatch).toBeDisabled();
  const superadminMark = table.getByRole('checkbox', { name: 'Registar picagens · Superadmin' });
  expect(superadminMark).toBeChecked();
  expect(superadminMark).toBeDisabled();
  expect(table.getByRole('checkbox', { name: 'Concluir uma operação em lote · Operador' })).toBeEnabled();
  const productionBatch = table.getByRole('checkbox', { name: 'Concluir uma operação em lote · Resp. Produção' });
  expect(productionBatch).toBeChecked();
  expect(productionBatch).toBeEnabled();
  expect(table.getByRole('checkbox', { name: 'Registar picagens · Consulta' })).toBeEnabled();
  const checkbox = table.getByRole('checkbox', { name: 'Registar picagens · Operador' });
  checkbox.focus();
  await user.keyboard('[Space]');
  expect(checkbox).not.toBeChecked();
  await user.click(screen.getByRole('button', { name: 'Cancelar' }));
  expect(checkbox).toBeChecked();
  expect(saveMatrix).not.toHaveBeenCalled();

  await user.click(checkbox);
  await user.click(screen.getByRole('button', { name: 'Guardar' }));
  expect(await screen.findByRole('status')).toHaveTextContent('Permissões guardadas.');
  expect(saveMatrix).toHaveBeenCalledWith([{ action: 'marks.record', role: 'operator', previous: true, allowed: false }]);
  await user.click(screen.getByText('Alterações recentes'));
  const history = within(screen.getByRole('region', { name: 'Histórico de permissões' }));
  expect(history.getByText('Admin de teste')).toBeVisible();
  expect(history.getByText('Retirada')).toBeVisible();
});

it('não apresenta restrição por projeto na atribuição de perfis, mantendo polo e setor', async () => {
  vi.mocked(loadProjectOptions).mockResolvedValue({
    poles: { 'polo-1': 'Polo 1', 'polo-2': 'Polo 2' },
    projects: [{ id: 'proj-1', name: 'Projeto Sintético', pole: 'polo-2' }],
    sectors: { corte: 'Corte', montagem: 'Montagem' },
  });
  const target: AdminUser = {
    id: 'u-1',
    username: 'tecnico.teste',
    email: 'tecnico@example.test',
    display_name: 'Técnico Teste',
    active: true,
    is_superadmin: false,
    is_current: false,
    deletion_blocked_reason: null,
    assignments: [{ role: 'technical', project: '', pole: '', sector: '' }],
  };
  vi.mocked(updateAdminUser).mockResolvedValue({
    ...target,
    assignments: [{ role: 'operator', project: '', pole: 'polo-2', sector: 'corte' }],
  });
  const user = userEvent.setup();
  const onSave = vi.fn();
  render(<UsersPanel users={[target]} onSave={onSave} onDelete={vi.fn()} />);

  await user.click(await screen.findByRole('button', { name: 'Editar utilizador de tecnico@example.test' }));
  const form = screen.getByRole('form', { name: 'Editar utilizador' });
  expect(within(form).queryByLabelText('Projeto')).not.toBeInTheDocument();
  expect(within(form).getByText(/Todos os projetos/)).toBeVisible();

  await user.selectOptions(within(form).getByLabelText('Perfil'), 'operator');
  expect(within(form).queryByLabelText('Projeto')).not.toBeInTheDocument();
  await user.selectOptions(within(form).getByLabelText('Polo'), 'polo-2');
  await user.selectOptions(within(form).getByLabelText('Setor'), 'corte');
  await user.click(within(form).getByRole('button', { name: 'Guardar alterações' }));

  expect(updateAdminUser).toHaveBeenCalledWith('u-1', {
    display_name: 'Técnico Teste',
    email: 'tecnico@example.test',
    assignments: [{ role: 'operator', project: '', pole: 'polo-2', sector: 'corte' }],
  });
  expect(onSave).toHaveBeenCalled();
});

it('edita nome e e-mail sem alterar os perfis existentes', async () => {
  const target: AdminUser = {
    id: 'u-2',
    username: 'gestor.teste',
    email: 'gestor@example.test',
    display_name: 'Gestor Teste',
    active: true,
    is_superadmin: false,
    is_current: false,
    deletion_blocked_reason: null,
    assignments: [{ role: 'manager', project: '', pole: '', sector: '' }],
  };
  vi.mocked(updateAdminUser).mockResolvedValue(target);
  const user = userEvent.setup();
  render(<UsersPanel users={[target]} onSave={vi.fn()} onDelete={vi.fn()} />);

  await user.click(await screen.findByRole('button', { name: 'Editar utilizador de gestor@example.test' }));
  const form = screen.getByRole('form', { name: 'Editar utilizador' });
  await user.clear(within(form).getByLabelText('Nome de apresentação'));
  await user.type(within(form).getByLabelText('Nome de apresentação'), 'Gestor Atualizado');
  await user.clear(within(form).getByLabelText('E-mail'));
  await user.type(within(form).getByLabelText('E-mail'), 'novo.gestor@example.test');
  await user.click(within(form).getByRole('button', { name: 'Guardar alterações' }));

  expect(updateAdminUser).toHaveBeenCalledWith('u-2', {
    display_name: 'Gestor Atualizado',
    email: 'novo.gestor@example.test',
    assignments: [{ role: 'manager', project: '', pole: '', sector: '' }],
  });
});

it('exige confirmação para repor palavra-passe e apresenta a temporária uma única vez', async () => {
  const target: AdminUser = {
    id: 'u-3',
    username: 'operador.teste',
    email: 'operador@example.test',
    display_name: 'Operador Teste',
    active: true,
    is_superadmin: false,
    is_current: false,
    deletion_blocked_reason: null,
    assignments: [{ role: 'operator', project: '', pole: 'polo-1', sector: 'corte' }],
  };
  vi.mocked(resetAdminUserPassword).mockResolvedValue({
    user: { ...target },
    temporary_password: 'password-temporaria-sintetica',
  });
  const user = userEvent.setup();
  render(<UsersPanel users={[target]} onSave={vi.fn()} onDelete={vi.fn()} />);

  await user.click(await screen.findByRole('button', { name: 'Editar utilizador de operador@example.test' }));
  const form = screen.getByRole('form', { name: 'Editar utilizador' });
  await user.click(within(form).getByRole('button', { name: 'Repor palavra-passe' }));
  expect(within(form).getByRole('alertdialog', { name: 'Repor palavra-passe?' })).toBeVisible();
  expect(resetAdminUserPassword).not.toHaveBeenCalled();
  await user.click(within(form).getByRole('button', { name: 'Confirmar reposição' }));

  expect(resetAdminUserPassword).toHaveBeenCalledWith('u-3');
  expect(await within(form).findByRole('status', { name: 'Palavra-passe temporária' })).toHaveTextContent(
    'password-temporaria-sintetica',
  );
  expect(updateAdminUser).not.toHaveBeenCalled();
});
