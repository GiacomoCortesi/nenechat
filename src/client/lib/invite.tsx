import { QrCode, qrPath } from './qr';

/** Il codice stanza a gruppi regolari (8 → 4+4, 10 → 5+5), più facile da dettare. */
export function formatCode(code: string): string {
  const size = code.length % 4 === 0 ? 4 : code.length % 5 === 0 ? 5 : code.length % 3 === 0 ? 3 : 4;
  return (code.match(new RegExp(`.{1,${size}}`, 'g')) ?? []).join(' ');
}

const STEPS = [
  'Inquadra il QR con la fotocamera del telefono',
  'Scegli un nickname: niente app, niente registrazione',
  'Scrivi! I messaggi compaiono sul maxischermo',
];

/** Locandina A4 visibile solo in stampa (Stampa → Salva come PDF). */
export function PrintInvite({ partyName, joinUrl, host, code }: { partyName: string; joinUrl: string; host: string; code: string }) {
  return (
    <div class="print-invite" aria-hidden="true">
      <div class="pi-bar">{partyName}</div>
      <div class="pi-sub">Entra nella chat della festa</div>
      <QrCode text={joinUrl} class="pi-qr" />
      <ol class="pi-steps">
        {STEPS.map((s) => (
          <li>{s}</li>
        ))}
      </ol>
      <div class="pi-alt">
        Senza fotocamera? Apri <b>{host}</b>
        {code ? (
          <>
            {' '}e inserisci il codice <b>{formatCode(code)}</b>
          </>
        ) : (
          ' dal browser del telefono'
        )}
      </div>
      <div class="pi-note">Messaggi e foto saranno proiettati in pubblico.</div>
    </div>
  );
}

/** La stessa locandina come immagine PNG (A4 a 150 dpi), disegnata su canvas. */
export async function invitePng(p: { partyName: string; joinUrl: string; host: string; code: string }): Promise<Blob> {
  const W = 1240;
  const H = 1754;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  const font = (px: number, bold = false) => `${bold ? 'bold ' : ''}${px}px Tahoma, Verdana, "Segoe UI", sans-serif`;
  g.fillStyle = '#fff';
  g.fillRect(0, 0, W, H);

  // Barra del titolo in stile Luna.
  const bar = g.createLinearGradient(0, 60, 0, 220);
  bar.addColorStop(0, '#3d95ff');
  bar.addColorStop(0.1, '#0a5fe0');
  bar.addColorStop(0.9, '#0047c9');
  bar.addColorStop(1, '#00309c');
  g.fillStyle = bar;
  roundRect(g, 60, 60, W - 120, 160, 24);
  g.fill();
  g.fillStyle = '#fff';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = font(fit(g, p.partyName, W - 200, 84), true);
  g.fillText(p.partyName, W / 2, 142);

  g.fillStyle = '#1d3a7a';
  g.font = font(52);
  g.fillText('Entra nella chat della festa', W / 2, 300);

  // QR con zona di rispetto.
  const { path, size } = qrPath(p.joinUrl);
  const qrSide = 760;
  const qx = (W - qrSide) / 2;
  const qy = 370;
  const scale = qrSide / (size + 8);
  g.save();
  g.translate(qx + 4 * scale, qy + 4 * scale);
  g.scale(scale, scale);
  g.fillStyle = '#000';
  g.fill(new Path2D(path));
  g.restore();
  g.strokeStyle = '#7f9db9';
  g.lineWidth = 4;
  roundRect(g, qx, qy, qrSide, qrSide, 16);
  g.stroke();

  g.textAlign = 'left';
  g.fillStyle = '#000';
  let y = qy + qrSide + 110;
  STEPS.forEach((s, i) => {
    g.fillStyle = '#0a5fe0';
    g.beginPath();
    g.arc(170, y, 34, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#fff';
    g.font = font(40, true);
    g.textAlign = 'center';
    g.fillText(String(i + 1), 170, y + 2);
    g.textAlign = 'left';
    g.fillStyle = '#000';
    g.font = font(fit(g, s, W - 340, 40));
    g.fillText(s, 230, y);
    y += 100;
  });

  g.textAlign = 'center';
  g.fillStyle = '#333';
  const alt = p.code
    ? `Senza fotocamera? Apri ${p.host} e inserisci il codice ${formatCode(p.code)}`
    : `Senza fotocamera? Apri ${p.host} dal browser del telefono`;
  g.font = font(fit(g, alt, W - 140, 34));
  g.fillText(alt, W / 2, H - 150);
  g.fillStyle = '#666';
  g.font = font(30);
  g.fillText('Messaggi e foto saranno proiettati in pubblico.', W / 2, H - 90);

  return new Promise((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error('png'))), 'image/png'));
}

function fit(g: CanvasRenderingContext2D, text: string, maxWidth: number, px: number): number {
  for (; px > 16; px -= 2) {
    g.font = `bold ${px}px Tahoma, Verdana, sans-serif`;
    if (g.measureText(text).width <= maxWidth) break;
  }
  return px;
}

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

export async function downloadInvitePng(p: { partyName: string; joinUrl: string; host: string; code: string }) {
  const blob = await invitePng(p);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'invito-nene-chat.png';
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
