'use client';

import { useState, type FormEvent } from 'react';
import { Icon } from '@/components/Icon';
import { Alert, Badge, Button, codeOf, EmptyState, ErrorState, PageHead, Skeleton, StatCard, TableSkeleton, useLoad, useToast } from '@/components/ui';
import { api } from '@/lib/api';
import { errorMessage, relativeTime } from '@/lib/format';
import type { DeliveryResult } from '@/lib/types';

const TYPE_LABEL: Record<string, string> = {
  order_confirmation: 'Order confirmation',
  order_status: 'Order status',
  order_placed: 'Order placed',
  welcome: 'Welcome',
  test: 'Test',
};

function Delivery({ r }: { r: DeliveryResult }) {
  const tone = r.status === 'sent' ? 'ok' : r.status === 'failed' ? 'bad' : 'muted';
  return (
    <span title={r.error}>
      <Badge tone={tone}>{r.status === 'sent' ? 'Delivered to SES' : r.status === 'failed' ? 'Failed' : 'Skipped'}</Badge>
    </span>
  );
}

export default function EmailPage() {
  const toast = useToast();
  const status = useLoad(() => api.emailStatus(), []);
  const log = useLoad(() => api.notifications(100), []);
  const [verifyAddr, setVerifyAddr] = useState('');
  const [testAddr, setTestAddr] = useState('');
  const [busy, setBusy] = useState<'verify' | 'test' | null>(null);

  const verify = async (e: FormEvent) => {
    e.preventDefault();
    setBusy('verify');
    try {
      const r = await api.verifyEmail(verifyAddr.trim());
      toast('ok', r.result === 'already_exists' ? `${r.email} is already registered with SES.` : `AWS sent a confirmation link to ${r.email}. Click it, then refresh this page.`);
      setVerifyAddr('');
      status.reload();
    } catch (err) {
      toast('bad', errorMessage(codeOf(err)));
    } finally {
      setBusy(null);
    }
  };

  const test = async (e: FormEvent) => {
    e.preventDefault();
    setBusy('test');
    try {
      await api.testEmail(testAddr.trim());
      toast('ok', `Test e-mail sent to ${testAddr.trim()}.`);
    } catch (err) {
      const code = codeOf(err);
      toast('bad', code === 'http_502' ? 'SES refused the message. See the delivery log for the reason.' : errorMessage(code));
    } finally {
      setBusy(null);
      log.reload();
    }
  };

  const s = status.data;
  const live = s?.provider === 'ses' && !!s.sender;

  return (
    <>
      <PageHead
        title="E-mail & alerts"
        sub="Customer e-mails (order confirmation, every status change, welcome) are sent with Amazon SES. Operations alerts go to SNS."
        actions={
          <Button variant="ghost" icon="refresh" busy={(status.loading && !!s) || (log.loading && !!log.data)} onClick={() => (status.reload(), log.reload())}>
            Refresh
          </Button>
        }
      />
      {status.error && !s ? (
        <div className="card" style={{ marginBottom: 18 }}>
          <ErrorState error={status.error} onRetry={status.reload} title="Could not read the SES account status" />
        </div>
      ) : (
        <>
          <div style={{ marginBottom: 14 }}>
            {!s ? (
              <Skeleton h={44} />
            ) : s.provider === 'disabled' ? (
              <Alert tone="warn">E-mail is disabled for notification-service in this environment (EMAIL_PROVIDER is not &quot;ses&quot;).</Alert>
            ) : !live ? (
              <Alert tone="warn">
                <b>Customers are not receiving e-mail yet:</b> SES has no verified sender. Enter the address mail should come from below, then click the
                confirmation link AWS sends to it.
              </Alert>
            ) : s.sandbox ? (
              <Alert tone="info">
                <b>SES sandbox:</b> mail is sent from {s.sender}, but only to verified recipient addresses. Verify customer addresses below, or request
                production access in the AWS console (SES → Account dashboard) to e-mail every customer.
              </Alert>
            ) : (
              <Alert tone="ok">
                Live: customer e-mail is sent from <b>{s.sender}</b> to any address.
              </Alert>
            )}
          </div>
          <div className="grid grid--stats" style={{ marginBottom: 18 }}>
            <StatCard label="Provider" icon="cloud" loading={!s} value={s?.provider === 'ses' ? 'Amazon SES' : 'Disabled'} sub={s?.opsChannel === 'sns' ? 'Ops alerts: Amazon SNS' : 'Ops alerts: log only'} />
            <StatCard label="Sender" icon="mail" tone="accent" loading={!s} value={<span style={{ fontSize: 16, wordBreak: 'break-all' }}>{s?.sender ?? 'Not verified'}</span>} />
            <StatCard label="Account mode" icon="shield" tone="warn" loading={!s} value={s?.sandbox === null ? '—' : s?.sandbox ? 'Sandbox' : 'Production'} sub={s?.sendingEnabled === false ? 'Sending paused' : 'Sending enabled'} />
            <StatCard
              label="Sent (24 h)"
              icon="activity"
              tone="ok"
              loading={!s}
              value={s?.quota ? s.quota.sentLast24Hours : '—'}
              sub={s?.quota ? `Quota ${s.quota.max24Hour} / day` : ''}
            />
          </div>
        </>
      )}

      <div className="grid grid--halves" style={{ marginBottom: 18 }}>
        <section className="card">
          <div className="card__head">
            <div>
              <h2>Verify an address</h2>
              <p>Sender identity, or a recipient while in the sandbox</p>
            </div>
          </div>
          <form className="card__body stack" style={{ gap: 12 }} onSubmit={verify}>
            <div className="field">
              <label htmlFor="verify">E-mail address</label>
              <input id="verify" className="input" type="email" required value={verifyAddr} onChange={(e) => setVerifyAddr(e.target.value)} placeholder="orders@yourdomain.com" />
            </div>
            <div>
              <Button type="submit" icon="check" busy={busy === 'verify'} disabled={!verifyAddr.includes('@')}>
                Send verification link
              </Button>
            </div>
            {s && s.identities.length > 0 && (
              <div className="list" style={{ border: '1px solid var(--line)', borderRadius: 'var(--r-sm)' }}>
                {s.identities.map((i) => (
                  <div className="list__row" key={i.identity} style={{ padding: '9px 12px' }}>
                    <div className="list__grow">
                      <b>{i.identity}</b>
                      <span>{i.type === 'EMAIL_ADDRESS' ? 'E-mail address' : 'Domain'}</span>
                    </div>
                    <Badge tone={i.verified ? 'ok' : 'warn'}>{i.verified ? 'Verified' : 'Pending'}</Badge>
                  </div>
                ))}
              </div>
            )}
          </form>
        </section>
        <section className="card">
          <div className="card__head">
            <div>
              <h2>Send a test e-mail</h2>
              <p>Checks the whole path: notification-service → SES → inbox</p>
            </div>
          </div>
          <form className="card__body stack" style={{ gap: 12 }} onSubmit={test}>
            <div className="field">
              <label htmlFor="test">Recipient</label>
              <input id="test" className="input" type="email" required value={testAddr} onChange={(e) => setTestAddr(e.target.value)} placeholder="you@example.com" />
            </div>
            <div>
              <Button type="submit" variant="accent" icon="mail" busy={busy === 'test'} disabled={!testAddr.includes('@') || !live}>
                Send test
              </Button>
            </div>
            {!live && s && <p className="field__hint">Available once a sender address is verified.</p>}
          </form>
        </section>
      </div>

      <section className="card">
        <div className="card__head">
          <div>
            <h2>Delivery log</h2>
            <p>
              {log.data
                ? `${log.data.summary.emailed} delivered · ${log.data.summary.failed} failed · ${log.data.summary.skipped} skipped (latest ${log.data.summary.total})`
                : 'Most recent notifications'}
            </p>
          </div>
        </div>
        {log.error && !log.data ? (
          <ErrorState error={log.error} onRetry={log.reload} />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>When</th>
                  <th>Type</th>
                  <th>Recipient</th>
                  <th>Subject</th>
                  <th>E-mail</th>
                  <th>SNS</th>
                </tr>
              </thead>
              {!log.data ? (
                <TableSkeleton cols={6} rows={5} />
              ) : (
                <tbody>
                  {log.data.items.map((n) => (
                    <tr key={n.id}>
                      <td style={{ whiteSpace: 'nowrap' }}>{relativeTime(n.sentAt)}</td>
                      <td>{TYPE_LABEL[n.type] ?? n.type}</td>
                      <td>{n.recipient ?? '—'}</td>
                      <td className="cell-main">{n.subject}</td>
                      <td>
                        <Delivery r={n.email} />
                        {n.email.error && <div className="cell-sub">{n.email.error}</div>}
                      </td>
                      <td>
                        <Delivery r={n.sns} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              )}
            </table>
            {log.data && log.data.items.length === 0 && (
              <EmptyState icon="mail" title="Nothing sent yet">
                Notifications appear here when customers sign up, order, or when you change an order&apos;s status.
              </EmptyState>
            )}
          </div>
        )}
      </section>
      <p className="muted" style={{ fontSize: 12.5, marginTop: 12 }}>
        <Icon name="lock" size={12} style={{ display: 'inline', verticalAlign: '-1px' }} /> The cluster nodes call SES with their IAM instance role (least privilege:
        send + read account status). No SMTP passwords exist anywhere.
      </p>
    </>
  );
}
