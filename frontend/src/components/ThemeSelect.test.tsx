import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { ThemeProvider, THEME_STORAGE_KEY } from '../app/theme';
import { ThemeSelect } from './ThemeSelect';

afterEach(() => {
  localStorage.removeItem(THEME_STORAGE_KEY);
  delete document.documentElement.dataset.theme;
  vi.unstubAllGlobals();
});

it('follows changes to the system preference and retains a manual override', () => {
  const media = Object.assign(new EventTarget(), { matches: true });
  vi.stubGlobal('matchMedia', () => media);
  const control = <ThemeProvider><ThemeSelect /></ThemeProvider>;
  const view = render(control);

  expect(screen.getByRole('button', { name: 'Tema atual: Sistema (Escuro)' })).toHaveAttribute('aria-expanded', 'false');
  expect(document.documentElement.dataset.theme).toBe('dark');
  act(() => {
    media.matches = false;
    media.dispatchEvent(new Event('change'));
  });
  const select = screen.getByRole('button', { name: 'Tema atual: Sistema (Claro)' });
  expect(document.documentElement.dataset.theme).toBe('light');

  fireEvent.click(select);
  expect(screen.getByRole('button', { name: 'Sistema' })).toHaveAttribute('aria-pressed', 'true');
  fireEvent.keyDown(screen.getByRole('button', { name: 'Claro' }), { key: 'Escape' });
  expect(select).toHaveFocus();
  expect(select).toHaveAttribute('aria-expanded', 'false');
  fireEvent.click(select);
  fireEvent.click(screen.getByRole('button', { name: 'Escuro' }));
  expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
  view.unmount();
  render(control);
  expect(screen.getByRole('button', { name: 'Tema atual: Escuro' })).toHaveAttribute('aria-expanded', 'false');
  expect(document.documentElement.dataset.theme).toBe('dark');
});
