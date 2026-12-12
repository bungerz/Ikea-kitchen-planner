# CASSIOPÉE 3D Studio · Design proposal

**Phase 1 · For review** · [Audit](v3-audit.md) · [Desktop](wireframes/desktop.svg) · [Unfolded](wireframes/unfolded.svg) · [Folded](wireframes/folded.svg) · [Current screenshots](v3-baseline.md#baseline-screenshots) · [Phase plan](v3-plan.md)

The same task appears in all three wireframes. The user has pinned BODBYN Blanc cassé as A and is previewing HAVSTORP Beige as B. The kitchen drawing shows the intended framing. Use the existing model for dimensions and a calibrated view for colour decisions.

## Information architecture

| Area | Contents |
|---|---|
| Workspace | **Pièce** jumps to a room or the apartment overview. **3D / Plan / Visite** changes the camera. Layers include ceilings, context, door swings and TMA points. |
| Tools | **Ajouter** includes catalogue and GLB import. **Cuisine**, **Finitions** and **Lumière** edit the room. **Créer IA**, **Photo** and **Achats** open dedicated tasks. |
| Inspector | Selection or active task owns a single panel. Show its name, changes and one primary action. Put advanced settings under **Options**. Closing a preview restores the saved selection. |
| Project | Undo, redo, **Historique**, command search, scenarios A/B/C, JSON backup, language, theme and quality. Keep scenario saves separate from kitchen comparisons. Indicate save failures and offer a JSON backup. |

## Layouts

**Desktop · 1360 × 820 example.** Keep the canvas between the tool rail and a collapsible 360 px inspector. The inspector resizes the viewport. The bottom tools act on the scene. The header controls the project and camera.

![Desktop with preview B and six named finishes in the right inspector](wireframes/desktop.svg)

**Unfolded · 900 × 820 example.** Use reported viewport segments when available. Reserve the gap for the hinge. Keep the canvas and its controls in one segment and the inspector in the other. Stack them for a horizontal hinge. Without segment data, use two panes when a 360 px canvas and a 320 px panel fit. Keep the active task, selection, camera and draft during resizing.

![Unfolded view with the scene and controls left of the hinge, finishes on the right](wireframes/unfolded.svg)

**Folded · 390 × 844 example.** Use one bottom sheet with collapsed, half and full heights. Tapping the handle also changes height. Keep the primary action above the bottom navigation and safe area. Collapse to show the scene tools during manipulation. **Menu** exposes all remaining tools. Keep the input and action visible above the software keyboard.

<img src="wireframes/folded.svg" width="320" alt="Folded view with a single finish sheet, comparison tabs and a thumb-reachable Apply button">

## Four tasks

1. **Change doors.** Select the kitchen or choose **Cuisine → Façades**. Pin the current combo as A. Preview B under identical light and camera settings. Switch between A and B by tap or Space with canvas focus. Compare D65 and winter at 18:00. **Appliquer la finition B** commits one undoable change.
2. **Design and place.** In **Créer IA**, type or dictate a request. Show dimensions, material, room, anchor and budget. Ask one question only for a blocking ambiguity. Show the provider or offline recipe, progress and **Annuler**. Validate before preview. Check windows, outlets, collisions, door swings and a continuous 80 cm route. Show clearances in cm. Offer **Ajuster** and **Régénérer**. If blocked, explain why and keep **Placer** disabled. Placing or refining commits the object, position and purchase row together.
3. **Render a photo.** Choose **Photo**, a view, profile and output size. Offer the kitchen from the séjour, master suite and loggia at sunset, individually or as a batch. Keep the preview visible with stage, samples and cancel. **Enregistrer le PNG** becomes available when ready. Label raw fallback explicitly. Exiting stops the render and returns to editing.
4. **Export purchases.** Open **Achats** to review furniture, kitchen, paint and lights. Sort, filter by room, brand or status and edit inline. On narrow screens expand each row for secondary fields. Mark suggested products **À vérifier** with a search link. Leave unknown references and prices blank. Label custom costs as estimates. Show room, brand and apartment totals. **Exporter** confirms the scope and offers CSV, XLSX or a printable PDF quote.

## Interaction and visual rules

- **Movement.** Drag empty space to orbit, pinch to zoom and pan with two fingers. In **Déplacer**, drag selected items with 5 cm snapping, wall guides and live gaps. Use Shift-click or **Sélection** to group items. Provide an object list, numeric positions and arrow nudges. In **Visite**, left thumb moves and right thumb looks. Also offer step buttons and WASD/ZQSD.
- **Keyboard.** Ctrl/Cmd+K searches all commands. Ctrl/Cmd+Z undoes a change and Ctrl/Cmd+Shift+Z redoes it. **Historique** lists named changes. Escape backs out one level. Keep shortcuts scoped to the canvas when they would override standard controls. Restore focus, make closed panels inert and announce errors and progress.
- **Tokens.** Light surface, text and accent use `#FFFFFF`, `#1C322F`, `#215B4C`. Dark uses `#182622`, `#F3F6F2`, `#A7DEC7`. Use Inter with system fallback, 16 px body, 14 px controls, 24 px headings, a 4 px spacing grid and 10/20 px control/sheet radii. Use line icons and visible labels. Keep touch targets at least 44 × 44 CSS px.
- **Access.** Default to French, with a persistent English switch. Preserve product names and references. Target WCAG 2.2 AA with 4.5:1 normal text and 3:1 control boundaries and focus rings. Support zoom, programmatic names, selected states and keyboard alternatives for every gesture. Use a check mark alongside colour. Reduce 160 ms transitions and camera travel to instant changes with reduced motion.
