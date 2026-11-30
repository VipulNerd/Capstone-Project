import { useState } from 'react';
import { changePassword, logoutOtherDevices } from '../api/userService';
import {
  disconnectCalendar,
  getConnectUrl,
  listConnections,
  listProviders,
  PROVIDER_LABELS,
} from '../api/calendarService';
import useApi from '../hooks/useApi';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { Button, ConfirmDialog, ErrorMessage, Input, Spinner } from '../components/common';
import { hasErrors, validateNewPassword } from '../utils/validators';
import { formatDateTime } from '../utils/formatDate';

export default function SettingsPage() {
  const { user, updateUser } = useAuth();
  const toast = useToast();
  const { data, loading, error, refetch } = useApi(async () => {
    const [providers, connections] = await Promise.all([listProviders(), listConnections()]);
    return { providers, connections };
  }, []);
  const connections = data?.connections;
  // Google always listed (it's the recommended calendar); Outlook only when the server has it set up.
  const shownProviders = (data?.providers || []).filter(
    (p) => p.configured || p.provider === 'google' || connections?.some((c) => c.provider === p.provider),
  );
  const [confirm, setConfirm] = useState(null); // 'logoutOthers' | { disconnect: provider }
  const [busy, setBusy] = useState(false);

  const [pw, setPw] = useState({ current: '', password: '', confirm: '' });
  const [pwErrors, setPwErrors] = useState({});
  const [pwBusy, setPwBusy] = useState(false);
  const hasPassword = user?.hasPassword !== false;

  const savePassword = async (e) => {
    e.preventDefault();
    const errs = validateNewPassword(pw.password, pw.confirm);
    if (hasPassword && !pw.current) errs.current = 'Enter your current password';
    setPwErrors(errs);
    if (hasErrors(errs)) return;
    setPwBusy(true);
    try {
      updateUser(await changePassword(pw.current, pw.password));
      setPw({ current: '', password: '', confirm: '' });
      toast.success(hasPassword ? 'Password changed. Other browsers were signed out.' : 'Password set.');
    } catch (err) {
      if (err.status === 400) setPwErrors({ current: err.message });
      else toast.error(err.message);
    } finally {
      setPwBusy(false);
    }
  };
  const setPwField = (e) => setPw({ ...pw, [e.target.name]: e.target.value });

  const logoutOthers = async () => {
    setBusy(true);
    try {
      toast.success(await logoutOtherDevices());
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
      setConfirm(null);
    }
  };

  const connect = async (provider) => {
    try {
      window.open(await getConnectUrl(provider), '_blank', 'noopener');
    } catch (err) {
      toast.error(err.message);
    }
  };

  const disconnect = async () => {
    const provider = confirm?.disconnect;
    setBusy(true);
    try {
      await disconnectCalendar(provider);
      toast.success(`${PROVIDER_LABELS[provider]} disconnected and its access tokens deleted`);
      refetch();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
      setConfirm(null);
    }
  };

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1>Settings</h1>
          <p>Your account, password and calendar connection.</p>
        </div>
      </div>

      <div className="card">
        <div className="card-title">
          <h2>Account</h2>
        </div>
        <p style={{ margin: 0 }}>
          <strong>{user?.name}</strong> · {user?.email}
        </p>
        <p className="muted small">Meetings you record are visible only to this account.</p>
      </div>

      <form className="card" onSubmit={savePassword} noValidate>
        <div className="card-title">
          <div>
            <h2>{hasPassword ? 'Change password' : 'Set a password'}</h2>
            <p className="muted small">
              {hasPassword
                ? 'Other browsers where you are signed in will be signed out. This one stays signed in.'
                : 'Your account was created before passwords existed. Set one to sign in on other browsers.'}
            </p>
          </div>
        </div>
        <div style={{ display: 'grid', gap: 12, maxWidth: 360 }}>
          {hasPassword && (
            <Input
              label="Current password"
              name="current"
              type="password"
              autoComplete="current-password"
              value={pw.current}
              onChange={setPwField}
              error={pwErrors.current}
            />
          )}
          <Input
            label="New password"
            name="password"
            type="password"
            autoComplete="new-password"
            value={pw.password}
            onChange={setPwField}
            error={pwErrors.password}
            hint="At least 8 characters."
          />
          <Input
            label="Confirm new password"
            name="confirm"
            type="password"
            autoComplete="new-password"
            value={pw.confirm}
            onChange={setPwField}
            error={pwErrors.confirm}
          />
          <div>
            <Button type="submit" loading={pwBusy}>
              {hasPassword ? 'Change password' : 'Set password'}
            </Button>
          </div>
        </div>
      </form>

      <div className="card">
        <div className="card-title">
          <div>
            <h2>Sessions</h2>
            <p className="muted small">
              Signed in on a shared or lost device? Sign out everywhere except this browser.
            </p>
          </div>
          <Button variant="secondary" onClick={() => setConfirm('logoutOthers')}>
            Sign out of other devices
          </Button>
        </div>
      </div>

      <div className="card">
        <div className="card-title">
          <div>
            <h2>Calendars</h2>
            <p className="muted small">
              Connect a calendar to pick a meeting on New meeting: its title, time and attendees fill in automatically.
              Access is read-only.
            </p>
          </div>
        </div>
        {loading && !connections ? (
          <Spinner size="sm" />
        ) : error ? (
          <ErrorMessage error={error} onRetry={refetch} />
        ) : !shownProviders.length ? (
          <p className="muted small">
            No calendar is set up on this server yet. The admin adds Google Calendar with <code>GOOGLE_CLIENT_ID</code>{' '}
            (see deploy/vm/README.md). Until then, use .ics invites or enter participants manually.
          </p>
        ) : (
          <div style={{ display: 'grid', gap: 12 }}>
            {shownProviders.map(({ provider, configured }) => {
              const conn = connections.find((c) => c.provider === provider);
              return (
                <div key={provider} className="row" style={{ justifyContent: 'space-between' }}>
                  <span>
                    <strong>{PROVIDER_LABELS[provider]}</strong>
                    {' · '}
                    {!configured ? (
                      <span className="muted">not set up on this server</span>
                    ) : conn ? (
                      <>
                        ✅ Connected as <strong>{conn.accountEmail || 'your account'}</strong> since{' '}
                        {formatDateTime(conn.connectedAt)}
                      </>
                    ) : (
                      <span className="muted">not connected</span>
                    )}
                  </span>
                  {configured &&
                    (conn ? (
                      <Button variant="secondary" onClick={() => setConfirm({ disconnect: provider })}>
                        Disconnect
                      </Button>
                    ) : (
                      <span className="row">
                        <Button onClick={() => connect(provider)}>Connect {PROVIDER_LABELS[provider]}</Button>
                        <Button variant="secondary" onClick={refetch}>
                          Refresh
                        </Button>
                      </span>
                    ))}
                </div>
              );
            })}
          </div>
        )}
      </div>

      <ConfirmDialog
        open={confirm === 'logoutOthers'}
        title="Sign out of other devices?"
        message="Every other browser and device signed in to your account is signed out immediately. You stay signed in here."
        confirmLabel="Sign out others"
        loading={busy}
        onConfirm={logoutOthers}
        onCancel={() => setConfirm(null)}
      />
      <ConfirmDialog
        open={!!confirm?.disconnect}
        title={`Disconnect ${PROVIDER_LABELS[confirm?.disconnect] || 'calendar'}?`}
        message="The stored access tokens are deleted. You can reconnect at any time."
        confirmLabel="Disconnect"
        variant="danger"
        loading={busy}
        onConfirm={disconnect}
        onCancel={() => setConfirm(null)}
      />
    </div>
  );
}
