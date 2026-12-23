import { useId, type ReactNode } from 'react';

export type Option<T extends string> = { value: T; label: string; hint?: string; swatch?: string };

/** A group of cards where one is chosen. Real radio buttons, so arrow keys work. */
export function Choices<T extends string>({ title, options, value, onChoose, compact }: {
  title: string; options: Option<T>[]; value: T; onChoose(value: T): void; compact?: boolean;
}) {
  const name = useId();
  return (
    <fieldset className={compact ? 'choices compact' : 'choices'}>
      <legend>{title}</legend>
      <div>
        {options.map(o => (
          <label key={o.value}>
            <input type="radio" name={name} checked={o.value === value} onChange={() => onChoose(o.value)} />
            {o.swatch && <span className="swatch" style={{ background: o.swatch }} />}
            <span><b>{o.label}</b>{o.hint && <small>{o.hint}</small>}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function Fold({ title, hint, open, onToggle, children }: {
  title: string; hint?: string; open: boolean; onToggle(open: boolean): void; children: ReactNode;
}) {
  return (
    <details className="fold" open={open} onToggle={e => {
      if (e.currentTarget.open !== open) onToggle(e.currentTarget.open);
    }}>
      <summary><h3>{title}</h3>{hint && <span>{hint}</span>}</summary>
      <div>{children}</div>
    </details>
  );
}

const PATHS = {
  kitchen: 'M4 3h16v18H4zM4 10h16M9 6.5h2M9 14v3',
  rooms: 'M4 12v7M20 12v7M4 16h16M6 12V8a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v4M4 12h16',
  shopping: 'M5 8h14l-1 12H6zM9 8V6a3 3 0 0 1 6 0v2',
  versions: 'M6 8a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM6 20a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM18 10a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM6 8v8M18 10c0 4-6 3-12 6',
  undo: 'M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3',
  redo: 'm15 14 5-5-5-5M20 9H10a6 6 0 0 0 0 12h3',
  sun: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5 19 19M5 19l1.5-1.5M17.5 6.5 19 5',
  close: 'M6 6l12 12M18 6 6 18'
};
export const Icon = ({ name }: { name: keyof typeof PATHS }) => (
  <svg viewBox="0 0 24 24" aria-hidden="true"><path d={PATHS[name]} /></svg>
);
