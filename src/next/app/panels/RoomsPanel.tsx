import { useEffect, useState } from 'react';
import { DULUX_PAINTS } from '../../../catalogs/materials.js';
import { LIGHT_FIXTURES } from '../../../catalogs/furniture.js';
import { ROOM_WALL_SPECS } from '../../../core/floorplan.js';
import { furnitureLine } from '../../../core/budget.js';
import type { FurniturePiece } from '../../contracts';
import { SEED_PIECES } from '../../store/seed';
import { LAMPS, capital, nameOf, setFixture, setPaint } from '../../store/commands';
import { sameKind, type Problem } from '../../store/place';
import type { Command } from '../../store/store';
import type { AppState } from '../../store/types';
import { PROBLEMS, ROOM_IDS, ROOM_NAMES, sizeText, useLang, type RoomId } from '../i18n';
import { Choices, Fold } from '../ui';


export type Section = 'list' | 'add' | 'paint' | 'light';

export type RoomActions = {
  act(command: Command): void;
  setRoom(room: RoomId): void;
  select(uid: string | null): void;
  turn(uid: string): void;
  remove(uid: string): void;
  place(piece: FurniturePiece, replaces?: string): void;
  /** Move a placed piece to where another thing stands, and remove that thing. */
  swap(uid: string, oldUid: string): void;
  create(correct?: FurniturePiece): void;
  /** Delete from the library. */
  erase(piece: FurniturePiece): void;
};

export function RoomsPanel({ state, room, selected, problem, section, setSection, actions }: {
  state: AppState; room: RoomId; selected: string | null; problem: Problem | null;
  section: Section | null; setSection(section: Section | null): void; actions: RoomActions;
}) {
  const { lang, tr } = useLang();
  const { design, project } = state;
  const here = [
    ...design.items.filter(i => i.room === room).map(i => i.uid),
    ...design.placed.filter(p => p.room === room && project.pieces[p.pieceId]).map(p => p.uid)
  ];
  const paint = design.paints[room], lamp = design.fixtures[room];
  const accent = (ROOM_WALL_SPECS as any)[room]?.some((w: any) => w.isAccent);
  const fold = (id: Section) => ({ open: section === id, onToggle: (open: boolean) => setSection(open ? id : null) });
  const paintName = (DULUX_PAINTS as any[]).find(p => p.id === paint?.paintId)?.shortName;

  return (
    <>
      {/* The chosen piece comes first, so its buttons are in reach on a phone. */}
      {selected ? <Selected state={state} uid={selected} problem={problem} actions={actions} />
        : <h2>{tr('Les pièces', 'The rooms')}</h2>}
      <div className="chips" role="group" aria-label={tr('Pièce', 'Room')}>
        {ROOM_IDS.map(id => (
          <button key={id} aria-pressed={id === room} onClick={() => actions.setRoom(id)}>{tr(...ROOM_NAMES[id])}</button>
        ))}
      </div>

      <Fold title={tr('Meubles ici', 'Furniture here')} hint={String(here.length)} {...fold('list')}>
        {here.length ? (
          <ul className="list">
            {here.map(uid => (
              <li key={uid}>
                <button aria-pressed={uid === selected} onClick={() => actions.select(uid)}>{nameOf(state, uid, lang === 'fr')}</button>
              </li>
            ))}
          </ul>
        ) : <p className="note">{tr('Aucun meuble dans cette pièce.', 'No furniture in this room.')}</p>}
      </Fold>

      <Fold title={tr('Ajouter', 'Add')} {...fold('add')}>
        <ul className="pieces">
          {Object.values(project.pieces).map(piece => {
            const old = sameKind(piece, room, design, project.pieces)[0];
            return (
              <li key={piece.id}>
                {piece.photo && <img src={piece.photo} alt="" />}
                <span>
                  <b>{capital(piece.name)}</b>
                  <small>{sizeText(piece.blueprint.size)} · <Price value={piece.price} /></small>
                </span>
                <span className="row">
                  {old && <button className="primary" onClick={() => actions.place(piece, old)}>
                    {tr('Remplacer « ', 'Replace “') + nameOf(state, old, lang === 'fr') + tr(' »', '”')}
                  </button>}
                  <button className={old ? '' : 'primary'} onClick={() => actions.place(piece)}
                    aria-label={tr('Placer ', 'Place ') + piece.name}>{old ? tr('Placer à côté', 'Add beside') : tr('Placer', 'Place')}</button>
                  <button onClick={() => actions.create(piece)}
                    aria-label={tr('Modifier ', 'Edit ') + piece.name}>{tr('Modifier', 'Edit')}</button>
                  {!SEED_PIECES[piece.id] && <button className="danger" onClick={() => actions.erase(piece)}
                    aria-label={tr('Supprimer ', 'Delete ') + piece.name}>{tr('Supprimer', 'Delete')}</button>}
                </span>
              </li>
            );
          })}
        </ul>
        <button className="wide primary" onClick={() => actions.create()}>{tr('Ajouter un meuble', 'Add a piece')}</button>
        <p className="note">{tr('À partir de photos d’un produit, à sa taille réelle.', 'From photos of a product, at its real size.')}</p>
      </Fold>

      {paint && (
        <Fold title={tr('Couleur des murs', 'Wall colour')} hint={paintName} {...fold('paint')}>
          {accent && (
            <Choices compact title={tr('Où', 'Where')} value={paint.coverage}
              onChoose={coverage => actions.act(setPaint(room, { ...paint, coverage }))}
              options={[{ value: 'all' as const, label: tr('Tous les murs', 'All walls') },
                { value: 'accent' as const, label: tr('Un seul mur', 'One wall') }]} />
          )}
          <Choices compact title={tr('Teinte', 'Colour')} value={paint.paintId}
            onChoose={paintId => actions.act(setPaint(room, { ...paint, paintId }))}
            options={(DULUX_PAINTS as any[]).map(p => ({
              value: p.id, swatch: p.hex,
              label: p.id === 'original-white' ? tr('Blanc d’origine', 'Original white') : p.shortName
            }))} />
        </Fold>
      )}

      {lamp && (
        <Fold title={tr('Lumières', 'Lights')} hint={LAMPS[lamp]?.[lang === 'fr' ? 0 : 1]} {...fold('light')}>
          <Choices compact title={tr('Modèle au plafond', 'Ceiling model')} value={lamp}
            onChoose={style => actions.act(setFixture(room, style, { fr: LAMPS[style][0], en: LAMPS[style][1] }))}
            options={(LIGHT_FIXTURES as any[]).map(f => ({ value: f.id, swatch: f.swatch, label: tr(...LAMPS[f.id]) }))} />
        </Fold>
      )}
    </>
  );
}

function Price({ value }: { value: number | null }) {
  const { tr, money } = useLang();
  return <>{value === null ? tr('prix à compléter', 'price to be filled in') : money(value)}</>;
}

function Selected({ state, uid, problem, actions }: {
  state: AppState; uid: string; problem: Problem | null; actions: RoomActions;
}) {
  const { lang, tr } = useLang();
  const [replacing, setReplacing] = useState('');
  useEffect(() => setReplacing(''), [uid]);
  const item = state.design.items.find(i => i.uid === uid);
  const placed = state.design.placed.find(p => p.uid === uid);
  const piece = placed && state.project.pieces[placed.pieceId];
  if (!item && !piece) return null;
  const hanging = piece?.blueprint.mount === 'ceiling';
  const size = piece ? sizeText(piece.blueprint.size) : (furnitureLine(item, lang === 'fr') as any).dimensions + ' cm';
  const swaps = hanging ? [] : Object.values(state.project.pieces)
    .filter(p => p.blueprint.mount === 'floor' && p.id !== piece?.id);
  const twins = placed && piece ? sameKind(piece, placed.room, state.design, state.project.pieces) : [];

  return (
    <section className="selected" aria-label={tr('Meuble choisi', 'Chosen piece')}>
      <header>
        <h3>{nameOf(state, uid, lang === 'fr')}</h3>
        <button className="quiet" onClick={() => actions.select(null)}>{tr('Terminé', 'Done')}</button>
      </header>
      <p>{size}{piece && <> · <Price value={piece.price} /></>}</p>
      <p className={problem ? 'warning' : 'hint'} role="status">
        {problem ? tr(...PROBLEMS[problem])
          : tr('Glissez-le dans la vue, ou utilisez les flèches du clavier.', 'Drag it in the view, or use the arrow keys.')}
      </p>
      {twins.map(old => (
        <button key={old} className="wide primary" onClick={() => actions.swap(uid, old)}>
          {tr('Remplacer « ', 'Replace “') + nameOf(state, old, lang === 'fr') + tr(' »', '”')}
        </button>
      ))}
      <div className="row">
        {!hanging && <button onClick={() => actions.turn(uid)}>{tr('Tourner', 'Turn')}</button>}
        {piece && <button onClick={() => actions.create(piece)}>{tr('Modifier', 'Edit')}</button>}
        <button className="danger" onClick={() => actions.remove(uid)}>{tr('Retirer', 'Remove')}</button>
      </div>
      {swaps.length > 0 && (
        <select aria-label={tr('Remplacer par', 'Replace with')} value={replacing} onChange={e => {
          setReplacing('');
          const next = state.project.pieces[e.target.value];
          if (next) actions.place(next, uid);
        }}>
          <option value="">{tr('Remplacer par…', 'Replace with…')}</option>
          {swaps.map(p => <option key={p.id} value={p.id}>{capital(p.name)}</option>)}
        </select>
      )}
    </section>
  );
}
