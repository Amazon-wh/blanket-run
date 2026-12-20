import { ReliefPoster } from '../../components/relief/ReliefVisual';
import { useTranslation } from 'react-i18next';
import { Localized, LanguageSelector } from '../../locales/i18n';
import { ArrowRight, Boxes, ClipboardList, Gift, House, Truck } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Brand } from '../../components/Brand';
import { Button } from '../../components/ui/button';
import { Alert, Card, Input } from '../../components/ui/surfaces';
import { ROLE_HOME_PATH, ROLE_LABELS, useAuth } from '../../context/AuthContext';
import { signInWithCognito } from '../../services/cognitoAuth';
import type { Role } from '../../types/domain';

const ROLES = [
  { role: 'DONOR', summary: 'Give blankets or jackets and see what happens next.', icon: Gift, art: 'give', color: 'bg-accent' },
  { role: 'CENTRE_OPERATOR', summary: 'Check donations, count supplies and pack bundles.', icon: Boxes, art: 'pack', color: 'bg-mint' },
  { role: 'SHELTER_OPERATOR', summary: 'Ask for supplies and confirm what arrives.', icon: House, art: 'deliver', color: 'bg-muted' },
  { role: 'VOLUNTEER', summary: 'Pick up supplies and deliver them to a shelter.', icon: Truck, art: 'deliver', color: 'bg-accent' },
  { role: 'ADMIN', summary: 'See who needs supplies and organise deliveries.', icon: ClipboardList, art: 'pack', color: 'bg-mint' },
] as const;

export function LoginPage() {
  const { t } = useTranslation();
  const { loginDemoRole, loginWithToken } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const demoMode = location.hash === '#demo';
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
      <header className="mx-auto max-w-app px-4 pt-3 sm:px-6 sm:pt-5">
        <div className="app-navbar flex flex-wrap items-center justify-between gap-2 px-3 py-2 sm:px-4">
          <Brand />
          <div className="flex flex-wrap items-center gap-3"><LanguageSelector />
            <Button asChild variant="outline"><Link to={demoMode ? '/login' : '/login#demo'} state={location.state}>{t(demoMode ? 'Sign in' : 'Try the demo')}</Link></Button>
          </div>
        </div>
      </header>
      {demoMode ? <main id="demo" tabIndex={-1} aria-labelledby="demo-title" className="mx-auto max-w-app px-4 py-7 outline-none sm:px-6 sm:py-12">
        <h1 id="demo-title" className="text-4xl font-semibold tracking-tight sm:text-6xl">{t('Try the demo')}</h1>
        <p className="mt-2 max-w-lg text-lg text-muted-foreground">{t('Choose a role to explore with sample data. Demo changes stay in this tab.')}</p>
        <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {ROLES.map(({ role, summary, icon: Icon, color, art }) => (
            <Button key={role} type="button" variant="outline" disabled={Boolean(submitting)} className="group h-auto flex-col items-stretch justify-start overflow-hidden rounded-3xl border-border p-2 text-left hover:border-primary hover:bg-card" onClick={() => {
              loginDemoRole(role);
              enterWorkspace(role);
            }}>
              <div className={`relative aspect-[2.5] overflow-hidden rounded-2xl ${color}`}>
                <ReliefPoster stage={art} decorative />
                <span className="absolute top-2 left-2 grid size-10 place-items-center rounded-xl bg-card/90"><Icon aria-hidden /></span>
              </div>
              <span className="block p-2.5">
                <span className="flex items-center justify-between gap-2 font-display text-xl font-semibold">{t(ROLE_LABELS[role])} <ArrowRight aria-hidden /></span>
                <span className="mt-1 block text-sm font-normal leading-snug text-muted-foreground">{t(summary)}</span>
              </span>
            </Button>
          ))}
        </div>
      </main> : <main className="mx-auto grid max-w-[60rem] items-stretch gap-5 px-4 py-8 sm:px-8 sm:py-12 lg:grid-cols-[1fr_0.85fr]">
        <div className="overflow-hidden rounded-[1.7rem] bg-mint"><ReliefPoster stage="pack" decorative className="aspect-[2] lg:aspect-square" /></div>
        <Card className="p-5 sm:p-7">
          <h1 className="text-4xl font-semibold tracking-tight">{t('Sign in')}</h1>
          <form onSubmit={(event) => void submit(event, 'account')} className="mt-5 grid gap-4">
            <label className="grid gap-1.5 text-sm font-bold"><Localized text="Email" />
              <Input type="email" autoComplete="username" required value={email} onChange={(event) => setEmail(event.target.value)} />
            </label>
            <label className="grid gap-1.5 text-sm font-bold"><Localized text="Password" />
              <Input type="password" autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} />
            </label>
            {error?.form === 'account' && <Alert role="alert" className="bg-rose-50 text-rose-900">{error.message}</Alert>}
            <Button type="submit" disabled={Boolean(submitting)}>{t(submitting === 'account' ? 'Signing in…' : 'Sign in')}</Button>
          </form>
          <details className="mt-5 border-t border-border pt-2">
            <summary className="flex min-h-11 items-center text-sm font-bold text-muted-foreground">{t('Advanced sign-in')}</summary>
            <form onSubmit={(event) => void submit(event, 'token')} className="grid gap-3">
              <label className="grid gap-1.5 text-sm font-bold">Cognito ID token
                <textarea autoComplete="off" spellCheck={false} rows={3} required value={bearerToken} onChange={(event) => setBearerToken(event.target.value)} className="w-full rounded-xl border border-input px-3 py-2 font-mono" />
              </label>
              {error?.form === 'token' && <Alert role="alert" className="wrap-anywhere bg-rose-50 text-rose-900">{error.message}</Alert>}
              <Button variant="outline" type="submit" disabled={Boolean(submitting)}>{t(submitting === 'token' ? 'Checking token…' : 'Sign in with token')}</Button>
            </form>
          </details>
        </Card>
      </main>}
    </>
  );
}
