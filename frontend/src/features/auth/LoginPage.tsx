import { Localized, LanguageSelector } from '../../locales/i18n';
import { ArrowRight, Boxes, ClipboardList, Gift, House, Truck } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Brand } from '../../components/Brand';
import { Button } from '../../components/ui/button';
import { Alert, Card, Input } from '../../components/ui/surfaces';
import { ROLE_HOME_PATH, ROLE_LABELS, useAuth } from '../../context/AuthContext';
import { signInWithCognito } from '../../services/cognitoAuth';
import type { Role } from '../../types/domain';

const ROLES = [
  { role: 'DONOR', summary: 'Give blankets or jackets and see what happens next.', icon: Gift, color: 'bg-accent' },
  { role: 'CENTRE_OPERATOR', summary: 'Check donations, count supplies and pack bundles.', icon: Boxes, color: 'bg-mint' },
  { role: 'SHELTER_OPERATOR', summary: 'Ask for supplies and confirm what arrives.', icon: House, color: 'bg-muted' },
  { role: 'VOLUNTEER', summary: 'Pick up supplies and deliver them to a shelter.', icon: Truck, color: 'bg-accent' },
  { role: 'ADMIN', summary: 'See who needs supplies and organise deliveries.', icon: ClipboardList, color: 'bg-mint' },
] as const;

export function LoginPage() {
  const { loginDemoRole, loginWithToken } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [bearerToken, setBearerToken] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<{ form: 'account' | 'token'; message: string }>();
  const [submitting, setSubmitting] = useState<'account' | 'token'>();

  useEffect(() => {
    if (location.hash === '#demo') {
      const demo = document.getElementById('demo');
      demo?.focus({ preventScroll: true });
      demo?.scrollIntoView();
    }
  }, [location.hash]);

  function enterWorkspace(role: Role) {
    const home = ROLE_HOME_PATH[role];
    const requested: unknown = location.state?.returnTo;
    const prefix = '/' + home.split('/')[1];
    const requestedPath = typeof requested === 'string' ? requested.split(/[?#]/, 1)[0] : '';
    const validReturn = typeof requested === 'string' && (requestedPath === prefix || requestedPath.startsWith(prefix + '/'));
    navigate(validReturn ? requested : home, { replace: true });
  }

  async function submit(event: FormEvent, form: 'account' | 'token') {
    event.preventDefault();
    setError(undefined);
    setSubmitting(form);
    try {
      const token = form === 'token' ? bearerToken.trim() : await signInWithCognito(email.trim(), password);
      if (!token) throw new Error('Paste your ID token and try again.');
      const profile = await loginWithToken(token);
      enterWorkspace(profile.role);
    } catch (err) {
      setError({ form, message: form === 'account'
        ? 'Sign-in failed. Check your email and password and try again.'
        : err instanceof Error ? err.message : 'Could not verify your ID token. Try a new token.' });
    } finally {
      setSubmitting(undefined);
    }
  }

  return (
    <>
      <header className="border-b border-border bg-card">
        <div className="mx-auto max-w-6xl px-4 py-3 sm:px-8"><Brand /></div>
      </header>
      <div className="mx-auto max-w-6xl px-4 pt-4 sm:px-8"><LanguageSelector /></div>
      <main className="mx-auto grid max-w-6xl items-start gap-6 px-4 py-8 sm:px-8 sm:py-12 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)]">
        <Card className="p-5 sm:p-7">
          <h1 className="text-3xl font-extrabold tracking-tight"><Localized text="Sign in" /></h1>
          <form onSubmit={(event) => void submit(event, 'account')} className="mt-5 grid gap-4">
            <label className="grid gap-1.5 text-sm font-bold"><Localized text="Email" />
              <Input type="email" autoComplete="username" required value={email} onChange={(event) => setEmail(event.target.value)} />
            </label>
            <label className="grid gap-1.5 text-sm font-bold"><Localized text="Password" />
              <Input type="password" autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} />
            </label>
            {error?.form === 'account' && <Alert role="alert" className="bg-rose-50 text-rose-900">{error.message}</Alert>}
            <Button type="submit" disabled={Boolean(submitting)}>{submitting === 'account' ? 'Signing in…' : 'Sign in'}</Button>
          </form>
          <details className="mt-5 border-t border-border pt-2">
            <summary className="flex min-h-11 items-center text-sm font-bold text-muted-foreground">Advanced sign-in</summary>
            <form onSubmit={(event) => void submit(event, 'token')} className="grid gap-3">
              <label className="grid gap-1.5 text-sm font-bold">Cognito ID token
                <textarea autoComplete="off" spellCheck={false} rows={3} required value={bearerToken} onChange={(event) => setBearerToken(event.target.value)} className="w-full rounded-xl border border-input px-3 py-2 font-mono" />
              </label>
              {error?.form === 'token' && <Alert role="alert" className="wrap-anywhere bg-rose-50 text-rose-900">{error.message}</Alert>}
              <Button variant="outline" type="submit" disabled={Boolean(submitting)}>{submitting === 'token' ? 'Checking token…' : 'Sign in with token'}</Button>
            </form>
          </details>
        </Card>
        <Card id="demo" tabIndex={-1} aria-labelledby="demo-title" className="scroll-mt-4 bg-muted p-5 sm:p-7">
          <h2 id="demo-title" className="text-2xl font-extrabold tracking-tight">Try the demo</h2>
          <p className="mt-2 text-muted-foreground">Choose a role to explore with sample data. Demo changes stay in this tab.</p>
          <div className="mt-5 grid gap-2.5">
            {ROLES.map(({ role, summary, icon: Icon, color }) => (
              <Button key={role} type="button" variant="outline" disabled={Boolean(submitting)} className="h-auto w-full justify-start gap-3 p-3 text-left hover:border-primary hover:bg-card" onClick={() => {
                loginDemoRole(role);
                enterWorkspace(role);
              }}>
                <span className={`grid size-10 shrink-0 place-items-center rounded-xl ${color}`}><Icon aria-hidden /></span>
                <span className="min-w-0 flex-1">
                  <span className="block">{ROLE_LABELS[role]}</span>
                  <span className="mt-0.5 block text-sm font-normal leading-snug text-muted-foreground">{summary}</span>
                </span>
                <ArrowRight aria-hidden />
              </Button>
            ))}
          </div>
        </Card>
      </main>
    </>
  );
}
