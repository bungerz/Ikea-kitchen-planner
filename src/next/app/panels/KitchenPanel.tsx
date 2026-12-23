import { COUNTERTOPS, DOORS } from '../../../catalogs/materials.js';
import { KITCHEN_WORDS, setKitchen } from '../../store/commands';
import type { Command } from '../../store/store';
import type { Kitchen } from '../../store/types';
import { useLang } from '../i18n';
import { Choices } from '../ui';

const METALS = { black: '#26272a', brass: '#c3a05c', steel: 'linear-gradient(135deg, #eef0f2, #a9aeb4)' };
const SPLASH = {
  white: '#f7f7f4',
  subway: 'repeating-linear-gradient(0deg, #0000 0 9px, #bdb8ae 9px 10px), #f5f4f0',
  matching: 'linear-gradient(135deg, #d8cfc2 50%, #8a7c6a 50%)',
  warmStone: '#d9cdbb'
};
const SLATS = { oak: '#b88f5f', walnut: '#63432e', black: '#26272a', white: '#f4f3ee' };

export function KitchenPanel({ kitchen, act }: { kitchen: Kitchen; act(command: Command): void }) {
  const { lang, tr } = useLang();
  const word = (id: string) => {
    const text = KITCHEN_WORDS[id]?.[lang] ?? id;
    return text[0].toUpperCase() + text.slice(1);
  };
  const choose = <K extends keyof Kitchen>(key: K) => (value: Kitchen[K]) => act(setKitchen(key, value));
  const options = <T extends string>(ids: Record<T, string>) =>
    (Object.keys(ids) as T[]).map(value => ({ value, label: word(value), swatch: ids[value] }));

  const door = (DOORS as any[]).find(d => d.id === kitchen.doorId);
  const worktopKind = (id: string) => id.includes('quartz') ? 'quartz'
    : id.startsWith('karlby') ? tr('plaqué bois', 'wood veneer') : tr('stratifié', 'laminate');

  return (
    <>
      <h2>{tr('La cuisine', 'The kitchen')}</h2>
      <Choices title={tr('Façades', 'Fronts')} value={kitchen.doorId} onChoose={choose('doorId')}
        options={(DOORS as any[]).map(d => ({
          value: d.id, label: d.name, swatch: d.hex,
          hint: (d.glossGU >= 70 ? tr('brillant', 'gloss') : d.glossGU >= 20 ? tr('satiné', 'satin') : tr('mat', 'matt'))
            + (d.integratedHandle ? tr(' · sans poignée', ' · handleless') : '')
        }))} />
      <Choices title={tr('Plan de travail', 'Worktop')} value={kitchen.countertopId} onChoose={choose('countertopId')}
        options={(COUNTERTOPS as any[]).map(c => ({
          value: c.id, label: c.shortName, swatch: c.baseHex,
          hint: `${worktopKind(c.id)} · ${c.thicknessCm.toLocaleString(lang === 'fr' ? 'fr-FR' : 'en-GB')} cm`
        }))} />
      {door?.integratedHandle
        ? <p className="note">{tr('Cette façade a une prise de main intégrée, sans poignées à choisir.',
          'This front has a built-in grip, so there are no handles to choose.')}</p>
        : <Choices compact title={tr('Poignées', 'Handles')} value={kitchen.hardware} onChoose={choose('hardware')}
          options={options(METALS)} />}
      <Choices compact title={tr('Crédence', 'Backsplash')} value={kitchen.backsplash} onChoose={choose('backsplash')}
        options={options(SPLASH)} />
      <Choices compact title={tr('Claustra sur le muret', 'Slat screen on the half wall')}
        value={kitchen.claustraHeight} onChoose={choose('claustraHeight')}
        options={(['off', 'half', 'full'] as const).map(value => ({ value, label: word(value) }))} />
      {kitchen.claustraHeight !== 'off' &&
        <Choices compact title={tr('Teinte de la claustra', 'Slat screen finish')} value={kitchen.claustraFinish}
          onChoose={choose('claustraFinish')}
          options={(Object.keys(SLATS) as (keyof typeof SLATS)[]).map(value => ({
            value, swatch: SLATS[value],
            label: { oak: tr('Chêne', 'Oak'), walnut: tr('Noyer', 'Walnut'), black: tr('Noir', 'Black'), white: tr('Blanc', 'White') }[value]
          }))} />}
      <p className="note">{tr('Déplacer, ajouter ou retirer les meubles de cuisine un par un viendra dans une prochaine étape.',
        'Moving, adding or removing kitchen cabinets one by one comes in a later step.')}</p>
    </>
  );
}
