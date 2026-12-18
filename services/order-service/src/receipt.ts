import PDFDocument from 'pdfkit';
import { receiptNumber, shortId, STATUS_LABEL, type Order } from './domain';

const NAVY = '#13254d';
const ORANGE = '#f26b1d';
const INK = '#101828';
const MUTED = '#667085';
const LINE = '#eaecf0';

const money = (cents: number) =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(cents / 100);

const date = (d: Date) =>
  d.toLocaleString('en-US', { year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' }) +
  ' UTC';

/** A4 PDF receipt for one order. Pure: everything it prints comes from `order`. */
export function buildReceipt(order: Order): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margin: 48,
      info: { Title: `SecureShop receipt ${receiptNumber(order)}`, Author: 'SecureShop', Subject: `Order ${order.id}` },
    });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const left = 48;
    const right = doc.page.width - 48;
    const width = right - left;

    // Header band
    doc.rect(0, 0, doc.page.width, 118).fill(NAVY);
    doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(24).text('SecureShop', left, 40);
    doc.fillColor(ORANGE).circle(left + 146, 58, 3.5).fill();
    doc.fillColor('#c9d3e8').font('Helvetica').fontSize(10).text('Everyday tech, shipped securely.', left, 72);
    doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(13).text('RECEIPT', left, 42, { width, align: 'right' });
    doc.font('Helvetica').fontSize(10).fillColor('#c9d3e8').text(receiptNumber(order), left, 62, { width, align: 'right' });

    // Meta grid
    let y = 146;
    const meta: [string, string][] = [
      ['Order', `#${shortId(order.id)}`],
      ['Date', date(order.createdAt)],
      ['Status', STATUS_LABEL[order.status]],
      ['Payment', order.paymentLast4 ? `${order.paymentBrand ?? 'Card'} ending ${order.paymentLast4}` : 'Card'],
    ];
    const col = width / meta.length;
    meta.forEach(([label, value], i) => {
      doc.fillColor(MUTED).font('Helvetica').fontSize(8.5).text(label.toUpperCase(), left + i * col, y, { width: col - 10, characterSpacing: 0.6 });
      doc.fillColor(INK).font('Helvetica-Bold').fontSize(10.5).text(value, left + i * col, y + 14, { width: col - 10 });
    });

    // Addresses
    y = 214;
    doc.moveTo(left, y - 12).lineTo(right, y - 12).strokeColor(LINE).lineWidth(1).stroke();
    const half = width / 2;
    doc.fillColor(MUTED).font('Helvetica').fontSize(8.5).text('BILLED TO', left, y, { characterSpacing: 0.6 });
    doc.fillColor(INK).font('Helvetica-Bold').fontSize(10.5).text(order.customerName || 'Customer', left, y + 14);
    doc.font('Helvetica').fontSize(10).fillColor(MUTED).text(order.customerEmail || '-', left, y + 29);

    doc.fillColor(MUTED).font('Helvetica').fontSize(8.5).text('SHIP TO', left + half, y, { characterSpacing: 0.6 });
    const a = order.shippingAddress;
    const shipLines = a
      ? [a.fullName, a.line1, a.line2, `${a.city}, ${a.state} ${a.postalCode}`, a.country, a.phone].filter((l): l is string => Boolean(l))
      : ['No delivery address recorded'];
    doc.fillColor(INK).font('Helvetica-Bold').fontSize(10.5).text(shipLines[0], left + half, y + 14);
    doc.font('Helvetica').fontSize(10).fillColor(MUTED).text(shipLines.slice(1).join('\n'), left + half, y + 29, { lineGap: 1.5 });

    // Items table
    y = Math.max(doc.y, y + 40) + 26;
    const cols = { item: left, qty: left + width * 0.6, unit: left + width * 0.72, total: left + width * 0.86 };
    doc.rect(left, y, width, 26).fill('#f2f5fb');
    doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(9);
    doc.text('ITEM', cols.item + 10, y + 9);
    doc.text('QTY', cols.qty, y + 9, { width: 40, align: 'right' });
    doc.text('PRICE', cols.unit, y + 9, { width: 60, align: 'right' });
    doc.text('TOTAL', cols.total, y + 9, { width: right - cols.total - 10, align: 'right' });
    y += 34;

    for (const item of order.items) {
      if (y > doc.page.height - 200) {
        doc.addPage();
        y = 60;
      }
      doc.fillColor(INK).font('Helvetica-Bold').fontSize(10.5).text(item.name, cols.item + 10, y, { width: width * 0.55 });
      const sub = [item.sku, item.discountPercent ? `${item.discountPercent}% off ${money(item.originalUnitPriceCents)}` : '']
        .filter(Boolean)
        .join('  ·  ');
      if (sub) doc.fillColor(MUTED).font('Helvetica').fontSize(8.5).text(sub, cols.item + 10, y + 15);
      doc.fillColor(INK).font('Helvetica').fontSize(10.5);
      doc.text(String(item.quantity), cols.qty, y, { width: 40, align: 'right' });
      doc.text(money(item.unitPriceCents), cols.unit, y, { width: 60, align: 'right' });
      doc.font('Helvetica-Bold').text(money(item.unitPriceCents * item.quantity), cols.total, y, { width: right - cols.total - 10, align: 'right' });
      y += sub ? 36 : 28;
      doc.moveTo(left, y - 8).lineTo(right, y - 8).strokeColor(LINE).stroke();
    }

    // Totals
    y += 6;
    const totals: [string, string][] = [
      ['Subtotal', money(order.subtotalCents || order.totalCents)],
      ['Discount', order.discountCents ? `-${money(order.discountCents)}` : money(0)],
      ['Shipping', order.shippingCents ? money(order.shippingCents) : 'Free'],
    ];
    const tx = left + width * 0.55;
    const tw = right - tx;
    for (const [label, value] of totals) {
      doc.fillColor(MUTED).font('Helvetica').fontSize(10).text(label, tx, y, { width: tw / 2 });
      doc.fillColor(INK).text(value, tx + tw / 2, y, { width: tw / 2 - 10, align: 'right' });
      y += 18;
    }
    doc.rect(tx - 10, y + 2, tw + 10, 34).fill(NAVY);
    doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(12).text('Total paid', tx, y + 13, { width: tw / 2 });
    doc.text(money(order.totalCents), tx + tw / 2, y + 13, { width: tw / 2 - 10, align: 'right' });

    // Tracking + footer
    if (order.trackingNumber) {
      doc.fillColor(MUTED).font('Helvetica').fontSize(9.5).text(`Tracking number: ${order.trackingNumber}`, left, y + 12);
    }
    const fy = doc.page.height - 80;
    doc.moveTo(left, fy).lineTo(right, fy).strokeColor(LINE).stroke();
    doc.fillColor(MUTED).font('Helvetica').fontSize(8.5).text(
      'Thank you for shopping with SecureShop. This is a demo store: no real payment was taken and card numbers are never stored.\n' +
        `Order ID ${order.id}`,
      left,
      fy + 12,
      { width, align: 'center', lineGap: 2 },
    );

    doc.end();
  });
}
