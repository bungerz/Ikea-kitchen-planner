import { createRoot } from 'react-dom/client';
import { loadHistory, loadState, saveState, type Storage } from '../store/persist';
import { createStore } from '../store/store';
import { createLibrary } from '../versions/library';
import { App } from './App';
import './app.css';

/** Reading the property itself can throw in private browsing. */
function browserStorage(): Storage {
  try { return window.localStorage; }
  catch { return { getItem() { throw new Error('unavailable'); }, setItem() { throw new Error('unavailable'); } }; }
}

const storage = browserStorage();
const { state, notice, writable } = loadState(storage);
// Keep the imported or repaired project, so the first run happens once.
if (writable && (notice === 'imported' || notice === 'invalid')) saveState(storage, state);
const store = createStore(state, {
  save: (next, history) => !writable || saveState(storage, next, history),
  history: writable && !notice ? loadHistory(storage, state) : undefined
});

const library = createLibrary();
void library.load();

createRoot(document.getElementById('app')!).render(<App store={store} library={library} notice={notice} />);
