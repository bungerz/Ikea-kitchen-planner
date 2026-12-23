import type { FurniturePiece, Lang, PlacedPiece } from '../contracts.ts';
import type { Layout } from '../kitchen/layout.ts';

export type Label = { fr: string; en: string };

export type Kitchen = {
  doorId: string; countertopId: string;
  backsplash: 'white' | 'subway' | 'matching' | 'warmStone';
  hardware: 'black' | 'brass' | 'steel';
  claustraHeight: 'off' | 'half' | 'full';
  claustraFinish: 'oak' | 'walnut' | 'black' | 'white';
  /** The cabinets. Absent while they are those of the IKEA plan. */
  layout?: Layout;
  comboA?: unknown;
};

/** A piece of furniture from the original catalogue, kept in the old app's shape. */
export type Item = {
  uid: string; kind: string; room: string; x: number; z: number; rotY?: number; y?: number;
  label?: string; modelId?: string; finish?: string; fabric?: string; chaise?: string;
  w?: number; d?: number; h?: number;
  [key: string]: unknown;
};

export type Paint = { paintId: string; coverage: 'all' | 'accent' };

/** Everything that may differ from one version to another. */
export type Design = {
  kitchen: Kitchen;
  items: Item[];
  placed: PlacedPiece[];
  paints: Record<string, Paint>;
  fixtures: Record<string, string>;
};

export type Status = 'to-buy' | 'ordered' | 'bought';

export type Purchase = {
  status?: Status;
  unitPriceEur?: number | null;
  url?: string;
  qty?: number;
  /** What the line was when it was marked, to list it after the design moves on. */
  snapshot?: { name: string; room: string; category: string; unitPriceEur: number | null; qty: number };
  [key: string]: unknown;
};

/** What belongs to the home whatever version is open. */
export type Project = {
  pieces: Record<string, FurniturePiece>;
  purchases: Record<string, Purchase>;
  budgetEur: number | null;
};

export type Season = 'spring' | 'summer' | 'autumn' | 'winter';

/** How the flat is shown. Not part of the design, not undone. */
export type Prefs = { lang: Lang; theme: 'light' | 'dark'; sunHour: number; sunSeason: Season; ceilings: boolean };

export type AppState = {
  design: Design; project: Project; prefs: Prefs;
  /** The saved version this design continues from. */ openVersion: string | null;
};
