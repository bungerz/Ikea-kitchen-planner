import type { AddFurnitureProps } from '../contracts.ts';

export default function AddFurniture({ onClose }: AddFurnitureProps) {
  return <button onClick={onClose}>Fermer</button>;
}
