'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Icon } from '@/components/Icon';
import { Badge, Button, EmptyState, ErrorState, PageHead, StatCard, TableSkeleton, useDebounced, useLoad } from '@/components/ui';
import { api } from '@/lib/api';
import { dateOnly } from '@/lib/format';
import type { Role, UserStats } from '@/lib/types';

const PAGE_SIZE = 20;

export default function UsersPage() {
  const router = useRouter();
  const [q, setQ] = useState('');
  const [role, setRole] = useState<Role | 'ALL'>('ALL');
  const [page, setPage] = useState(1);
  const query = useDebounced(q.trim());
  useEffect(() => setPage(1), [query, role]);
  const { data, error, loading, reload } = useLoad(
    () => api.users({ q: query || undefined, role: role === 'ALL' ? undefined : role, page, pageSize: PAGE_SIZE }),
    [query, role, page],
  );
  const stats = useLoad<UserStats | null>(() => api.overview().then((o) => o.users.data), []);
  const pages = data ? Math.max(1, Math.ceil(data.total / PAGE_SIZE)) : 1;
  const s = stats.data;

  return (
    <>
      <PageHead
        title="Customers"
        sub="Everyone registered on the storefront, with their saved addresses and order history."
        actions={
          <Button variant="ghost" icon="refresh" busy={loading && !!data} onClick={() => (reload(), stats.reload())}>
            Refresh
          </Button>
        }
      />
      <div className="grid grid--stats" style={{ marginBottom: 18 }}>
        <StatCard label="Registered" icon="users" loading={stats.loading && !s} value={s?.total ?? '—'} sub="All accounts" />
        <StatCard label="Customers" icon="user" tone="ok" loading={stats.loading && !s} value={s?.customers ?? '—'} sub="Shopper accounts" />
        <StatCard label="New this week" icon="sparkles" tone="accent" loading={stats.loading && !s} value={s?.newLast7Days ?? '—'} sub="Signed up in the last 7 days" />
        <StatCard label="Admins" icon="shield-check" tone="warn" loading={stats.loading && !s} value={s?.admins ?? '—'} sub="Can use this console" />
      </div>
      <section className="card">
        <div className="toolbar">
          <div className="search">
            <Icon name="search" size={16} />
            <input className="input" placeholder="Search name or e-mail" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search customers" />
          </div>
          <div className="seg" role="group" aria-label="Filter by role">
            {(['ALL', 'CUSTOMER', 'ADMIN'] as const).map((r) => (
              <button type="button" key={r} aria-pressed={role === r} onClick={() => setRole(r)}>
                {r === 'ALL' ? 'Everyone' : r === 'ADMIN' ? 'Admins' : 'Customers'}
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
                  <th>Name</th>
                  <th>Phone</th>
                  <th>Addresses</th>
                  <th>Role</th>
                  <th>Joined</th>
                </tr>
              </thead>
              {loading && !data ? (
                <TableSkeleton cols={5} />
              ) : (
                <tbody style={{ opacity: loading ? 0.6 : 1 }}>
                  {data?.items.map((u) => (
                    <tr key={u.id} className="is-link" onClick={() => router.push(`/users/${u.id}`)} data-testid="admin-user-row">
                      <td>
                        <div className="prod-cell">
                          <span className="avatar">{(u.name || u.email)[0]?.toUpperCase()}</span>
                          <div>
                            <div className="cell-main">{u.name}</div>
                            <div className="cell-sub">{u.email}</div>
                          </div>
                        </div>
                      </td>
                      <td>{u.phone ?? '—'}</td>
                      <td className="num">{u.addressCount}</td>
                      <td>{u.role === 'ADMIN' ? <Badge tone="warn">Admin</Badge> : <Badge tone="brand">Customer</Badge>}</td>
                      <td>{dateOnly(u.createdAt)}</td>
                    </tr>
                  ))}
                </tbody>
              )}
            </table>
            {data && data.items.length === 0 && <EmptyState icon="users" title="No one matches">Try another name or e-mail.</EmptyState>}
          </div>
        )}
        {data && data.total > 0 && (
          <div className="pager">
            <span>
              {data.total} account{data.total === 1 ? '' : 's'} · page {page} of {pages}
            </span>
            <div>
              <Button variant="ghost" size="sm" icon="arrow-left" disabled={page <= 1 || loading} onClick={() => setPage((p) => p - 1)}>
                Previous
              </Button>
              <Button variant="ghost" size="sm" disabled={page >= pages || loading} onClick={() => setPage((p) => p + 1)}>
                Next
              </Button>
            </div>
          </div>
        )}
      </section>
    </>
  );
}
