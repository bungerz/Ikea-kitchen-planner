import { Component, Suspense, lazy, useEffect, useRef, type ReactNode } from 'react';
import type { FurniturePiece } from '../contracts';
import { useLang } from './i18n';

const AddFurniture = lazy(() => import('../atelier/AddFurniture.tsx'));

class Failed extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? this.props.fallback : this.props.children; }
}

/** The workshop brings its own title and close button. */
export function AddDialog({ piece, onAdd, onClose }: {
  piece?: FurniturePiece; onAdd(piece: FurniturePiece): void; onClose(): void;
}) {
  const { lang, tr } = useLang();
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { dialog.current!.showModal(); }, []);
  const waiting = (message: string) => (
    <div className="dialog-wait">
      <p role="status">{message}</p>
      <button onClick={onClose}>{tr('Fermer', 'Close')}</button>
    </div>
  );
  return (
    <dialog ref={dialog} aria-label={piece ? tr('Modifier un meuble', 'Edit a piece') : tr('Ajouter un meuble', 'Add a piece')}
      onClose={onClose}>
      <Failed fallback={waiting(tr('Cet outil n’a pas pu se charger. Vérifiez la connexion et réessayez.',
        'This tool could not load. Check the connection and try again.'))}>
        <Suspense fallback={waiting(tr('Chargement…', 'Loading…'))}>
          <AddFurniture lang={lang} piece={piece} onAdd={onAdd} onClose={onClose} />
        </Suspense>
      </Failed>
    </dialog>
  );
}
