import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { FurniturePiece, Lang } from '../contracts.ts';
import AddFurniture from './AddFurniture.tsx';
import './page.css';

/* The workshop on its own. The planner opens the same component in a dialog. */

const asked = new URLSearchParams(location.search).get('lang');
const lang: Lang = asked === 'en' || asked === 'fr' ? asked : navigator.language.startsWith('en') ? 'en' : 'fr';
document.documentElement.lang = lang;

function Page() {
  const [piece, setPiece] = useState<FurniturePiece>();
  const [added, setAdded] = useState(false);
  const [round, setRound] = useState(0);
  const again = (next?: FurniturePiece) => { setPiece(next); setAdded(false); setRound(r => r + 1); };
  if (!added) return <AddFurniture key={round} lang={lang} piece={piece} onAdd={p => { setPiece(p); setAdded(true); }} onClose={() => again()} />;
  const price = piece!.price === null ? null : new Intl.NumberFormat(lang === 'fr' ? 'fr-FR' : 'en-GB', { style: 'currency', currency: 'EUR' }).format(piece!.price);
  return (
    <main className="atelier-added">
      <h1>{lang === 'fr' ? 'Meuble prêt' : 'Piece ready'}</h1>
      {piece!.photo && <img src={piece!.photo} alt="" />}
      <p>{[piece!.name, price].filter(Boolean).join(' · ')}</p>
      <button type="button" onClick={() => again(piece)}>{lang === 'fr' ? 'Le retoucher' : 'Adjust it'}</button>
      <button type="button" onClick={() => again()}>{lang === 'fr' ? 'Ajouter un autre meuble' : 'Add another piece'}</button>
    </main>
  );
}

createRoot(document.getElementById('app')!).render(<StrictMode><Page /></StrictMode>);
