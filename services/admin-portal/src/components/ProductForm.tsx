'use client';

import { useRef, useState } from 'react';
import { Icon } from './Icon';
import { Thumb } from './Thumb';
import { Alert, Button, codeOf, Modal, useToast } from './ui';
import { api, ApiError } from '@/lib/api';
import { diffProduct, draftFrom, emptyDraft, errorMessage, finalPrice, money, parseMoney, PRODUCT_STATUS_LABEL, validateDraft, type ProductDraft } from '@/lib/format';
import { prepareImage } from '@/lib/image';
import { PRODUCT_STATUSES, type Product, type ProductStatus } from '@/lib/types';

/** Add / edit a product, including stock, status, discount and photo. */
export function ProductForm({
  product,
  categories,
  mediaEnabled,
  onClose,
  onSaved,
}: {
  product: Product | null;
  categories: string[];
  mediaEnabled: boolean;
  onClose: () => void;
  onSaved: (p: Product) => void;
}) {
  const toast = useToast();
  const [draft, setDraft] = useState<ProductDraft>(product ? draftFrom(product) : emptyDraft());
  const [errors, setErrors] = useState<Partial<Record<keyof ProductDraft, string>>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const set = <K extends keyof ProductDraft>(k: K, v: ProductDraft[K]) => setDraft((d) => ({ ...d, [k]: v }));
  const price = parseMoney(draft.price);
  const discount = Number(draft.discountPercent) || 0;

  const pick = (f: File | undefined) => {
    if (!f) return;
    if (!/^image\/(jpeg|png|webp)$/.test(f.type)) {
      setError(errorMessage('unsupported_image'));
      return;
    }
    setError(null);
    setFile(f);
    setPreview((old) => {
      if (old) URL.revokeObjectURL(old);
      return URL.createObjectURL(f);
    });
  };

  const save = async () => {
    const { value, errors: errs } = validateDraft(draft);
    setErrors(errs);
    if (!value) {
      setError('Please fix the highlighted fields.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      let saved: Product;
      if (product) {
        const patch = diffProduct(product, value);
        saved = Object.keys(patch).length ? await api.updateProduct(product.id, patch) : product;
      } else {
        saved = await api.createProduct(value);
      }
      if (file) {
        try {
          saved = await api.uploadImage(saved.id, await prepareImage(file));
        } catch (err) {
          toast('bad', `Product saved, but the photo upload failed: ${errorMessage(codeOf(err))}`);
          onSaved(saved);
          return;
        }
      }
      toast('ok', product ? `${saved.name} updated. The shop shows the change immediately.` : `${saved.name} is now live in the shop.`);
      onSaved(saved);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'sku_taken') setErrors((e) => ({ ...e, sku: errorMessage('sku_taken') }));
      setError(errorMessage(codeOf(err)));
      setBusy(false);
    }
  };

  const field = (k: keyof ProductDraft, label: string, input: React.ReactNode, hint?: string, span?: boolean) => (
    <div className={`field${span ? ' span-2' : ''}`}>
      <label htmlFor={`pf-${k}`}>{label}</label>
      {input}
      {errors[k] ? <span className="field__err">{errors[k]}</span> : hint ? <span className="field__hint">{hint}</span> : null}
    </div>
  );
  const text = (k: keyof ProductDraft, extra: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <input id={`pf-${k}`} className="input" value={draft[k]} onChange={(e) => set(k, e.target.value)} aria-invalid={!!errors[k]} {...extra} />
  );

  return (
    <Modal
      title={product ? `Edit ${product.name}` : 'Add a product'}
      onClose={busy ? () => undefined : onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button busy={busy} onClick={save} icon="check" data-testid="admin-product-save">
            {product ? 'Save changes' : 'Publish product'}
          </Button>
        </>
      }
    >
      {error && <Alert tone="bad">{error}</Alert>}
      <div className="upload">
        {preview ? (
          <span className="thumb thumb--lg">
            {/* Local object URL preview of the file to upload. */}
            <img src={preview} alt="" />
          </span>
        ) : (
          <Thumb product={product ?? { sku: draft.sku }} large />
        )}
        <div style={{ flex: 1 }}>
          <b style={{ color: 'var(--ink)' }}>Product photo</b>
          <p className="muted" style={{ fontSize: 13 }}>
            {mediaEnabled ? 'JPEG, PNG or WebP. Resized to 1200px WebP and stored in Amazon S3.' : 'Image storage (S3) is not configured in this environment.'}
          </p>
        </div>
        <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => pick(e.target.files?.[0])} />
        <Button variant="ghost" size="sm" icon="upload" disabled={!mediaEnabled || busy} onClick={() => fileRef.current?.click()}>
          {file ? 'Change' : 'Upload'}
        </Button>
      </div>
      <div className="form-grid">
        {field('name', 'Name', text('name', { maxLength: 100, placeholder: 'e.g. Harbor Wireless Headphones' }))}
        {field('sku', 'SKU', text('sku', { maxLength: 32, placeholder: 'AUD-NEW-01', style: { textTransform: 'uppercase' } }), 'Unique stock-keeping unit')}
        {field(
          'description',
          'Description',
          <textarea id="pf-description" className="textarea" maxLength={1000} value={draft.description} onChange={(e) => set('description', e.target.value)} aria-invalid={!!errors.description} />,
          undefined,
          true,
        )}
        {field(
          'category',
          'Category',
          <>
            <input id="pf-category" className="input" list="pf-categories" value={draft.category} onChange={(e) => set('category', e.target.value)} aria-invalid={!!errors.category} />
            <datalist id="pf-categories">
              {categories.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </>,
          'Pick an existing one or type a new category',
        )}
        {field(
          'status',
          'Status',
          <select id="pf-status" className="select input" value={draft.status} onChange={(e) => set('status', e.target.value as ProductStatus)} data-testid="admin-product-status">
            {PRODUCT_STATUSES.map((s) => (
              <option key={s} value={s}>
                {PRODUCT_STATUS_LABEL[s]}
              </option>
            ))}
          </select>,
          draft.status === 'ARCHIVED' ? 'Hidden from the shop' : draft.status === 'OUT_OF_STOCK' ? 'Visible, but cannot be added to carts' : 'Visible and purchasable',
        )}
        {field('price', 'Price (USD)', text('price', { inputMode: 'decimal', placeholder: '49.99' }))}
        {field(
          'discountPercent',
          'Discount %',
          text('discountPercent', { inputMode: 'numeric', 'data-testid': 'admin-product-discount' } as React.InputHTMLAttributes<HTMLInputElement>),
          price && discount > 0 && discount <= 90 ? `Shoppers pay ${money(finalPrice(price, discount))} (was ${money(price)})` : '0 = no discount, up to 90',
        )}
        {field('stock', 'Units in stock', text('stock', { inputMode: 'numeric' }), 'At 0 the product shows as sold out')}
        {field('rating', 'Rating', text('rating', { inputMode: 'decimal' }), '0 – 5 stars')}
        {field(
          'accent',
          'Accent colour',
          <div className="color-row">
            <input type="color" value={/^#[0-9a-fA-F]{6}$/.test(draft.accent) ? draft.accent : '#13254d'} onChange={(e) => set('accent', e.target.value)} aria-label="Pick colour" />
            {text('accent', { maxLength: 7 })}
          </div>,
          'Used for the card art when there is no photo',
        )}
      </div>
      {product && product.status !== 'ARCHIVED' && draft.status === 'ARCHIVED' && (
        <Alert tone="warn">
          <Icon name="eye" size={14} style={{ display: 'inline', verticalAlign: '-2px' }} /> Archiving removes the product from the shop. Existing orders keep it.
        </Alert>
      )}
    </Modal>
  );
}
