/*
  docs/api.md, "my_tickets()": "The site draws the QR from `code`: the QR holds
  the code and nothing else." Also used by /staff/links to download printable
  QR PNGs for flyers. The QR library is lazy-loaded only when a QR is drawn.
*/
type QrInstance = {
  addData(data: string): void;
  make(): void;
  getModuleCount(): number;
  isDark(row: number, col: number): boolean;
  createSvgTag(opts: { cellSize: number; margin: number; scalable: boolean }): string;
};

type QrFactory = (typeNumber: 0, level: 'M') => QrInstance;

async function makeQr(data: string): Promise<QrInstance> {
  const mod = (await import('qrcode-generator')) as unknown as { default?: QrFactory } & QrFactory;
  const make = mod.default ?? mod;
  const qr = make(0, 'M');
  qr.addData(data);
  qr.make();
  return qr;
}

/** A complete, scalable SVG of the QR for a ticket `code` or URL. */
export async function ticketQrSvg(code: string): Promise<string> {
  const qr = await makeQr(code);
  return qr.createSvgTag({ cellSize: 4, margin: 8, scalable: true });
}

/** Draws a crisp high-contrast PNG data URL for any text/URL (e.g., flyer links). Browser only. */
export async function qrPngDataUrl(text: string, size = 640): Promise<string> {
  const qr = await makeQr(text);
  const count = qr.getModuleCount();
  const quiet = 4;
  const total = count + quiet * 2;
  const scale = Math.max(4, Math.floor(size / total));
  const px = total * scale;

  const canvas = document.createElement('canvas');
  canvas.width = px;
  canvas.height = px;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D unavailable');

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, px, px);
  ctx.fillStyle = '#0a0a0a';
  for (let r = 0; r < count; r += 1) {
    for (let c = 0; c < count; c += 1) {
      if (qr.isDark(r, c)) {
        ctx.fillRect((c + quiet) * scale, (r + quiet) * scale, scale, scale);
      }
    }
  }
  return canvas.toDataURL('image/png');
}
