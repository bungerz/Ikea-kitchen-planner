import type { Label } from '../../store/types';
import { useLang } from '../i18n';

export function VersionsPanel({ past }: { past: Label[] }) {
  const { lang, tr } = useLang();
  return (
    <>
      <h2>Versions</h2>
      <section className="empty">
        <h3>{tr('Bientôt', 'Coming next')}</h3>
        <p>{tr('Vous pourrez garder plusieurs idées, les comparer et revenir à l’une d’elles.',
          'You will be able to keep several ideas, compare them and go back to one.')}</p>
        <p>{tr('Pour l’instant, vos changements sont enregistrés automatiquement dans ce navigateur.',
          'For now, your changes are saved automatically in this browser.')}</p>
      </section>
      {past.length > 0 && (
        <section className="group">
          <h3>{tr('Vos derniers changements', 'Your latest changes')}</h3>
          <ol className="history" reversed>
            {past.slice(-12).reverse().map((label, i) => <li key={past.length - i}>{label[lang]}</li>)}
          </ol>
        </section>
      )}
    </>
  );
}
