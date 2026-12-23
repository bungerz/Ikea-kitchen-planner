import { Component, Suspense, lazy, useEffect, useRef, type ReactNode } from 'react';
import type { FurniturePiece } from '../contracts';
import { useLang } from './i18n';
import { Icon } from './ui';

const AddFurniture = lazy(() => import('../atelier/AddFurniture.tsx'));

class Failed extends Component<{ message: string; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? <p role="alert">{this.props.message}</p> : this.props.children; }
}

export function AddDialog({ piece, onAdd, onClose }: {
  piece?: FurniturePiece; onAdd(piece: FurniturePiece): void; onClose(): void;
}) {
  const { lang, tr } = useLang();
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { dialog.current!.showModal(); }, []);
  return (
    <dialog ref={dialog} aria-labelledby="add-title" onClose={onClose}>
      <header>
        <h2 id="add-title">{piece ? tr('Corriger un meuble', 'Correct a piece') : tr('Ajouter un meuble', 'Add a piece')}</h2>
        <button className="icon" aria-label={tr('Fermer', 'Close')} onClick={onClose}><Icon name="close" /></button>
      </header>
      <Failed message={tr('Cet outil n’a pas pu se charger. Vérifiez la connexion et réessayez.',
        'This tool could not load. Check the connection and try again.')}>
        <Suspense fallback={<p>{tr('Chargement…', 'Loading…')}</p>}>
          <AddFurniture lang={lang} piece={piece} onAdd={onAdd} onClose={onClose} />
        </Suspense>
      </Failed>
    </dialog>
  );
}
