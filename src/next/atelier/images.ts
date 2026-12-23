/* Photos are shrunk in the browser before they are sent or kept. */

export interface Photo { id: number; full: string; thumb: string }

function draw(source: ImageBitmap, long: number, quality: number) {
  const scale = Math.min(1, long / Math.max(source.width, source.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(source.width * scale));
  canvas.height = Math.max(1, Math.round(source.height * scale));
  const context = canvas.getContext('2d')!;
  // Transparent product cut-outs go on white, as in shop listings.
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.imageSmoothingQuality = 'high';
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', quality);
}

let next = 1;
/** Rejects when the browser cannot read the file (HEIC on most desktops, for one). */
export async function readPhoto(file: Blob): Promise<Photo> {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  try {
    return { id: next++, full: draw(bitmap, 1200, .85), thumb: draw(bitmap, 240, .7) };
  } finally {
    bitmap.close();
  }
}
