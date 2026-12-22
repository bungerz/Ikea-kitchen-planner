import type { Blueprint } from './furniture/blueprint.ts';

/* Shared between the app shell (src/next/app) and the furniture workshop
 * (src/next/atelier). Change it only together with both sides. */

export type Lang = 'fr' | 'en';

/** A product built from photos. It belongs to the project, not to a version. */
export interface FurniturePiece {
  id: string; name: string; brand?: string; url?: string;
  /** Euros. Null until the user or a source gives one; never estimated. */ price: number | null;
  blueprint: Blueprint;
  /** Small JPEG data URL, kept in this browser only. */ photo?: string;
  createdAt: string;
}

/** Where a piece stands in one version of the design. Metres and radians. */
export interface PlacedPiece { uid: string; pieceId: string; room: string; x: number; z: number; rotY: number }

/** Implemented by src/next/atelier/AddFurniture.tsx (default export), loaded lazily by the shell. */
export interface AddFurnitureProps {
  lang: Lang;
  /** An existing piece to correct, or nothing to start a new one. */ piece?: FurniturePiece;
  onAdd(piece: FurniturePiece): void;
  onClose(): void;
}
