/**
 * Format réel d'une image, lu dans ses premiers octets : on ne fait confiance ni à l'extension
 * ni au Content-Type envoyés par le client.
 */
export type ImageFormat = { mime: 'image/jpeg'; extension: 'jpg' } | { mime: 'image/png'; extension: 'png' };

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

export function sniffImage(bytes: Uint8Array): ImageFormat | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { mime: 'image/jpeg', extension: 'jpg' };
  }
  if (bytes.length >= PNG.length && PNG.every((b, i) => bytes[i] === b)) {
    return { mime: 'image/png', extension: 'png' };
  }
  return null;
}

/** Contrat : « JPEG ou PNG, 1,5 Mo maximum ». */
export const MAX_PHOTO_BYTES = 1.5 * 1024 * 1024;
