import qrcode from 'qrcode-generator';

/** Calcola il QR una volta sola e lo disegna come SVG nitido (un solo path). */
export function qrPath(text: string): { path: string; size: number } {
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount();
  let d = '';
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (!qr.isDark(r, c)) continue;
      // Unisce i moduli scuri consecutivi della riga in un solo rettangolo.
      let len = 1;
      while (c + len < n && qr.isDark(r, c + len)) len++;
      d += `M${c} ${r}h${len}v1h-${len}z`;
      c += len - 1;
    }
  }
  return { path: d, size: n };
}

export function QrCode({ text, class: cls, quiet = 4 }: { text: string; class?: string; quiet?: number }) {
  const { path, size } = qrPath(text);
  const total = size + quiet * 2;
  return (
    <svg
      class={cls}
      viewBox={`${-quiet} ${-quiet} ${total} ${total}`}
      shape-rendering="crispEdges"
      role="img"
      aria-label={`Codice QR: ${text}`}
    >
      <rect x={-quiet} y={-quiet} width={total} height={total} fill="#fff" />
      <path d={path} fill="#000" />
    </svg>
  );
}
