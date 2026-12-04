import { useState, type FormEvent } from 'react';
import { Eye, EyeOff, Lock, Loader2, AlertCircle } from 'lucide-react';
import { api } from '../lib/api.ts';

interface LoginViewProps {
  appName: string;
  onSuccess: () => void;
}

export function LoginView({ appName, onSuccess }: LoginViewProps) {
  const [username, setUsername] = useState('owner');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!password) return;
    setBusy(true);
    setError(null);
    try {
      await api.login(password);
      // Hint Chromium Password Manager to offer saving if Credential Management API is available
      try {
        const w = window as unknown as {
          PasswordCredential?: new (data: { id: string; password: string; name?: string }) => Credential;
        };
        if (w.PasswordCredential && navigator.credentials?.store) {
          const cred = new w.PasswordCredential({
            id: username.trim() || 'owner',
            password,
            name: appName,
          });
          await navigator.credentials.store(cred).catch(() => {});
        }
      } catch {
        // Progressive enhancement only
      }
      onSuccess();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="login-shell">
      <div className="login-card">
        <div className="row" style={{ gap: 11 }}>
          <div className="brand-mark" style={{ width: 32, height: 32 }}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="square">
              <path d="M3 7h18M7 12h10M10 17h4" />
            </svg>
          </div>
          <div>
            <h1 style={{ margin: 0, fontSize: 17, fontWeight: 700, letterSpacing: '-0.02em' }}>{appName}</h1>
            <div style={{ fontSize: 12, color: 'var(--text-3)' }}>Cloud Video Compressor · Private Vault</div>
          </div>
        </div>

        <form method="post" action="/api/auth/login" onSubmit={handleSubmit} className="stack-md">
          <div className="field">
            <label htmlFor="login-username" className="field-label">
              Account
              <span className="field-hint">For password manager</span>
            </label>
            <input
              id="login-username"
              name="username"
              type="text"
              className="input mono"
              autoComplete="username"
              spellCheck={false}
              autoCapitalize="none"
              autoCorrect="off"
              enterKeyHint="next"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              required
            />
          </div>

          <div className="field">
            <label htmlFor="current-password" className="field-label">
              Password
            </label>
            <div className="pw-wrap">
              <input
                id="current-password"
                name="password"
                type={showPw ? 'text' : 'password'}
                className="input"
                autoComplete="current-password"
                enterKeyHint="done"
                placeholder="Enter workspace password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                autoFocus
              />
              <button
                type="button"
                className="pw-toggle"
                onClick={() => setShowPw((v) => !v)}
                aria-label={showPw ? 'Hide password' : 'Show password'}
                aria-pressed={showPw}
              >
                {showPw ? <EyeOff size={15} /> : <Eye size={15} />}
              </button>
            </div>
          </div>

          {error ? (
            <div className="alert err" role="alert">
              <AlertCircle size={15} style={{ flexShrink: 0, marginTop: 1 }} />
              <span>{error}</span>
            </div>
          ) : null}

          <button type="submit" className="btn btn-primary btn-lg" disabled={busy} style={{ width: '100%' }}>
            {busy ? <Loader2 size={15} className="spin" /> : <Lock size={15} />}
            {busy ? 'Signing In…' : 'Sign In'}
          </button>
        </form>

        <div style={{ fontSize: 11, color: 'var(--text-3)', borderTop: '1px solid var(--border)', paddingTop: 12 }}>
          Session persists via auto-renewing 400-day encrypted cookie. Settings, presets &amp; job history sync automatically from Cloudflare.
        </div>
      </div>
    </main>
  );
}
