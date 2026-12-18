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
