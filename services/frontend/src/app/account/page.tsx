'use client';

import Link from 'next/link';
import { useEffect, useState, type FormEvent } from 'react';
import { AddressBlock, AddressFields } from '@/components/AddressForm';
import { EmptyState } from '@/components/EmptyState';
import { Bone, ErrorCard } from '@/components/Feedback';
import { Icon } from '@/components/Icon';
import { useShop } from '@/components/Providers';
import { api, ApiError } from '@/lib/api';
import { emptyAddress, errorMessage, formatDate, initials, validateAddress } from '@/lib/format';
import type { Address, AddressInput } from '@/lib/types';

type Tab = 'profile' | 'addresses' | 'security';

const codeOf = (err: unknown) => (err instanceof ApiError ? err.code : 'request_failed');

function Notice({ tone, text }: { tone: 'ok' | 'bad'; text: string }) {
  return (
    <div className={`ss-alert${tone === 'ok' ? ' ss-alert--ok' : ''}`} role={tone === 'bad' ? 'alert' : 'status'}>
      <Icon name={tone === 'ok' ? 'check' : 'alert'} size={18} /> {text}
    </div>
  );
}

function ProfileTab() {
  const { user, setUser } = useShop();
  const [name, setName] = useState(user?.name ?? '');
  const [phone, setPhone] = useState(user?.phone ?? '');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'bad'; text: string } | null>(null);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setMsg({ tone: 'bad', text: 'Please enter your name.' });
      return;
    }
    if (phone.trim() && !/^[+()\d\s-]{6,32}$/.test(phone.trim())) {
      setMsg({ tone: 'bad', text: 'Enter a valid phone number, or leave it empty.' });
      return;
    }
    setBusy(true);
    setMsg(null);
    try {
      setUser(await api.updateProfile({ name: name.trim(), phone: phone.trim() || null }));
      setMsg({ tone: 'ok', text: 'Profile saved.' });
    } catch (err) {
      setMsg({ tone: 'bad', text: errorMessage(codeOf(err)) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="ss-card ss-card--pad ss-stack" onSubmit={save} noValidate>
      <h2 className="ss-h3">Personal details</h2>
      {msg && <Notice {...msg} />}
      <div className="ss-form-grid">
        <label className="ss-field">
          <span className="ss-label">Full name</span>
          <input className="ss-input" value={name} maxLength={80} autoComplete="name" onChange={(e) => setName(e.target.value)} data-testid="profile-name" />
        </label>
        <label className="ss-field">
          <span className="ss-label">Phone</span>
          <input className="ss-input" value={phone} maxLength={32} inputMode="tel" autoComplete="tel" placeholder="+1 555 0100" onChange={(e) => setPhone(e.target.value)} />
        </label>
        <label className="ss-field ss-span-2">
          <span className="ss-label">E-mail</span>
          <input className="ss-input" value={user?.email ?? ''} disabled />
          <span className="ss-field__hint">Your e-mail is your sign-in and where we send order updates.</span>
        </label>
      </div>
      <div>
        <button type="submit" className="ss-btn ss-btn--primary" disabled={busy} data-testid="profile-save">
          {busy ? <Icon name="loader" size={16} className="ss-spin" /> : <Icon name="check" size={16} />} Save changes
        </button>
      </div>
    </form>
  );
}

function SecurityTab() {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'bad'; text: string } | null>(null);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (next.length < 8) return setMsg({ tone: 'bad', text: 'The new password needs at least 8 characters.' });
    if (next !== confirm) return setMsg({ tone: 'bad', text: 'The new passwords do not match.' });
    setBusy(true);
    setMsg(null);
    try {
      await api.changePassword(current, next);
      setCurrent('');
      setNext('');
      setConfirm('');
      setMsg({ tone: 'ok', text: 'Password updated. Use it the next time you sign in.' });
    } catch (err) {
      setMsg({ tone: 'bad', text: errorMessage(codeOf(err)) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="ss-card ss-card--pad ss-stack" onSubmit={save} noValidate>
      <h2 className="ss-h3">Change password</h2>
      {msg && <Notice {...msg} />}
      <div className="ss-form-grid">
        <label className="ss-field ss-span-2">
          <span className="ss-label">Current password</span>
          <input className="ss-input" type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} />
        </label>
        <label className="ss-field">
          <span className="ss-label">New password</span>
          <input className="ss-input" type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} />
          <span className="ss-field__hint">At least 8 characters.</span>
        </label>
        <label className="ss-field">
          <span className="ss-label">Confirm new password</span>
          <input className="ss-input" type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
        </label>
      </div>
      <div>
        <button type="submit" className="ss-btn ss-btn--primary" disabled={busy || !current || !next}>
          {busy ? <Icon name="loader" size={16} className="ss-spin" /> : <Icon name="lock" size={16} />} Update password
        </button>
      </div>
    </form>
  );
}

function AddressesTab() {
  const { user, toast } = useShop();
  const [list, setList] = useState<Address[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);
  const [editing, setEditing] = useState<Address | 'new' | null>(null);
  const [draft, setDraft] = useState<AddressInput>(emptyAddress());
  const [errors, setErrors] = useState<Partial<Record<keyof AddressInput, string>>>({});
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    setError(null);
    api.addresses().then(setList).catch(setError);
  }, [attempt]);

  const open = (a: Address | 'new') => {
    setEditing(a);
    setErrors({});
    setDraft(a === 'new' ? { ...emptyAddress(user?.name), phone: user?.phone ?? '', isDefault: (list?.length ?? 0) === 0 } : { ...a, line2: a.line2 ?? '' });
  };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    const found = validateAddress(draft);
    setErrors(found);
    if (Object.keys(found).length) return;
    setBusy('form');
    try {
      if (editing === 'new') await api.addAddress(draft);
      else if (editing) await api.updateAddress(editing.id, draft);
      setList(await api.addresses());
      toast(editing === 'new' ? 'Address saved' : 'Address updated');
      setEditing(null);
    } catch (err) {
      toast(errorMessage(codeOf(err)));
    } finally {
      setBusy(null);
    }
  };

  const remove = async (a: Address) => {
    setBusy(a.id);
    try {
      await api.removeAddress(a.id);
      setList(await api.addresses());
      toast('Address removed');
    } catch (err) {
      toast(errorMessage(codeOf(err)));
    } finally {
      setBusy(null);
    }
  };

  const makeDefault = async (a: Address) => {
    setBusy(a.id);
    try {
      await api.updateAddress(a.id, { ...a, line2: a.line2 ?? '', isDefault: true });
      setList(await api.addresses());
    } catch (err) {
      toast(errorMessage(codeOf(err)));
    } finally {
      setBusy(null);
    }
  };

  if (error) return <ErrorCard error={error} title="Your address book is temporarily unavailable" onRetry={() => setAttempt((x) => x + 1)} />;

  if (editing) {
    return (
      <form className="ss-card ss-card--pad ss-stack" onSubmit={save} noValidate>
        <div className="ss-row" style={{ justifyContent: 'space-between' }}>
          <h2 className="ss-h3">{editing === 'new' ? 'New address' : `Edit ${editing.label}`}</h2>
          <button type="button" className="ss-btn ss-btn--ghost ss-btn--sm" onClick={() => setEditing(null)}>
            Cancel
          </button>
        </div>
        <AddressFields value={draft} errors={errors} onChange={setDraft} />
        <div>
          <button type="submit" className="ss-btn ss-btn--primary" disabled={busy === 'form'} data-testid="address-save">
            {busy === 'form' ? <Icon name="loader" size={16} className="ss-spin" /> : <Icon name="check" size={16} />} Save address
          </button>
        </div>
      </form>
    );
  }

  return (
    <div className="ss-stack">
      <div className="ss-row" style={{ justifyContent: 'space-between' }}>
        <h2 className="ss-h3">Address book</h2>
        <button type="button" className="ss-btn ss-btn--primary ss-btn--sm" onClick={() => open('new')} disabled={!list || list.length >= 10} data-testid="address-add">
          <Icon name="plus" size={15} /> Add address
        </button>
      </div>
      {!list ? (
        <div className="ss-address-grid">
          {[0, 1].map((i) => (
            <div className="ss-card ss-card--pad ss-stack" key={i} style={{ gap: 8 }}>
              <Bone w="40%" />
              <Bone w="70%" />
              <Bone w="60%" />
              <Bone w="50%" />
            </div>
          ))}
        </div>
      ) : list.length === 0 ? (
        <EmptyState title="No saved addresses">
          <p className="ss-muted" style={{ margin: 0 }}>
            Save an address to check out faster. You can also add one during checkout.
          </p>
        </EmptyState>
      ) : (
        <div className="ss-address-grid">
          {list.map((a) => (
            <article className={`ss-card ss-card--pad ss-address-card${a.isDefault ? ' is-default' : ''}`} key={a.id} aria-busy={busy === a.id}>
              <div className="ss-address-pick__head">
                <Icon name="pin" size={15} /> {a.label}
                {a.isDefault && <span className="ss-badge ss-badge--primary">Default</span>}
              </div>
              <AddressBlock a={a} />
              <div className="ss-row" style={{ gap: 6, marginTop: 'auto' }}>
                <button type="button" className="ss-btn ss-btn--ghost ss-btn--sm" onClick={() => open(a)} disabled={!!busy}>
                  <Icon name="edit" size={14} /> Edit
                </button>
                {!a.isDefault && (
                  <button type="button" className="ss-btn ss-btn--ghost ss-btn--sm" onClick={() => makeDefault(a)} disabled={!!busy}>
                    Make default
                  </button>
                )}
                <span className="ss-spacer" />
                <button type="button" className="ss-icon-btn" aria-label={`Remove ${a.label}`} onClick={() => remove(a)} disabled={!!busy}>
                  {busy === a.id ? <Icon name="loader" size={15} className="ss-spin" /> : <Icon name="trash" size={15} />}
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}

export default function AccountPage() {
  const { user, sessionLoaded, logout } = useShop();
  const [tab, setTab] = useState<Tab>('profile');

  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get('tab');
    if (t === 'addresses' || t === 'security') setTab(t);
  }, []);

  if (!sessionLoaded) {
    return (
      <div className="ss-account" aria-busy="true">
        <div className="ss-card ss-card--pad ss-stack">
          <Bone w={64} h={64} r={32} />
          <Bone w="60%" />
          <Bone w="80%" />
        </div>
        <div className="ss-card ss-card--pad ss-stack">
          <Bone h={20} w="30%" />
          <Bone h={44} />
          <Bone h={44} />
        </div>
      </div>
    );
  }
  if (!user) {
    return (
      <EmptyState title="Sign in to manage your account" animation="shield">
        <Link href="/login?next=/account" className="ss-btn ss-btn--primary">
          Sign in <Icon name="arrow-right" size={16} />
        </Link>
      </EmptyState>
    );
  }

  const tabs: { id: Tab; label: string; icon: 'user' | 'pin' | 'lock' }[] = [
    { id: 'profile', label: 'Profile', icon: 'user' },
    { id: 'addresses', label: 'Addresses', icon: 'pin' },
    { id: 'security', label: 'Password', icon: 'lock' },
  ];

  return (
    <div className="ss-account">
      <aside className="ss-card ss-card--pad ss-account__side">
        <span className="ss-avatar ss-avatar--lg">{initials(user.name)}</span>
        <div>
          <strong className="ss-account__name" data-testid="account-name">
            {user.name}
          </strong>
          <span className="ss-subtle" style={{ display: 'block', fontSize: 13.5 }}>
            {user.email}
          </span>
          {user.createdAt && (
            <span className="ss-subtle" style={{ display: 'block', fontSize: 12.5 }}>
              Member since {formatDate(user.createdAt)}
            </span>
          )}
        </div>
        <nav className="ss-account__nav" aria-label="Account">
          {tabs.map((t) => (
            <button key={t.id} type="button" aria-current={tab === t.id ? 'page' : undefined} onClick={() => setTab(t.id)}>
              <Icon name={t.icon} size={16} /> {t.label}
            </button>
          ))}
          <Link href="/orders">
            <Icon name="package" size={16} /> Orders & receipts
          </Link>
          <button type="button" onClick={() => void logout()}>
            <Icon name="logout" size={16} /> Sign out
          </button>
        </nav>
      </aside>
      <div>
        {tab === 'profile' && <ProfileTab />}
        {tab === 'addresses' && <AddressesTab />}
        {tab === 'security' && <SecurityTab />}
      </div>
    </div>
  );
}
