import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { vi, expect, it } from 'vitest';

import { loadMatrix, saveMatrix, type Matrix } from '../catalogue/api';
import { PermissionsPanel } from './AccessAdmin';

vi.mock('../catalogue/api', () => ({
  loadMatrix: vi.fn(),
  saveMatrix: vi.fn(),
}));

it('edita a matriz pelo teclado, cancela o rascunho e apresenta o histórico guardado', async () => {
  const matrix: Matrix = {
    roles: {
      superadmin: 'Superadmin', admin: 'Admin', technical: 'Gabinete Técnico',
      production: 'Responsável de Produção', operator: 'Operador',
    },
    history: [],
    actions: [
      { key: 'access.manage', label: 'Gerir acessos', area: 'Administração', state: 'fixed',
        editable_roles: [],
        allowed: { superadmin: true, admin: false, technical: false, production: false, operator: false } },
      { key: 'marks.record', label: 'Registar picagens', area: 'Picagens', state: 'available',
        editable_roles: ['technical', 'production', 'operator'],
        allowed: { superadmin: true, admin: true, technical: false, production: false, operator: true } },
      { key: 'marks.record_all', label: 'Concluir uma operação em lote', area: 'Picagens', state: 'available',
        editable_roles: ['production'],
        allowed: { superadmin: true, admin: true, technical: false, production: true, operator: false } },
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
  expect(table.getByRole('checkbox', { name: 'Concluir uma operação em lote · Operador' })).toBeDisabled();
  const productionBatch = table.getByRole('checkbox', { name: 'Concluir uma operação em lote · Responsável de Produção' });
  expect(productionBatch).toBeChecked();
  expect(productionBatch).toBeEnabled();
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
