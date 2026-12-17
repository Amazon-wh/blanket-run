import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ROLE_HOME_PATH,
  ROLE_LABELS,
  useAuth,
} from '../../context/AuthContext';
import { ApiClientError, getApiBaseUrl } from '../../services/apiClient';
import { signInWithCognito } from '../../services/cognitoAuth';
import type { Role } from '../../types/domain';

const ROLES: Array<{ role: Role; summary: string }> = [
  {
    role: 'DONOR',
    summary: 'Submit blankets & jackets, upload photos, track verification.',
  },
  {
    role: 'CENTRE_OPERATOR',
    summary: 'Verify incoming donations, manage stock counts, issue QR bundles.',
  },
  {
    role: 'SHELTER_OPERATOR',
    summary: 'Create/update supply requests and confirm delivered quantities.',
  },
  {
    role: 'VOLUNTEER',
    summary: 'Claim eligible tasks, scan pickup QR codes, complete deliveries.',
  },
  {
    role: 'ADMIN',
    summary: 'Command map, matching approvals, overrides, and analytics.',
  },
];

export function LoginPage() {
  const { loginDemoRole, loginWithToken } = useAuth();
  const navigate = useNavigate();
  const [bearerToken, setBearerToken] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleDemoEnter = (role: Role) => {
    loginDemoRole(role);
    navigate(ROLE_HOME_PATH[role]);
  };

  const handleTokenSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!bearerToken.trim()) {
      setError('Paste a valid JWT / Cognito token first.');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const profile = await loginWithToken(bearerToken.trim());
      navigate(ROLE_HOME_PATH[profile.role]);
    } catch (err) {
      if (err instanceof ApiClientError) {
        setError(`[${err.code}] ${err.message}`);
      } else {
        setError('Unable to verify token against /auth/me.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleCognitoSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const token = await signInWithCognito(email.trim(), password);
      const profile = await loginWithToken(token);
      navigate(ROLE_HOME_PATH[profile.role]);
    } catch (err) {
      if (err instanceof ApiClientError) {
        setError(`[${err.code}] ${err.message}`);
      } else {
        setError(err instanceof Error ? err.message : 'Cognito sign-in failed.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-4 sm:p-8">
      <div className="max-w-4xl w-full grid gap-6 md:grid-cols-5">
        <div className="md:col-span-3 rounded-2xl bg-slate-900 border border-slate-800 p-6 sm:p-8">
          <div className="flex items-center gap-3">
            <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-amber-500 text-slate-950 font-bold">
              BR
            </span>
            <div>
              <h1 className="text-xl font-semibold text-white">Blanket Run</h1>
              <p className="text-xs text-slate-400">
                Winter-Relief Logistics &amp; Resource Orchestration
              </p>
            </div>
          </div>

          <h2 className="mt-6 text-sm font-semibold uppercase tracking-wider text-slate-400">
            Phase 0 Role Workspace Preview
          </h2>
          <p className="mt-1 text-xs text-slate-400">
            Sign in with Cognito, verify an existing ID token, or use a demo role
            for UI-only navigation.
          </p>

          <div className="mt-4 space-y-2.5">
            {ROLES.map(({ role, summary }) => (
              <button
                key={role}
                type="button"
                onClick={() => handleDemoEnter(role)}
                className="w-full text-left rounded-xl border border-slate-800 bg-slate-950/60 p-3.5 hover:border-amber-500/60 hover:bg-slate-800/70 transition-colors"
              >
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-white">
                    {ROLE_LABELS[role]}
                  </span>
                  <span className="text-xs font-mono text-amber-400">
                    {ROLE_HOME_PATH[role]} →
                  </span>
                </div>
                <p className="mt-1 text-xs text-slate-400">{summary}</p>
              </button>
            ))}
          </div>
        </div>

        <div className="md:col-span-2 rounded-2xl bg-slate-900 border border-slate-800 p-6 flex flex-col justify-between">
          <div>
            <h2 className="text-base font-semibold text-white">Sign in with Cognito</h2>
            <form onSubmit={handleCognitoSubmit} className="mt-3 space-y-3">
              <label className="block text-xs font-medium text-slate-300">
                Email
                <input
                  type="email"
                  autoComplete="username"
                  required
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
                />
              </label>
              <label className="block text-xs font-medium text-slate-300">
                Password
                <input
                  type="password"
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
                />
              </label>
              <button
                type="submit"
                disabled={submitting}
                className="w-full rounded-lg bg-amber-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-60"
              >
                {submitting ? 'Signing in...' : 'Sign in'}
              </button>
            </form>

            <div className="my-5 border-t border-slate-800" />
            <h2 className="text-base font-semibold text-white">
              Verify Backend Token
            </h2>
            <p className="mt-1 text-xs text-slate-400">
              Test live authentication against{' '}
              <code className="text-amber-300">{getApiBaseUrl()}/auth/me</code>.
            </p>

            <form onSubmit={handleTokenSubmit} className="mt-3 space-y-3">
              <div>
                <label
                  htmlFor="bearer-token"
                  className="block text-xs font-medium text-slate-300"
                >
                  Bearer JWT / Cognito ID Token
                </label>
                <textarea
                  id="bearer-token"
                  rows={4}
                  value={bearerToken}
                  onChange={(e) => setBearerToken(e.target.value)}
                  placeholder="eyJhbGciOi..."
                  className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-mono text-slate-100 placeholder:text-slate-600 focus:border-amber-500 focus:outline-none"
                />
              </div>

              {error && (
                <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-2.5 text-xs text-rose-300">
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full rounded-lg bg-amber-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-60"
              >
                {submitting ? 'Verifying...' : 'Sign in with Token'}
              </button>
            </form>
          </div>

          <p className="mt-6 text-[11px] text-slate-500">
            Authorization is always enforced on the backend. Role switching in
            demo mode is only for Phase 0 UI navigation.
          </p>
        </div>
      </div>
    </div>
  );
}
