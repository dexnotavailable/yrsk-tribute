/*
  docs/api.md, "my_tickets()": "The site draws the QR from `code`: the QR holds
  the code and nothing else." This draws it, for the "my tickets" page.
  The QR library is loaded only when a QR is drawn, never on the front page.
*/
type QrFactory = (
  typeNumber: 0,
  level: 'M',
) => { addData(data: string): void; make(): void; createSvgTag(opts: { cellSize: number; margin: number; scalable: boolean }): string };

/** A complete, scalable SVG of the QR for a ticket `code`. */
export async function ticketQrSvg(code: string): Promise<string> {
  const mod = (await import('qrcode-generator')) as unknown as { default?: QrFactory } & QrFactory;
  const make = mod.default ?? mod;
  const qr = make(0, 'M');
  qr.addData(code);
  qr.make();
  return qr.createSvgTag({ cellSize: 4, margin: 8, scalable: true });
}
