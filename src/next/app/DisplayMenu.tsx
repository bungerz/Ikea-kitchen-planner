import { useEffect, useRef, useState } from 'react';
import type { Prefs, Season } from '../store/types';
import { useLang } from './i18n';
import { Choices, Icon } from './ui';

const hourText = (hour: number) => `${Math.floor(hour)} h${hour % 1 ? ' 30' : ''}`;

export function DisplayMenu({ prefs, change }: { prefs: Prefs; change(patch: Partial<Prefs>): void }) {
  const { tr } = useLang();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!root.current!.contains(e.target as Node)) setOpen(false); };
    const escape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      setOpen(false);
      root.current!.querySelector('button')!.focus();
    };
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', escape, true);
    return () => {
      document.removeEventListener('pointerdown', away);
      document.removeEventListener('keydown', escape, true);
    };
  }, [open]);

  return (
    <div className="display" ref={root}>
      <button className="pill" aria-expanded={open} aria-controls="display-menu" onClick={() => setOpen(!open)}>
        <Icon name="sun" />{tr('Affichage', 'Display')}
      </button>
      {open && (
        <div id="display-menu" className="popover">
          <label className="field">
            <span>{tr('Heure du soleil', 'Time of day')} : <b>{hourText(prefs.sunHour)}</b></span>
            <input type="range" min={7} max={21} step={.5} value={prefs.sunHour}
              onChange={e => change({ sunHour: Number(e.target.value) })} />
          </label>
          <label className="field">
            <span>{tr('Saison', 'Season')}</span>
            <select value={prefs.sunSeason} onChange={e => change({ sunSeason: e.target.value as Season })}>
              <option value="spring">{tr('Printemps', 'Spring')}</option>
              <option value="summer">{tr('Été', 'Summer')}</option>
              <option value="autumn">{tr('Automne', 'Autumn')}</option>
              <option value="winter">{tr('Hiver', 'Winter')}</option>
            </select>
          </label>
          <label className="check">
            <input type="checkbox" checked={prefs.ceilings} onChange={e => change({ ceilings: e.target.checked })} />
            {tr('Plafonds, vus de l’intérieur', 'Ceilings, seen from inside')}
          </label>
          <Choices compact title={tr('Langue', 'Language')} value={prefs.lang} onChoose={lang => change({ lang })}
            options={[{ value: 'fr' as const, label: 'Français' }, { value: 'en' as const, label: 'English' }]} />
          <Choices compact title={tr('Thème', 'Theme')} value={prefs.theme} onChoose={theme => change({ theme })}
            options={[{ value: 'light' as const, label: tr('Clair', 'Light') }, { value: 'dark' as const, label: tr('Sombre', 'Dark') }]} />
        </div>
      )}
    </div>
  );
}
