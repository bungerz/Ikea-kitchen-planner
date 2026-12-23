import { createContext, useContext } from 'react';
import type { Lang } from '../contracts';
import type { Problem } from '../store/place';
import type { ViewId } from './scene/views';

export const LangContext = createContext<Lang>('fr');

export function useLang() {
  const lang = useContext(LangContext);
  const tr = (fr: string, en: string) => lang === 'fr' ? fr : en;
  const money = (value: number) => new Intl.NumberFormat(lang === 'fr' ? 'fr-FR' : 'en-GB', {
    style: 'currency', currency: 'EUR', minimumFractionDigits: Number.isInteger(value) ? 0 : 2, maximumFractionDigits: 2
  }).format(value);
  return { lang, tr, money };
}

export type RoomId = Exclude<ViewId, 'all' | 'cuisine'>;

export const ROOM_NAMES: Record<ViewId, [string, string]> = {
  all: ['Tout l’appartement', 'Whole flat'], cuisine: ['Cuisine', 'Kitchen'], sejour: ['Séjour', 'Living room'],
  ch3: ['Chambre 3', 'Bedroom 3'], ch1: ['Chambre 1', 'Bedroom 1'], ch2: ['Chambre 2', 'Bedroom 2'],
  entree: ['Entrée', 'Hallway'], sdb: ['Salle de bain', 'Bathroom'], wc: ['WC', 'Toilet'], loggia: ['Loggia', 'Loggia']
};

export const ROOM_IDS: RoomId[] = ['sejour', 'ch3', 'ch1', 'ch2', 'entree', 'sdb', 'wc', 'loggia'];

export const PROBLEMS: Record<Problem, [string, string]> = {
  bounds: ['Dépasse de la pièce', 'Sticks out of the room'],
  collision: ['Touche un meuble ou un élément fixe', 'Touches furniture or a fixed part'],
  door: ['Gêne l’ouverture d’une porte', 'In the way of a door'],
  window: ['Trop près d’une fenêtre', 'Too close to a window'],
  walkway: ['Il reste moins de 80 cm pour passer', 'Less than 80 cm left to walk through'],
  outlet: ['Cache une prise ou une arrivée d’eau', 'Covers a socket or a water point'],
  room: ['Hors d’une pièce', 'Outside any room']
};

export const sizeText = ([w, h, d]: readonly number[]) => [w, d, h].map(v => Math.round(v * 100)).join(' × ') + ' cm';
