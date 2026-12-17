/**
 * Riconoscimento del formato dai byte iniziali e lettura delle dimensioni,
 * senza decodificare l'immagine.
 */

export type ImageMime = 'image/jpeg' | 'image/png' | 'image/webp';

export interface ImageInfo {
  mime: ImageMime;
  width: number;
  height: number;
}

export function sniffImage(bytes: Uint8Array): ImageInfo | null {
  if (bytes.length < 24) return null;
  // PNG: 89 50 4E 47 0D 0A 1A 0A, poi chunk IHDR.
  if (
    bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
    bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a
  ) {
    if (String.fromCharCode(bytes[12], bytes[13], bytes[14], bytes[15]) !== 'IHDR') return null;
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    return valid({ mime: 'image/png', width: dv.getUint32(16), height: dv.getUint32(20) });
  }
  // JPEG: FF D8 FF.
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return jpegSize(bytes);
  }
  // WebP: "RIFF" .... "WEBP".
  if (
    ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 4) === 'WEBP' && bytes.length >= 30
  ) {
    const kind = ascii(bytes, 12, 4);
    if (kind === 'VP8X') {
      const w = 1 + (bytes[24] | (bytes[25] << 8) | (bytes[26] << 16));
      const h = 1 + (bytes[27] | (bytes[28] << 8) | (bytes[29] << 16));
      return valid({ mime: 'image/webp', width: w, height: h });
    }
    if (kind === 'VP8 ') {
      // Frame chiave: start code 9D 01 2A a offset 23.
      if (bytes[23] !== 0x9d || bytes[24] !== 0x01 || bytes[25] !== 0x2a) return null;
      const w = (bytes[26] | (bytes[27] << 8)) & 0x3fff;
      const h = (bytes[28] | (bytes[29] << 8)) & 0x3fff;
      return valid({ mime: 'image/webp', width: w, height: h });
    }
    if (kind === 'VP8L') {
      if (bytes[20] !== 0x2f) return null;
      const b0 = bytes[21], b1 = bytes[22], b2 = bytes[23], b3 = bytes[24];
      const w = 1 + (((b1 & 0x3f) << 8) | b0);
      const h = 1 + (((b3 & 0x0f) << 10) | (b2 << 2) | ((b1 & 0xc0) >> 6));
      return valid({ mime: 'image/webp', width: w, height: h });
    }
    return null;
  }
  return null;
}

function ascii(b: Uint8Array, start: number, len: number): string {
  let s = '';
  for (let i = start; i < start + len && i < b.length; i++) s += String.fromCharCode(b[i]);
  return s;
}

function valid(info: ImageInfo): ImageInfo | null {
  if (!(info.width > 0 && info.height > 0)) return null;
  if (info.width > 10000 || info.height > 10000) return null;
  return info;
}

function jpegSize(b: Uint8Array): ImageInfo | null {
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) return null;
    let marker = b[i + 1];
    // Byte di riempimento 0xFF.
    while (marker === 0xff && i + 2 < b.length) {
      i++;
      marker = b[i + 1];
    }
    i += 2;
    if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) continue;
    if (marker === 0xd9 || marker === 0xda) return null;
    const len = (b[i] << 8) | b[i + 1];
    if (len < 2) return null;
    // SOF0..SOF15 tranne DHT (C4), JPG (C8), DAC (CC).
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      if (i + 7 > b.length) return null;
      const h = (b[i + 3] << 8) | b[i + 4];
      const w = (b[i + 5] << 8) | b[i + 6];
      return valid({ mime: 'image/jpeg', width: w, height: h });
    }
    i += len;
  }
  return null;
}
