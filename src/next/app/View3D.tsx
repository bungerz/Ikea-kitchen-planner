import { useEffect, useRef, useState, type RefObject } from 'react';
import type { Store } from '../store/store';
import { useLang } from './i18n';
import type { Events, FlatView } from './scene/view';

export function View3D({ store, view, events, onReady }: {
  store: Store; view: RefObject<FlatView | null>; events: RefObject<Events>; onReady(): void;
}) {
  const { tr } = useLang();
  const host = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'working' | 'failed'>('loading');

  useEffect(() => {
    let gone = false, stop = () => {};
    // The 3D code is loaded apart so that the controls appear first.
    import('./scene/view').then(({ createFlatView }) => createFlatView(host.current!, store.getState(), {
      pick: p => events.current.pick(p),
      move: (uid, pose) => events.current.move(uid, pose),
      problem: p => events.current.problem(p),
      status: s => { if (!gone) setStatus(s.working ? 'working' : 'ready'); events.current.status(s); }
    })).then(created => {
      if (gone) return created.dispose();
      view.current = created;
      // Browser checks ask where pieces are on screen.
      (window as any).planner = created;
      let state = store.getState();
      const unsubscribe = store.subscribe(() => {
        if (store.getState() !== state) created.sync(state = store.getState());
      });
      if (store.getState() !== state) created.sync(state = store.getState());
      stop = () => { unsubscribe(); created.dispose(); view.current = null; };
      setStatus(s => s === 'loading' ? 'ready' : s);
      onReady();
    }).catch(error => {
      console.error(error);
      if (!gone) setStatus('failed');
    });
    return () => { gone = true; stop(); };
  }, [store]);

  return (
    <>
      <div className="canvas" ref={host} aria-label={tr('Vue 3D de l’appartement', '3D view of the flat')} />
      <p className="status" role="status">
        {status === 'loading' && tr('Préparation de l’appartement…', 'Preparing the flat…')}
        {status === 'working' && tr('Calcul de la lumière du jour…', 'Working out the daylight…')}
        {status === 'failed' && tr('La vue 3D ne peut pas s’afficher sur cet appareil. Le reste fonctionne.',
          'The 3D view cannot be shown on this device. Everything else works.')}
      </p>
    </>
  );
}
