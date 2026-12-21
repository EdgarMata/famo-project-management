import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { vi, expect, it } from 'vitest';

import {
  loadMatrix, loadProjectOptions, saveMatrix, saveUserAccess,
  type AdminUser, type Matrix,
} from '../catalogue/api';
import { PermissionsPanel, UsersPanel } from './AccessAdmin';

vi.mock('../catalogue/api', () => ({
  loadMatrix: vi.fn(),
  loadProjectOptions: vi.fn(),
  saveMatrix: vi.fn(),
  saveUserAccess: vi.fn(),
}));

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
  vi.mocked(saveUserAccess).mockResolvedValue({
    ...target,
    assignments: [{ role: 'operator', project: '', pole: 'polo-2', sector: 'corte' }],
  });
  const user = userEvent.setup();
  const onSave = vi.fn();
  render(<UsersPanel users={[target]} onSave={onSave} onDelete={vi.fn()} />);

  await user.click(await screen.findByRole('button', { name: 'Editar acessos de tecnico@example.test' }));
  const form = screen.getByRole('form', { name: 'Editar acessos' });
  expect(within(form).queryByLabelText('Projeto')).not.toBeInTheDocument();
  expect(within(form).getByText(/Todos os projetos/)).toBeVisible();

  await user.selectOptions(within(form).getByLabelText('Perfil'), 'operator');
  expect(within(form).queryByLabelText('Projeto')).not.toBeInTheDocument();
  await user.selectOptions(within(form).getByLabelText('Polo'), 'polo-2');
  await user.selectOptions(within(form).getByLabelText('Setor'), 'corte');
  await user.click(within(form).getByRole('button', { name: 'Guardar' }));

  expect(saveUserAccess).toHaveBeenCalledWith('u-1', {
    assignments: [{ role: 'operator', project: '', pole: 'polo-2', sector: 'corte' }],
  });
  expect(onSave).toHaveBeenCalled();
});
