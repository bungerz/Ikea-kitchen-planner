# CASSIOPÉE

3D planner for one flat: Lot 17 in Ambilly. French by default, with English and a dark theme under **Affichage**.

| Place | What you do there |
|---|---|
| **Cuisine** | Choose fronts, worktop, handles, backsplash and slat screen. |
| **Pièces** | Move, turn, replace or remove furniture, paint walls, choose lights, add a piece from photos. |
| **Achats** | Prices, links, purchase status, total and budget. |
| **Versions** | Save the plan as a version, go back to any of them and continue from it, compare, or take a single choice. |

## Add a piece from photos

**Pièces → Ajouter → Ajouter un meuble.** Give one to four photos and the product's dimensions. An AI model describes the piece as data (`src/next/furniture/blueprint.ts`), never as code, and the app checks it against the dimensions before building it. Prices and dimensions are never estimated.

This needs your own Gemini API key from Google AI Studio. It is kept in this browser only, and requests go straight from the browser to Google. Without a key, four example pieces are available.

## Saving

Changes save automatically in the browser under a new key. On the first visit the design of the previous app is imported. Its own saves are only read, never changed.

Versions are kept in the browser's IndexedDB. Purchases and the budget belong to the project, so they stay the same whichever version is open. **Versions → Sur un autre appareil** saves everything to a file that another device can open.

## Develop

Node.js 22 and a browser with WebGL2.

```sh
npm ci
npm run dev
npm test
npm run build
```

- `src/next/`: the app. `store` holds the design and has no 3D or interface code, `app` the interface and scene, `look` the light and materials, `versions` the saved versions, `furniture` the blueprint format, `atelier` the furniture workshop.
- `src/core/`, `src/catalogs/`, `src/builders/`: plan, rules, prices and geometry shared with the previous app.
- Served by `npm run dev` only: `look.html` and `atelier.html` (test pages) and `old.html` (the previous app, see [its notes](docs/v3-readme.md)).

Pushing to `main` publishes the site with GitHub Pages.
