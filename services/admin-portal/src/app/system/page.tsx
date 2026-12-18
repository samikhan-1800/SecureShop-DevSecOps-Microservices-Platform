'use client';

import { useEffect } from 'react';
import { Icon } from '@/components/Icon';
import { useSession } from '@/components/Shell';
import { Alert, Badge, Button, PageHead, Skeleton, useLoad } from '@/components/ui';
import { api } from '@/lib/api';

const ROLE: Record<string, string> = {
  'admin-service': 'Admin API: sign-in, RBAC, audit log, fan-out (admin node)',
  auth: 'Accounts, roles, profiles, address book',
  product: 'Catalogue, stock, discounts, S3 product photos',
  cart: 'Shopping carts (Redis)',
  order: 'Orders, fulfilment state machine, PDF receipts',
  payment: 'Card authorisation (simulated PSP)',
  notification: 'Customer e-mail (SES) + ops alerts (SNS)',
};

export default function SystemPage() {
  const session = useSession();
  const { data, loading, reload } = useLoad(() => api.health(), []);
  useEffect(() => {
    const t = setInterval(reload, 15_000);
    return () => clearInterval(t);
  }, [reload]);
  const entries = Object.entries(data?.services ?? {});
  const down = entries.filter(([, s]) => s.status !== 'up');

  return (
    <>
      <PageHead
        title="System health"
        sub="Live readiness of every microservice, checked from the admin node every 15 seconds."
        actions={
          <Button variant="ghost" icon="refresh" busy={loading && !!data} onClick={reload}>
            Check now
          </Button>
        }
      />
      <div style={{ marginBottom: 16 }}>
        {!data ? (
          <Skeleton h={44} />
        ) : data.status === 'unreachable' ? (
          <Alert tone="bad">The admin API is unreachable.</Alert>
        ) : down.length ? (
          <Alert tone="warn">
            <b>Degraded:</b> {down.map(([n]) => n).join(', ')} not ready. Kubernetes restarts failing pods automatically.
          </Alert>
        ) : (
          <Alert tone="ok">All services are ready.</Alert>
        )}
      </div>
      <section className="card">
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Service</th>
                <th>Responsibility</th>
                <th>Status</th>
                <th className="right">Latency</th>
              </tr>
            </thead>
            <tbody>
              {!data &&
                [0, 1, 2, 3, 4, 5].map((i) => (
                  <tr key={i}>
                    <td colSpan={4}>
                      <Skeleton />
                    </td>
                  </tr>
                ))}
              {entries.map(([name, s]) => (
                <tr key={name}>
                  <td className="cell-main">
                    <span style={{ display: 'inline-flex', gap: 8, alignItems: 'center' }}>
                      <Icon name="server" size={16} /> {name.endsWith('-service') ? name : `${name}-service`}
                    </span>
                  </td>
                  <td>{ROLE[name] ?? ''}</td>
                  <td>
                    <Badge tone={s.status === 'up' ? 'ok' : 'bad'}>{s.status === 'up' ? 'Ready' : 'Down'}</Badge>
                  </td>
                  <td className="right num">{s.latencyMs} ms</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <section className="card" style={{ marginTop: 18 }}>
        <div className="card__head">
          <h2>Where this console runs</h2>
        </div>
        <div className="card__body">
          <dl className="kv">
            <dt>Node</dt>
            <dd>Dedicated EC2 instance secureshop-admin, tainted so only admin workloads schedule on it</dd>
            <dt>Entry point</dt>
            <dd>Its own Elastic IP and its own ingress-nginx controller (class admin-nginx)</dd>
            <dt>Storefront</dt>
            <dd>{session?.storefrontUrl ?? '—'} (separate IP; /api/admin is blocked there)</dd>
            <dt>Build</dt>
            <dd className="mono">{data?.version ?? session?.version ?? '—'}</dd>
          </dl>
        </div>
      </section>
    </>
  );
}
