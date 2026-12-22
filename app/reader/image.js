// Prepares a photo for the reader: upright (EXIF rotation applied), at most 1800 px on the long
// side, JPEG. Returns { data: base64 without the data: prefix, mediaType, width, height }.
export const MAX_SIDE = 1800;

export async function prepareImage(file, { maxSide = MAX_SIDE, quality = 0.88 } = {}) {
  if (!file.type.startsWith('image/')) throw new Error('not an image');
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const scale = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bmp.width * scale));
  canvas.height = Math.max(1, Math.round(bmp.height * scale));
  canvas.getContext('2d').drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close?.();
  const blob = await new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('could not encode the photo'))), 'image/jpeg', quality));
  const data = await new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1]);
    r.onerror = () => reject(new Error('could not read the photo'));
    r.readAsDataURL(blob);
  });
  return { data, mediaType: 'image/jpeg', width: canvas.width, height: canvas.height };
}
