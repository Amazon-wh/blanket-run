import { useTranslation } from 'react-i18next';
import { LanguageSelector, Localized } from '../locales/i18n';
import { Activity, Boxes, ClipboardList, Gift, House, LayoutGrid, LogOut, Map, Menu, PackageCheck, QrCode, Truck, type LucideIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Navigate, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { ROLE_HOME_PATH, ROLE_LABELS, useAuth } from '../context/AuthContext';
import { apiClient, getApiBaseUrl } from '../services/apiClient';
import type { Role } from '../types/domain';
import { Brand } from './Brand';
import { Button } from './ui/button';
import { Sheet } from './ui/sheet';
import { Badge } from './ui/surfaces';

interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  end?: boolean;
}

const NAV_BY_ROLE: Record<Role, NavItem[]> = {
  DONOR: [
    { to: '/donor', label: 'Give supplies', icon: Gift, end: true },
    { to: '/donor/donations', label: 'My donations', icon: ClipboardList },
  ],
  CENTRE_OPERATOR: [
    { to: '/centre', label: 'Check donations', icon: PackageCheck, end: true },
    { to: '/centre/inventory', label: 'Stock', icon: Boxes },
    { to: '/centre/bundles', label: 'QR bundles', icon: QrCode },
  ],
  SHELTER_OPERATOR: [
    { to: '/shelter', label: 'Shelter home', icon: House, end: true },
    { to: '/shelter/requests', label: 'Supply requests', icon: ClipboardList },
  ],
  VOLUNTEER: [
    { to: '/volunteer', label: 'Find a delivery', icon: Truck, end: true },
    { to: '/volunteer/tasks', label: 'My deliveries', icon: ClipboardList },
  ],
  ADMIN: [
    { to: '/admin', label: 'Overview', icon: LayoutGrid, end: true },
    { to: '/admin/map', label: 'Delivery map', icon: Map },
    { to: '/admin/requests', label: 'Shelter requests', icon: ClipboardList },
    { to: '/admin/inventory', label: 'Stock by centre', icon: Boxes },
    { to: '/admin/deliveries', label: 'Deliveries', icon: Truck },
    { to: '/admin/analytics', label: 'Reports', icon: Activity },
  ],
};

function ConnectionDetails() {
  const [status, setStatus] = useState('');
  const check = async () => {
    setStatus('Checking connection…');
    try {
      const response = await apiClient.checkHealth();
      setStatus(['healthy', 'ok'].includes(response.status) ? 'Connected' : 'Could not connect');
    } catch {
      setStatus('Could not connect');
    }
  };

  return (
    <details onToggle={(event) => { if (event.currentTarget.open && !status) void check(); }} className="rounded-xl border border-current/30 px-3 text-sm">
      <summary className="flex min-h-11 list-none items-center gap-2 font-semibold"><Activity className="size-4" aria-hidden /> <Localized text="Connection details" /></summary>
      <div className="space-y-2 pb-3 opacity-90">
        <p role="status">{status}</p>
        <p className="wrap-anywhere text-xs">{getApiBaseUrl()}</p>
        <Button type="button" variant="outline" onClick={() => void check()}>Check again</Button>
      </div>
    </details>
  );
}

export function AppShell() {
  const { t } = useTranslation();
  const { user, isDemoSession, isCheckingAuth, loginDemoRole, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    setMobileOpen(false);
    document.getElementById('workspace-main')?.focus({ preventScroll: true });
  }, [location.pathname]);

  useEffect(() => {
    const desktop = window.matchMedia('(min-width: 64rem)');
    const closeMobileMenu = () => { if (desktop.matches) setMobileOpen(false); };
    desktop.addEventListener('change', closeMobileMenu);
    return () => desktop.removeEventListener('change', closeMobileMenu);
  }, []);

  if (isCheckingAuth) return <p role="status" className="p-6 text-muted-foreground">Checking your sign-in…</p>;
  if (!user) return <Navigate to="/login" replace state={{ returnTo: location.pathname + location.search + location.hash }} />;

  const home = ROLE_HOME_PATH[user.role];
  if (location.pathname.split('/')[1] !== home.split('/')[1]) return <Navigate to={home} replace />;

  const renderNavigation = (mode: 'mobile' | 'desktop') => (
    <div className="flex flex-1 flex-col gap-5">
      <nav aria-label="Dashboard navigation" className="grid gap-1">
        {NAV_BY_ROLE[user.role].map(({ to, label, icon: Icon, end }) => (
          <NavLink key={to} to={to} end={end} onClick={() => setMobileOpen(false)} className={({ isActive }) =>
            `flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm font-bold transition-colors ${mode === 'desktop'
              ? isActive ? 'bg-accent text-foreground' : 'text-primary-foreground hover:bg-white/10'
              : isActive ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted'}`
          }><Icon className="size-[18px]" aria-hidden /><Localized text={label} /></NavLink>
        ))}
      </nav>
      {isDemoSession && (
        <div className={mode === 'desktop' ? 'rounded-2xl bg-white/10 p-3' : 'rounded-2xl bg-muted p-3'}>
          <label htmlFor={`demo-role-${mode}`} className="block text-sm font-bold"><Localized text="Try another demo role" /></label>
          <select id={`demo-role-${mode}`} className="mt-2 min-h-11 w-full rounded-xl border border-input bg-card px-2 text-sm text-foreground" value={user.role} onChange={(event) => {
            const role = event.target.value as Role;
            loginDemoRole(role);
            setMobileOpen(false);
            navigate(ROLE_HOME_PATH[role]);
          }}>
            {Object.entries(ROLE_LABELS).map(([role, label]) => <option key={role} value={role}>{t(label)}</option>)}
          </select>
        </div>
      )}
      {mode === 'desktop' && <div className="mt-auto"><ConnectionDetails /></div>}
    </div>
  );

  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[14.5rem_minmax(0,1fr)]">
      <a href="#workspace-main" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-card focus:p-3">Skip to dashboard</a>
      <aside className="sticky top-0 hidden h-dvh flex-col gap-6 overflow-y-auto bg-primary p-4 text-primary-foreground [--ring:#f5cf72] lg:flex">
        <Brand onDark />
        {renderNavigation('desktop')}
      </aside>
      <div className="min-w-0">
        <header className="border-b border-border bg-card">
          <div className="mx-auto flex min-h-16 max-w-[90rem] flex-wrap items-center justify-between gap-2 px-4 py-2 sm:px-7">
            <div className="flex flex-wrap items-center gap-2 sm:gap-3">
              <Sheet open={mobileOpen} onOpenChange={setMobileOpen} title="Blanket Run"
                trigger={<Button type="button" variant="outline" className="px-3 lg:hidden"><Menu aria-hidden /> {t('Menu')}</Button>}>
                {renderNavigation('mobile')}
                <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-border pt-3"><LanguageSelector />
                  <Button variant="outline" onClick={() => { logout(); navigate('/login'); }}><LogOut aria-hidden /> {t('Sign out')}</Button>
                </div>
              </Sheet>
              <span className="text-sm font-bold sm:text-base">{t(ROLE_LABELS[user.role])}</span>
              {isDemoSession && <Badge className="border-transparent bg-accent">Demo</Badge>}
            </div>
            <div className="hidden flex-wrap items-center gap-2 lg:flex">
              <span className="max-w-48 truncate text-sm text-muted-foreground sm:block">{user.name}</span>
              <LanguageSelector />
              <Button type="button" variant="ghost" onClick={() => { logout(); navigate('/login'); }}><LogOut aria-hidden /> <Localized text="Sign out" /></Button>
            </div>
          </div>
        </header>
        <main id="workspace-main" tabIndex={-1} className="workspace-content mx-auto max-w-[84rem] px-4 py-5 outline-none sm:px-7 sm:py-7">
          <Outlet />
          <div className="mt-8 lg:hidden"><ConnectionDetails /></div>
        </main>
      </div>
    </div>
  );
}
