/**
 * Browser-side image preparation before upload: downscale to at most 1200px on
 * the long edge and re-encode as WebP, so uploads stay well below the 3 MB API
 * limit and the shop serves light images.
 */
export async function prepareImage(file: File, maxEdge = 1200): Promise<Blob> {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw new Error('unsupported_image');
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('unsupported_image');
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/webp', 0.86));
  if (!blob) return file;
  if (blob.size > 3 * 1024 * 1024) throw new Error('image_too_large');
  return blob;
}
