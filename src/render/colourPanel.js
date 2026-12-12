import { AgXToneMapping, NeutralToneMapping } from 'three';
import { compareCharts, sampleChart, SWATCHES } from './colour.js';

async function readChart(file) {
  const image = await createImageBitmap(file);
  try {
    if (image.width > 4096 || image.height > 4096) throw new RangeError('4096 px');
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const ctx = canvas.getContext('2d', { colorSpace: 'srgb' });
    ctx.drawImage(image, 0, 0);
    const pixels = ctx.getImageData(0, 0, image.width, image.height);
    sampleChart(pixels);
    return pixels;
  } finally {
    image.close();
  }
}

export function mountColourPanel(root, { renderer, getLocale, setLighting, onToneChange, canMeasure }) {
  const by = key => root.querySelector('[data-' + key + ']');
  const t = (fr, en) => getLocale() === 'en' ? en : fr;
  const button = 'studio-subtle min-h-11 rounded-xl p-2 text-xs font-semibold';
  let charts = [], source, pending;

  function showResults() {
    const complete = charts[0] && charts[1];
    const results = complete && compareCharts(...charts);
    const comparison = by('comparison');
    comparison.hidden = !complete;
    if (complete) {
      comparison.querySelectorAll('canvas').forEach((canvas, i) => {
        canvas.width = charts[i].width;
        canvas.height = charts[i].height;
        canvas.getContext('2d').putImageData(charts[i], 0, 0);
      });
      by('summary').textContent = source + ' · ΔE00 ' +
        t('moyen ', 'mean ') + results.mean.toFixed(2) + ' · max ' + results.peak.toFixed(2) +
        (results.pass ? ' · ' + t('Objectif atteint', 'Target met') : ' · ' + t('Écart ≥ 3', 'Gap ≥ 3'));
    }
    by('swatches').innerHTML = SWATCHES.map((swatch, i) => `
      <li class="flex items-center gap-2 py-1">
        <span class="size-8 shrink-0 rounded-lg border border-studio-border" style="background:${swatch.hex}"></span>
        <span class="flex-1">${swatch.name}<br>${swatch.hex} · LRV ${swatch.lrv}%</span>
        ${complete ? '<span>ΔE00 ' + results.patches[i].delta.toFixed(2) + '</span>' : ''}
      </li>`).join('');
  }

  function refresh() {
    pending?.abort();
    const open = by('details')?.open;
    root.innerHTML = `
      <div class="studio-surface space-y-3 rounded-xl p-3 text-xs">
        <label class="flex flex-wrap items-center justify-between gap-2">${t('Rendu des couleurs', 'Tone mapping')}
          <select data-tone class="min-h-11 rounded-lg studio-subtle px-2">
            <option value="agx">AgX</option><option value="neutral">Khronos PBR Neutral</option>
          </select>
        </label>
        <div class="grid grid-cols-2 gap-2">
          <button type="button" class="${button}" data-day>D65 · ${t('Neutre', 'Neutral')}</button>
          <button type="button" class="${button}" data-winter>${t('Hiver · 18 h', 'Winter · 18:00')}</button>
        </div>
        <details data-details ${open ? 'open' : ''}>
          <summary class="cursor-pointer py-2 font-semibold">${t('Nuancier D65 et contrôle ΔE00', 'D65 swatches and ΔE00 test')}</summary>
          <p>${t('35 teintes sRGB du catalogue. Le test compare les deux moteurs sous une lumière blanche uniforme. La pièce et votre écran peuvent modifier la perception.', '35 catalog sRGB colors. Compare engines in uniform white light. Your room and display can affect perception.')}</p>
          <button data-measure type="button" class="${button} w-full my-2 studio-btn-active">${t('Rendre les deux mires', 'Render both charts')}</button>
          <details>
            <summary class="cursor-pointer py-2">${t('Comparer deux PNG locaux', 'Compare two local PNGs')}</summary>
            <p>${t('Mires de 7 × 5 cases carrées, dans cet ordre, sans marge.', 'Use 7 × 5 square patches in this order, without margins.')}</p>
            ${[t('Temps réel', 'Realtime'), 'Path tracing'].map(name =>
              `<label class="block py-2">${name}<input class="block max-w-full" type="file" accept="image/png"></label>`).join('')}
          </details>
          <p data-message role="status"></p>
          <div data-comparison hidden>
            <div class="grid grid-cols-2 gap-2 py-2">
              <figure><canvas class="w-full"></canvas><figcaption>${t('Temps réel', 'Realtime')}</figcaption></figure>
              <figure><canvas class="w-full"></canvas><figcaption>Path tracing</figcaption></figure>
            </div>
            <p data-summary aria-live="polite"></p>
          </div>
          <ul data-swatches class="max-h-64 overflow-auto mt-2" tabindex="0" aria-label="sRGB D65"></ul>
        </details>
      </div>`;
    by('tone').value = renderer.toneMapping === NeutralToneMapping ? 'neutral' : 'agx';
    by('tone').onchange = e => {
      renderer.toneMapping = e.target.value === 'neutral' ? NeutralToneMapping : AgXToneMapping;
      onToneChange();
    };
    by('day').onclick = () => setLighting('d65');
    by('winter').onclick = () => setLighting('winter');
    by('measure').onclick = async () => {
      if (!canMeasure()) {
        by('message').textContent = t('Revenez au temps réel pour lancer le test.', 'Return to realtime before testing.');
        return;
      }
      const current = new AbortController();
      pending = current;
      const mapper = renderer.toneMapping;
      by('measure').disabled = true;
      by('message').textContent = t('Rendu des mires…', 'Rendering charts…');
      charts = [];
      showResults();
      try {
        const { renderD65Charts } = await import('./colourChart.js');
        const pair = await renderD65Charts(mapper, current.signal);
        if (current.signal.aborted) return;
        pair.forEach(sampleChart);
        charts = pair;
        source = mapper === AgXToneMapping ? 'AgX' : 'Neutral';
        by('message').textContent = '';
        showResults();
      } catch {
        if (!current.signal.aborted) by('message').textContent = t('Rendu indisponible. Comparez deux mires PNG.', 'Render unavailable. Compare two PNG charts.');
      } finally {
        if (!current.signal.aborted) by('measure').disabled = false;
      }
    };
    const inputs = [...root.querySelectorAll('input[type="file"]')];
    for (const input of inputs) input.onchange = async () => {
      pending?.abort();
      const current = new AbortController();
      pending = current;
      by('measure').disabled = false;
      charts = [];
      showResults();
      if (inputs.some(el => !el.files.length)) {
        by('message').textContent = t('Choisissez les deux mires.', 'Choose both charts.');
        return;
      }
      try {
        const pair = await Promise.all(inputs.map(el => readChart(el.files[0])));
        if (current.signal.aborted) return;
        charts = pair;
        source = 'PNG';
        by('message').textContent = '';
        showResults();
      } catch {
        if (!current.signal.aborted) by('message').textContent = t('Vérifiez les mires 7 × 5 opaques.', 'Check the opaque 7 × 5 charts.');
      }
    };
    showResults();
  }
  refresh();
  return { refresh, dispose() { pending?.abort(); root.replaceChildren(); charts = []; } };
}
