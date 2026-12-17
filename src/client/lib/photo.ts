import { LIMITS } from '../../shared/config';

export interface PreparedPhoto {
  blob: Blob;
  width: number;
  height: number;
  url: string;
}

function loadImage(file: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('decode'));
    };
    img.src = url;
  });
}

function toBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob((b) => resolve(b), type, quality));
}

/**
 * Ridisegna la foto su canvas: applica l'orientamento EXIF (lo fa il browser
 * nel decodificare <img>), riduce a LIMITS.photoMaxSide e rimuove ogni
 * metadato (posizione GPS compresa), perché il canvas esporta solo i pixel.
 */
export async function preparePhoto(file: File): Promise<PreparedPhoto> {
  const img = await loadImage(file);
  try {
    const srcW = img.naturalWidth;
    const srcH = img.naturalHeight;
    if (!srcW || !srcH) throw new Error('decode');
    let side: number = LIMITS.photoMaxSide;
    const budget = LIMITS.photoMaxBytes - 8 * 1024;
    for (let attempt = 0; attempt < 6; attempt++) {
      const scale = Math.min(1, side / Math.max(srcW, srcH));
      const w = Math.max(1, Math.round(srcW * scale));
      const h = Math.max(1, Math.round(srcH * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('canvas');
      // Sfondo bianco: le PNG trasparenti diventano JPEG leggibili.
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, w, h);
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, w, h);
      for (const q of [0.82, 0.72, 0.62, 0.5]) {
        const blob = await toBlob(canvas, 'image/jpeg', q);
        if (blob && blob.size <= budget) {
          return { blob, width: w, height: h, url: URL.createObjectURL(blob) };
        }
      }
      side = Math.round(side * 0.75);
    }
    throw new Error('too_large');
  } finally {
    URL.revokeObjectURL(img.src);
  }
}
