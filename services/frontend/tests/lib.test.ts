import { cardBrand, formatCardNumber, formatExpiry, validateCard, TEST_CARD } from '../src/lib/card';
import { errorMessage, formatPrice, initials, pluralize, shortId } from '../src/lib/format';
import { categoryImage, productImage } from '../src/lib/productImages';

describe('format', () => {
  it('formats prices from cents', () => {
    expect(formatPrice(12900)).toBe('$129.00');
    expect(formatPrice(5)).toBe('$0.05');
  });

  it('builds initials and short ids', () => {
    expect(initials('Ada Lovelace')).toBe('AL');
    expect(initials('  grace ')).toBe('G');
    expect(initials('')).toBe('?');
    expect(shortId('0b8e4f1a-6c2d-4e9b-8f3a-000000000001')).toBe('0B8E4F1A');
  });

  it('pluralizes', () => {
    expect(pluralize(1, 'item')).toBe('1 item');
    expect(pluralize(3, 'item')).toBe('3 items');
  });

  it('maps error codes to friendly messages', () => {
    expect(errorMessage('invalid_credentials')).toMatch(/do not match/);
    expect(errorMessage('something_new')).toMatch(/went wrong/);
  });
});

describe('card input', () => {
  it('groups card digits and strips junk', () => {
    expect(formatCardNumber('4242424242424242')).toBe(TEST_CARD);
    expect(formatCardNumber('4242-4242 abc')).toBe('4242 4242');
  });

  it('formats expiry as MM/YY', () => {
    expect(formatExpiry('1230')).toBe('12/30');
    expect(formatExpiry('1')).toBe('1');
    expect(formatExpiry('12/309')).toBe('12/30');
  });

  it('detects card brand', () => {
    expect(cardBrand(TEST_CARD)).toBe('visa');
    expect(cardBrand('5555 5555 5555 4444')).toBe('mastercard');
    expect(cardBrand('3782 822463 10005')).toBe('amex');
    expect(cardBrand('6011')).toBe('card');
  });

  it('validates the checkout form', () => {
    expect(validateCard({ number: TEST_CARD, expiry: '12/30', cvc: '123', name: 'Ada' })).toEqual({});
    expect(Object.keys(validateCard({ number: '1', expiry: '13/30', cvc: '1', name: ' ' })).sort()).toEqual([
      'cvc',
      'expiry',
      'name',
      'number',
    ]);
  });
});

describe('productImages', () => {
  it('resolves a photo by catalogue id or by cart productId', () => {
    expect(productImage({ id: '0b8e4f1a-6c2d-4e9b-8f3a-000000000001' })).toBe('/products/aud-hal-01.webp');
    expect(productImage({ productId: '0b8e4f1a-6c2d-4e9b-8f3a-000000000010' })).toBe('/products/wrk-key-01.webp');
  });

  it('falls back to a known SKU, case-insensitively', () => {
    expect(productImage({ id: 'unknown', sku: 'OUT-CAN-01' })).toBe('/products/out-can-01.webp');
  });

  it('returns null when there is no photo', () => {
    expect(productImage({ sku: 'NEW-SKU-99' })).toBeNull();
    expect(productImage({})).toBeNull();
  });

  it('has a cover photo per category', () => {
    expect(categoryImage('Audio')).toBe('/products/aud-hal-01.webp');
    expect(categoryImage('Garden')).toBeNull();
  });
});

describe('orders, pricing and addresses', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const f = require('../src/lib/format') as typeof import('../src/lib/format');

  it('labels every order status and receipt numbers', () => {
    expect(f.ORDER_STATUS_LABEL.PAID).toBe('Paid');
    expect(f.ORDER_STATUS_LABEL.SHIPPED).toBe('Shipped');
    expect(f.receiptNumber({ id: 'abcdef12-0000', createdAt: '2026-12-19T10:00:00Z' })).toBe('SS-20261219-ABCDEF12');
    expect(f.formatDateTime('2026-12-19T10:00:00Z')).toMatch(/Dec 19, 2026/);
  });

  it('tracks fulfilment progress', () => {
    expect(f.fulfilmentStep('PAID')).toBe(0);
    expect(f.fulfilmentStep('DELIVERED')).toBe(3);
    expect(f.fulfilmentStep('CANCELLED')).toBe(-1);
    expect(f.CUSTOMER_CANCELLABLE).toContain('PROCESSING');
  });

  it('derives sale pricing with defaults for older replies', () => {
    expect(f.pricing({ priceCents: 10000, stock: 5, discountPercent: 20, finalPriceCents: 8000, available: true, status: 'ACTIVE' })).toMatchObject({
      final: 8000,
      onSale: true,
      savings: 2000,
      available: true,
    });
    expect(f.pricing({ priceCents: 999, stock: 0 })).toMatchObject({ final: 999, onSale: false, available: false });
    expect(f.pricing({ priceCents: 1000, stock: 3, discountPercent: 10 })).toMatchObject({ final: 900, available: true });
    expect(f.pricing({ priceCents: 1000, stock: 3, status: 'OUT_OF_STOCK' }).available).toBe(false);
  });

  it('validates delivery addresses', () => {
    const ok = { ...f.emptyAddress('Ada'), phone: '+1 555 0100', line1: '1 Main St', city: 'Springfield', state: 'IL', postalCode: '62701' };
    expect(f.validateAddress(ok)).toEqual({});
    const bad = f.validateAddress({ ...f.emptyAddress(), phone: 'x', label: '', line2: 'y'.repeat(130), city: 'c'.repeat(61) });
    expect(Object.keys(bad).sort()).toEqual(['city', 'fullName', 'label', 'line1', 'line2', 'phone', 'postalCode', 'state']);
    expect(f.addressLines({ ...ok, line2: null })).toEqual(['1 Main St', 'Springfield, IL 62701', 'United States']);
  });

  it('maps the new error codes', () => {
    expect(f.errorMessage('items_unavailable')).toMatch(/no longer available/);
    expect(f.errorMessage('wrong_password')).toMatch(/incorrect/);
  });
});

describe('product photos', () => {
  it('prefers the uploaded S3 photo', () => {
    expect(productImage({ id: 'x', imageUrl: '/api/products/x/image?v=1' })).toBe('/api/products/x/image?v=1');
  });
});
