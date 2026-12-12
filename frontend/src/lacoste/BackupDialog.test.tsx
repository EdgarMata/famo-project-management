import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { BackupDialog } from './BackupDialog';
import { previewBackup, restoreBackup, type Backup } from './backup';
import type { Platform } from './platform';

vi.mock('./backup', () => ({ previewBackup: vi.fn(), restoreBackup: vi.fn() }));

describe('Lacoste backup dialog', () => {
  it('keeps the dialog open when the file chooser is cancelled and allows the same ZIP again', async () => {
    Object.defineProperties(HTMLDialogElement.prototype, {
      showModal: { configurable: true, value(this: HTMLDialogElement) { this.open = true; } },
      close: { configurable: true, value(this: HTMLDialogElement) { this.open = false; } },
    });
    const backup: Backup = { records: [], files: [], refs: new Map(), existing: new Set(), missing: [] };
    vi.mocked(previewBackup).mockResolvedValue(backup);
    vi.mocked(restoreBackup).mockResolvedValue({ written: 0, skipped: 0, uploaded: 0 });
    const close = vi.fn();
    const platform = {} as Platform;
    render(<BackupDialog platform={platform} close={close} />);
    const input = screen.getByLabelText('Ficheiro ZIP');
    const submit = screen.getByRole('button', { name: 'Importar cópia' });
    const file = new File(['[]'], 'copia.zip', { type: 'application/zip' });

    fireEvent(input, new Event('cancel', { bubbles: true }));
    expect(close).not.toHaveBeenCalled();

    for (let attempt = 1; attempt <= 2; attempt++) {
      fireEvent.change(input, { target: { files: [file] } });
      await waitFor(() => expect(submit).toBeEnabled());
      fireEvent.click(submit);
      await waitFor(() => expect(restoreBackup).toHaveBeenCalledTimes(attempt));
      await waitFor(() => expect(submit).toBeDisabled());
    }

    expect(previewBackup).toHaveBeenCalledTimes(2);
    expect(close).not.toHaveBeenCalled();
  });
});
