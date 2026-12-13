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
      superadmin: 'Superadmin', technical: 'Gabinete Técnico',
      production: 'Responsável de Produção', operator: 'Operador',
    },
    history: [],
    actions: [
      { key: 'access.manage', label: 'Gerir acessos', area: 'Administração', state: 'fixed',
        allowed: { superadmin: true, technical: false, production: false, operator: false } },
      { key: 'marks.record', label: 'Registar picagens', area: 'Picagens', state: 'available',
        allowed: { superadmin: true, technical: false, production: false, operator: true } },
    ],
  };
  vi.mocked(loadMatrix).mockResolvedValue(matrix);
  vi.mocked(saveMatrix).mockResolvedValue({
    ...matrix, actions: [matrix.actions[0], { ...matrix.actions[1], allowed: { ...matrix.actions[1].allowed, operator: false } }],
    history: [{
      id: 'change', role: 'operator', action: 'marks.record', allowed: false,
      changed_by: 'Admin de teste', changed_at: '2026-12-13T10:00:00Z',
    }],
  });
  const user = userEvent.setup();
  render(<PermissionsPanel />);

  const table = within(await screen.findByRole('table'));
  expect(table.getByRole('checkbox', { name: 'Gerir acessos · Superadmin' })).toBeDisabled();
  const superadminMark = table.getByRole('checkbox', { name: 'Registar picagens · Superadmin' });
  expect(superadminMark).toBeChecked();
  expect(superadminMark).toBeDisabled();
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
