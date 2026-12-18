'use client';

import { useEffect, useMemo, useState } from 'react';
import { Icon } from '@/components/Icon';
import { ProductForm } from '@/components/ProductForm';
import { ProductBadge } from '@/components/StatusBadge';
import { Thumb } from '@/components/Thumb';
import { Alert, Button, codeOf, EmptyState, ErrorState, PageHead, StatCard, TableSkeleton, useDebounced, useLoad, useToast } from '@/components/ui';
import { api } from '@/lib/api';
import { errorMessage, money, PRODUCT_STATUS_LABEL, stockLevel } from '@/lib/format';
import { PRODUCT_STATUSES, type Product, type ProductStatus } from '@/lib/types';

export default function ProductsPage() {
  const toast = useToast();
  const [q, setQ] = useState('');
  const [status, setStatus] = useState<ProductStatus | 'ALL'>('ALL');
  const query = useDebounced(q.trim());
  const { data, error, loading, reload } = useLoad(() => api.products({ q: query || undefined, status: status === 'ALL' ? undefined : status }), [query, status]);
  const [editing, setEditing] = useState<Product | 'new' | null>(null);
  const [rowBusy, setRowBusy] = useState<string | null>(null);

  // Deep link from the dashboard: /products?edit=<id>
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get('edit');
    if (!id || !data) return;
    const p = data.items.find((x) => x.id === id);
    if (p) setEditing(p);
    window.history.replaceState(null, '', '/products');
  }, [data]);

  const categories = useMemo(() => [...new Set((data?.items ?? []).map((p) => p.category))].sort(), [data]);

  const quick = async (p: Product, patch: Partial<Pick<Product, 'status'>>, done: string) => {
    setRowBusy(p.id);
    try {
      await api.updateProduct(p.id, patch);
      toast('ok', done);
      reload();
    } catch (err) {
      toast('bad', errorMessage(codeOf(err)));
    } finally {
      setRowBusy(null);
    }
  };

  return (
    <>
      <PageHead
        title="Products"
        sub="Everything here is what shoppers see. Changes to price, stock, status and discounts apply instantly."
        actions={
          <>
            <Button variant="ghost" icon="refresh" busy={loading && !!data} onClick={reload}>
              Refresh
            </Button>
            <Button variant="accent" icon="plus" onClick={() => setEditing('new')} data-testid="admin-add-product">
              Add product
            </Button>
          </>
        }
      />
      <div className="grid grid--stats" style={{ marginBottom: 18 }}>
        <StatCard label="Products" icon="package" loading={!data && loading} value={data?.summary.total ?? '—'} sub="Including archived" />
        <StatCard label="Low stock" icon="alert" tone="warn" loading={!data && loading} value={data?.summary.lowStock ?? '—'} sub="10 units or fewer" />
        <StatCard label="Out of stock" icon="x" tone="accent" loading={!data && loading} value={data?.summary.outOfStock ?? '—'} sub="Cannot be purchased" />
        <StatCard label="On sale" icon="tag" tone="ok" loading={!data && loading} value={data?.summary.discounted ?? '—'} sub="With an active discount" />
      </div>
      {data?.media === 'disabled' && (
        <div style={{ marginBottom: 14 }}>
          <Alert tone="info">Photo uploads are disabled: no S3 media bucket is configured for product-service in this environment.</Alert>
        </div>
      )}
      <section className="card">
        <div className="toolbar">
          <div className="search">
            <Icon name="search" size={16} />
            <input className="input" placeholder="Search name, SKU or description" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search products" />
          </div>
          <div className="seg" role="group" aria-label="Filter by status">
            {(['ALL', ...PRODUCT_STATUSES] as const).map((s) => (
              <button type="button" key={s} aria-pressed={status === s} onClick={() => setStatus(s)}>
                {s === 'ALL' ? 'All' : PRODUCT_STATUS_LABEL[s]}
              </button>
            ))}
          </div>
        </div>
        {error && !data ? (
          <ErrorState error={error} onRetry={reload} />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Product</th>
                  <th>Category</th>
                  <th className="right">Price</th>
                  <th>Stock</th>
                  <th>Status</th>
                  <th className="right">Actions</th>
                </tr>
              </thead>
              {loading && !data ? (
                <TableSkeleton cols={6} />
              ) : (
                <tbody style={{ opacity: loading ? 0.6 : 1 }}>
                  {data?.items.map((p) => {
                    const lvl = stockLevel(p.stock, p.status);
                    return (
                      <tr key={p.id} data-testid="admin-product-row">
                        <td>
                          <div className="prod-cell">
                            <Thumb product={p} />
                            <div>
                              <div className="cell-main">{p.name}</div>
                              <div className="cell-sub mono">{p.sku}</div>
                            </div>
                          </div>
                        </td>
                        <td>{p.category}</td>
                        <td className="right num">
                          {p.discountPercent > 0 && <span className="strike">{money(p.priceCents)}</span>}
                          <span className="cell-main">{money(p.finalPriceCents)}</span>
                          {p.discountPercent > 0 && (
                            <div>
                              <span className="chip">-{p.discountPercent}%</span>
                            </div>
                          )}
                        </td>
                        <td>
                          <span className={`badge badge--${lvl.tone}`}>{lvl.label}</span>
                        </td>
                        <td>
                          <ProductBadge status={p.status} />
                        </td>
                        <td className="right">
                          <div style={{ display: 'inline-flex', gap: 6 }}>
                            {p.status === 'ACTIVE' && (
                              <Button variant="ghost" size="sm" busy={rowBusy === p.id} onClick={() => quick(p, { status: 'OUT_OF_STOCK' }, `${p.name} marked out of stock.`)}>
                                Mark sold out
                              </Button>
                            )}
                            {p.status !== 'ACTIVE' && (
                              <Button variant="ghost" size="sm" busy={rowBusy === p.id} onClick={() => quick(p, { status: 'ACTIVE' }, `${p.name} is back in the shop.`)}>
                                Activate
                              </Button>
                            )}
                            <Button variant="ghost" size="sm" icon="edit" onClick={() => setEditing(p)} aria-label={`Edit ${p.name}`}>
                              Edit
                            </Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              )}
            </table>
            {data && data.items.length === 0 && (
              <EmptyState title="No products found">{query || status !== 'ALL' ? 'Try another search or filter.' : 'Add your first product to start selling.'}</EmptyState>
            )}
          </div>
        )}
      </section>
      {editing && (
        <ProductForm
          product={editing === 'new' ? null : editing}
          categories={categories}
          mediaEnabled={data?.media !== 'disabled'}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            reload();
          }}
        />
      )}
    </>
  );
}
