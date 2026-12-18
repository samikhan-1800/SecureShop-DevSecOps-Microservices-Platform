import {
  dateOnly,
  dateTime,
  diffProduct,
  draftFrom,
  emptyDraft,
  errorMessage,
  finalPrice,
  money,
  moneyCompact,
  parseMoney,
  receiptNumber,
  relativeTime,
  shortId,
  stockLevel,
  validateDraft,
} from '@/lib/format';
import { categoryImage, productImage } from '@/lib/productImages';
import type { ProductInput } from '@/lib/types';

const base: ProductInput = {
  sku: 'AUD-NEW-01',
  name: 'Harbor Buds',
  description: 'Wireless earbuds with a long battery life.',
  priceCents: 4999,
  category: 'Audio',
  stock: 12,
  accent: '#13254d',
  rating: 4.5,
  status: 'ACTIVE',
  discountPercent: 0,
};

describe('money & ids', () => {
  it('formats currency', () => {
    expect(money(123456)).toBe('$1,234.56');
    expect(moneyCompact(4999)).toBe('$49.99');
    expect(moneyCompact(250_000_00)).toBe('$250K');
  });
  it('builds short ids and receipt numbers', () => {
    expect(shortId('0b8e4f1a-6c2d')).toBe('0B8E4F1A');
    expect(receiptNumber({ id: 'abcdef12-0000', createdAt: '2026-12-19T10:00:00Z' })).toBe('SS-20261219-ABCDEF12');
  });
  it('formats dates', () => {
    expect(dateOnly('2026-12-19T10:00:00Z')).toMatch(/Dec 19, 2026/);
    expect(dateTime('2026-12-19T10:00:00Z')).toMatch(/Dec 19, 2026/);
    const now = new Date('2026-12-19T12:00:00Z');
    expect(relativeTime('2026-12-19T11:59:50Z', now)).toBe('just now');
    expect(relativeTime('2026-12-19T11:50:00Z', now)).toBe('10 min ago');
    expect(relativeTime('2026-12-19T09:00:00Z', now)).toBe('3 h ago');
    expect(relativeTime('2026-12-17T12:00:00Z', now)).toBe('2 d ago');
    expect(relativeTime('2026-11-01T12:00:00Z', now)).toMatch(/Nov 1, 2026/);
  });
});

describe('pricing & stock', () => {
  it('applies discounts', () => {
    expect(finalPrice(10000, 25)).toBe(7500);
    expect(finalPrice(999, 0)).toBe(999);
  });
  it('parses money input', () => {
    expect(parseMoney('$1,249.50')).toBe(124950);
    expect(parseMoney('12')).toBe(1200);
    expect(parseMoney('0')).toBeNull();
    expect(parseMoney('12.345')).toBeNull();
    expect(parseMoney('abc')).toBeNull();
  });
  it('labels stock levels', () => {
    expect(stockLevel(50, 'ARCHIVED').tone).toBe('muted');
    expect(stockLevel(50, 'OUT_OF_STOCK').label).toBe('Out of stock');
    expect(stockLevel(0, 'ACTIVE').tone).toBe('bad');
    expect(stockLevel(4, 'ACTIVE').label).toBe('Low · 4 left');
    expect(stockLevel(40, 'ACTIVE').tone).toBe('ok');
  });
});

describe('product form', () => {
  it('round-trips a product through the draft', () => {
    const { value, errors } = validateDraft(draftFrom(base));
    expect(errors).toEqual({});
    expect(value).toEqual(base);
  });
  it('normalises input', () => {
    const { value } = validateDraft({ ...draftFrom(base), sku: ' aud-x-9 ', price: '$10', rating: '4.56', name: '  Buds  ' });
    expect(value).toMatchObject({ sku: 'AUD-X-9', priceCents: 1000, rating: 4.6, name: 'Buds' });
  });
  it('reports every invalid field', () => {
    const { value, errors } = validateDraft({ ...emptyDraft(), stock: '-1', accent: 'blue', rating: '', discountPercent: '95' });
    expect(value).toBeNull();
    expect(Object.keys(errors).sort()).toEqual(['accent', 'category', 'description', 'discountPercent', 'name', 'price', 'rating', 'sku', 'stock']);
    expect(validateDraft({ ...draftFrom(base), rating: '7' }).errors.rating).toBeDefined();
    expect(validateDraft({ ...draftFrom(base), price: '200000' }).errors.price).toBeDefined();
  });
  it('diffs only changed fields', () => {
    expect(diffProduct(base, { ...base, stock: 3, discountPercent: 10 })).toEqual({ stock: 3, discountPercent: 10 });
    expect(diffProduct(base, base)).toEqual({});
  });
});

describe('errors & images', () => {
  it('maps API error codes to copy', () => {
    expect(errorMessage('sku_taken')).toMatch(/SKU/);
    expect(errorMessage('totally_unknown')).toMatch(/went wrong/);
  });
  it('resolves bundled catalogue photos', () => {
    expect(productImage({ id: '0b8e4f1a-6c2d-4e9b-8f3a-000000000001' })).toBe('/products/aud-hal-01.webp');
    expect(productImage({ sku: 'AUD-PEB-01' })).toBe('/products/aud-peb-01.webp');
    expect(productImage({ sku: 'NOPE' })).toBeNull();
    expect(categoryImage('Audio')).toBe('/products/aud-hal-01.webp');
    expect(categoryImage('Nope')).toBeNull();
  });
});
