/** E-mail rendering (pure, unit-tested). Inline styles only: mail clients ignore <style>. */

export interface MailOrder {
  id: string;
  receiptNumber?: string;
  status?: string;
  statusLabel?: string;
  totalCents: number;
  subtotalCents?: number;
  discountCents?: number;
  shippingCents?: number;
  trackingNumber?: string | null;
  createdAt?: string;
  items?: { name: string; quantity: number; unitPriceCents: number }[];
  shippingAddress?: {
    fullName: string;
    line1: string;
    line2?: string | null;
    city: string;
    state: string;
    postalCode: string;
    country: string;
  } | null;
  paymentBrand?: string | null;
  paymentLast4?: string | null;
}

export interface Rendered {
  subject: string;
  html: string;
  text: string;
}

export const formatMoney = (cents: number) =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(cents / 100);

export const shortId = (id: string) => id.slice(0, 8).toUpperCase();

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

const NAVY = '#13254d';
const ORANGE = '#f26b1d';

/** What each status means for the customer (subject line + headline + body). */
export const STATUS_COPY: Record<string, { subject: string; headline: string; body: string }> = {
  PAID: { subject: 'is confirmed', headline: 'Your order is confirmed', body: 'Payment was approved and we have started preparing your order.' },
  PROCESSING: { subject: 'is being prepared', headline: 'We are packing your order', body: 'Your items have been picked and are being packed in our warehouse.' },
  SHIPPED: { subject: 'has shipped', headline: 'Your order is on its way', body: 'Your parcel has left our warehouse and is with the courier.' },
  DELIVERED: { subject: 'was delivered', headline: 'Your order was delivered', body: 'Your parcel has been delivered. We hope you love it!' },
  CANCELLED: { subject: 'was cancelled', headline: 'Your order was cancelled', body: 'Your order has been cancelled. Any payment taken has been refunded in full.' },
  REFUNDED: { subject: 'was refunded', headline: 'Your refund is on its way', body: 'We have issued a full refund to the card you paid with.' },
  PAYMENT_FAILED: { subject: 'payment failed', headline: 'Your payment did not go through', body: 'The payment for this order was declined. No money was taken.' },
};

function layout(opts: { preheader: string; headline: string; intro: string; body: string; cta?: { label: string; href: string } }): string {
  const cta = opts.cta
    ? `<tr><td style="padding:8px 32px 28px"><a href="${esc(opts.cta.href)}" style="display:inline-block;background:${NAVY};color:#ffffff;text-decoration:none;font-weight:700;font-size:15px;padding:13px 22px;border-radius:10px">${esc(opts.cta.label)}</a></td></tr>`
    : '';
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(opts.headline)}</title></head>
<body style="margin:0;padding:0;background:#f6f5f2;font-family:Inter,Segoe UI,Helvetica,Arial,sans-serif;color:#101828">
<span style="display:none!important;opacity:0;color:transparent;height:0;width:0;overflow:hidden">${esc(opts.preheader)}</span>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f6f5f2;padding:28px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border-radius:18px;overflow:hidden;border:1px solid #eaecf0">
<tr><td style="background:${NAVY};padding:22px 32px;color:#ffffff;font-size:20px;font-weight:800;letter-spacing:-0.02em">SecureShop<span style="color:${ORANGE}">.</span></td></tr>
<tr><td style="padding:30px 32px 6px"><h1 style="margin:0 0 10px;font-size:24px;line-height:1.25;color:#101828">${esc(opts.headline)}</h1>
<p style="margin:0;font-size:15px;line-height:1.6;color:#475467">${opts.intro}</p></td></tr>
${opts.body}
${cta}
<tr><td style="padding:18px 32px 26px;border-top:1px solid #eaecf0;font-size:12px;line-height:1.6;color:#98a2b3">You are receiving this e-mail because you have an account at SecureShop. This is a demo store: no real payments are taken.</td></tr>
</table></td></tr></table></body></html>`;
}

function orderTable(order: MailOrder): string {
  const rows = (order.items ?? [])
    .map(
      (i) =>
        `<tr><td style="padding:10px 0;border-bottom:1px solid #f2f4f7;font-size:14px">${esc(i.name)} <span style="color:#98a2b3">× ${i.quantity}</span></td><td align="right" style="padding:10px 0;border-bottom:1px solid #f2f4f7;font-size:14px;font-weight:600">${formatMoney(i.unitPriceCents * i.quantity)}</td></tr>`,
    )
    .join('');
  const line = (label: string, value: string, strong = false) =>
    `<tr><td style="padding:4px 0;font-size:${strong ? 16 : 14}px;color:${strong ? '#101828' : '#475467'};font-weight:${strong ? 800 : 400}">${label}</td><td align="right" style="padding:4px 0;font-size:${strong ? 16 : 14}px;font-weight:${strong ? 800 : 600}">${value}</td></tr>`;
  const totals = [
    order.subtotalCents !== undefined && order.subtotalCents !== order.totalCents ? line('Subtotal', formatMoney(order.subtotalCents)) : '',
    order.discountCents ? line('Discount', `-${formatMoney(order.discountCents)}`) : '',
    line('Shipping', order.shippingCents ? formatMoney(order.shippingCents) : 'Free'),
    line('Total', formatMoney(order.totalCents), true),
  ].join('');
  const a = order.shippingAddress;
  const address = a
    ? `<p style="margin:18px 0 0;font-size:13px;line-height:1.6;color:#475467"><strong style="color:#101828">Delivering to</strong><br>${esc(a.fullName)}<br>${esc(a.line1)}${a.line2 ? `, ${esc(a.line2)}` : ''}<br>${esc(a.city)}, ${esc(a.state)} ${esc(a.postalCode)}, ${esc(a.country)}</p>`
    : '';
  return `<tr><td style="padding:18px 32px 8px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f8fafd;border:1px solid #e3e9f5;border-radius:12px;padding:14px 18px">
<tr><td style="font-size:12px;color:#667085;text-transform:uppercase;letter-spacing:.08em">Order</td><td align="right" style="font-size:14px;font-weight:700;font-family:monospace">#${shortId(order.id)}</td></tr>
${order.receiptNumber ? `<tr><td style="font-size:12px;color:#667085;text-transform:uppercase;letter-spacing:.08em">Receipt</td><td align="right" style="font-size:13px;font-family:monospace">${esc(order.receiptNumber)}</td></tr>` : ''}
</table>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:12px">${rows}${totals}</table>
${address}</td></tr>`;
}

function orderText(order: MailOrder): string {
  return [
    `Order:  #${shortId(order.id)}`,
    ...(order.items ?? []).map((i) => `  ${i.quantity} x ${i.name}  ${formatMoney(i.unitPriceCents * i.quantity)}`),
    order.discountCents ? `Discount: -${formatMoney(order.discountCents)}` : '',
    `Total:  ${formatMoney(order.totalCents)}`,
  ]
    .filter(Boolean)
    .join('\n');
}

export function renderOrderConfirmation(input: { name?: string; order: MailOrder; storefrontUrl?: string }): Rendered {
  const id = shortId(input.order.id);
  const href = input.storefrontUrl ? `${input.storefrontUrl}/orders/${input.order.id}` : undefined;
  const hello = input.name ? `Hi ${esc(input.name.split(' ')[0])}, thanks` : 'Thanks';
  return {
    subject: `Order #${id} confirmed - thank you!`,
    html: layout({
      preheader: `We have received your order #${id} (${formatMoney(input.order.totalCents)}).`,
      headline: 'Thanks for your order!',
      intro: `${hello} for shopping with SecureShop. Your payment was approved and we will e-mail you again when your order ships.`,
      body: orderTable(input.order),
      cta: href ? { label: 'View order & receipt', href } : undefined,
    }),
    text: `Thanks for your order!\n\n${orderText(input.order)}\n${href ? `\nView your order and receipt: ${href}\n` : ''}`,
  };
}

export function renderOrderStatus(input: { name?: string; order: MailOrder; note?: string | null; storefrontUrl?: string }): Rendered {
  const id = shortId(input.order.id);
  const status = input.order.status ?? 'PAID';
  const copy = STATUS_COPY[status] ?? { subject: 'was updated', headline: 'Your order was updated', body: `New status: ${status}.` };
  const href = input.storefrontUrl ? `${input.storefrontUrl}/orders/${input.order.id}` : undefined;
  const extras = [
    input.order.trackingNumber && status === 'SHIPPED'
      ? `<p style="margin:0 0 8px;font-size:14px;color:#475467">Tracking number: <strong style="font-family:monospace;color:#101828">${esc(input.order.trackingNumber)}</strong></p>`
      : '',
    input.note
      ? `<p style="margin:0;padding:12px 14px;border-left:3px solid ${ORANGE};background:#fff5ee;border-radius:8px;font-size:14px;color:#475467">${esc(input.note)}</p>`
      : '',
  ].join('');
  return {
    subject: `Order #${id} ${copy.subject}`,
    html: layout({
      preheader: `${copy.headline} (order #${id}).`,
      headline: copy.headline,
      intro: `${input.name ? `Hi ${esc(input.name.split(' ')[0])}, ` : ''}${copy.body}`,
      body: `${extras ? `<tr><td style="padding:16px 32px 0">${extras}</td></tr>` : ''}${orderTable(input.order)}`,
      cta: href ? { label: 'Track your order', href } : undefined,
    }),
    text: [
      copy.headline,
      '',
      copy.body,
      input.order.trackingNumber && status === 'SHIPPED' ? `Tracking number: ${input.order.trackingNumber}` : '',
      input.note ? `Note: ${input.note}` : '',
      '',
      orderText(input.order),
      href ? `\nTrack your order: ${href}` : '',
    ]
      .filter((l) => l !== undefined)
      .join('\n'),
  };
}

export function renderWelcome(input: { name: string; storefrontUrl?: string }): Rendered {
  const first = input.name.split(' ')[0];
  return {
    subject: `Welcome to SecureShop, ${first}!`,
    html: layout({
      preheader: 'Your account is ready.',
      headline: `Welcome, ${esc(first)}!`,
      intro: 'Your SecureShop account is ready. Save your delivery addresses, track every order and download receipts from your account.',
      body: '',
      cta: input.storefrontUrl ? { label: 'Start shopping', href: input.storefrontUrl } : undefined,
    }),
    text: `Welcome to SecureShop, ${first}!\n\nYour account is ready.${input.storefrontUrl ? `\n\n${input.storefrontUrl}` : ''}`,
  };
}

export function renderTest(): Rendered {
  return {
    subject: 'SecureShop test e-mail',
    html: layout({
      preheader: 'E-mail delivery is working.',
      headline: 'E-mail delivery works',
      intro: 'This test message was sent from the SecureShop admin console through Amazon SES.',
      body: '',
    }),
    text: 'E-mail delivery works. This test message was sent from the SecureShop admin console through Amazon SES.',
  };
}
