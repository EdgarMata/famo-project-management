import { useId, useRef, useState } from 'react';
import { useTheme, type ThemePreference } from '../app/theme';

const modes: Record<ThemePreference, string> = { system: 'Sistema', light: 'Claro', dark: 'Escuro' };
const iconPaths = {
  system: 'M3 4h18v13H3z M8 21h8 M12 17v4',
  light: 'M12 2v2m0 16v2M2 12h2m16 0h2M4.9 4.9l1.5 1.5m11.2 11.2 1.5 1.5m0-14.2-1.5 1.5M6.4 17.6l-1.5 1.5M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0z',
  dark: 'M20.9 13.3A9 9 0 0 1 10.7 3.1a9 9 0 1 0 10.2 10.2z',
};

export function ThemeSelect() {
  const { preference, setTheme, theme } = useTheme();
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const optionsId = useId();
  const current = preference === 'system' ? `${modes.system} (${modes[theme]})` : modes[preference];

  function close() {
    trigger.current?.focus();
    setOpen(false);
  }

  return <div className="theme-picker"
    onBlur={event => {
      if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
    }}
    onKeyDown={event => {
      if (event.key === 'Escape' && open) {
        event.preventDefault();
        event.stopPropagation();
        close();
      }
    }}>
    <button ref={trigger} className="theme-toggle" type="button" aria-label={`Tema atual: ${current}`}
      title={`Tema atual: ${current}`} aria-expanded={open} aria-controls={optionsId} onClick={() => setOpen(!open)}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"
        strokeLinejoin="round" aria-hidden="true"><path d={iconPaths[preference]} /></svg>
    </button>
    <div id={optionsId} className="theme-options" role="group" aria-label="Opções de tema" hidden={!open}>
      {(Object.keys(modes) as ThemePreference[]).map(value => <button key={value} type="button"
        aria-pressed={preference === value} onClick={() => { setTheme(value); close(); }}>{modes[value]}</button>)}
    </div>
  </div>;
}
