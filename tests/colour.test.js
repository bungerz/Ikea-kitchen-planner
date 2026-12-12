import test from 'node:test';
import assert from 'node:assert/strict';
import { COLUMNS, ROWS, SWATCHES, compareCharts, deltaE00, linearToLab, sampleChart } from '../src/render/colour.js';

test('linear sRGB reference white maps to neutral D65 Lab', () => {
  const [l, a, b] = linearToLab([1, 1, 1]);
  assert.ok(Math.abs(l - 100) < 0.0001 && Math.abs(a) < 0.0001 && Math.abs(b) < 0.0001);
  assert.deepEqual(linearToLab([0, 0, 0]), [0, 0, 0]);
  assert.ok(Math.abs(linearToLab([1, 0, 0])[0] - 53.2408) < 0.001);
});

test('CIEDE2000 matches the Sharma, Wu and Dalal reference pairs, including grey and hue wrap', () => {
  // Supplementary test data, doi:10.1002/col.20070
  for (const [a, b, delta] of [
    [[50, 2.6772, -79.7751], [50, 0, -82.7485], 2.0425],
    [[50, 0, 0], [50, -1, 2], 2.3669],
    [[50, 2.49, -0.001], [50, -2.49, 0.0011], 7.2195],
    [[50, 2.5, 0], [73, 25, -18], 27.1492],
    [[60.2574, -34.0099, 36.2677], [60.4626, -34.1751, 39.4387], 1.2644]
  ]) {
    assert.ok(Math.abs(deltaE00(a, b) - delta) <= 0.00005);
    assert.ok(Math.abs(deltaE00(b, a) - delta) <= 0.00005);
  }
});

// Synthetic test fixtures verify the sampler only. They are never presented
// as output from a renderer or as evidence of actual colour parity.
function syntheticChart(side = 4) {
  const width = COLUMNS * side, height = ROWS * side;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const index = Math.floor(i / (width * side)) * COLUMNS + Math.floor((i % width) / side);
    const rgb = SWATCHES[index].hex.slice(1).match(/../g).map(c => parseInt(c, 16));
    data.set([...rgb, 255], i * 4);
  }
  return { data, width, height };
}

test('7 × 5 sampler ignores boundaries but a single failing patch rejects the pair', () => {
  assert.equal(SWATCHES.length, 35);
  const a = syntheticChart(), b = syntheticChart(8);
  b.data.fill(0, 0, 4);
  const same = compareCharts(a, b);
  assert.ok(same.pass && same.peak < 1e-10);
  for (let row = 2; row < 6; row++) {
    for (let col = 2; col < 6; col++) b.data.set([0, 0, 0, 255], 4 * (row * b.width + col));
  }
  const diff = compareCharts(a, b);
  assert.equal(diff.pass, false);
  assert.ok(diff.mean < 3 && diff.peak > 3);
  assert.equal(diff.patches[0].id, 'original-white');
});

test('blank frames, transparent patches and incorrect aspect ratios cannot demonstrate parity', () => {
  const frame = syntheticChart();
  assert.throws(() => sampleChart({ ...frame, width: 10 }), RangeError);
  frame.data.fill(0);
  assert.throws(() => sampleChart(frame), /alpha/);
  frame.data.fill(255);
  assert.throws(() => sampleChart(frame), /blank/);
});
