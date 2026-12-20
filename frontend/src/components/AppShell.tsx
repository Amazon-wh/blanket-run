import { useTranslation } from 'react-i18next';
import { LanguageSelector, Localized } from '../locales/i18n';
import { Activity, Boxes, ClipboardList, Gift, House, LayoutGrid, LogOut, Map, Menu, RefreshCw, PackageCheck, QrCode, Truck, type LucideIcon } from 'lucide-react';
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
  const { t } = useTranslation();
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
        <Button type="button" iconOnly variant="outline" aria-label={t('Check again')} title={t('Check again')} onClick={() => void check()}><RefreshCw aria-hidden /></Button>
      </div>
    </details>
  );
}

export function AppShell() {
  const { t } = useTranslation();
  const { user, isDemoSession, isCheckingAuth, loginDemoRole, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    setMenuOpen(false);
    document.getElementById('workspace-main')?.focus({ preventScroll: true });
  }, [location.pathname]);

  if (isCheckingAuth) return <p role="status" className="p-6 text-muted-foreground">Checking your sign-in…</p>;
  if (!user) return <Navigate to="/login" replace state={{ returnTo: location.pathname + location.search + location.hash }} />;

  const home = ROLE_HOME_PATH[user.role];
  if (location.pathname.split('/')[1] !== home.split('/')[1]) return <Navigate to={home} replace />;

  const destinations = NAV_BY_ROLE[user.role];
  const bottomNav = user.role === 'ADMIN' ? destinations.filter(({ to }) =>
    to !== '/admin/inventory' && to !== '/admin/analytics') : destinations;
  const mobileLabels: Record<string, string> = {
    '/admin/map': 'Map', '/admin/requests': 'Requests',
    '/centre': 'Check donations', '/volunteer': 'Find delivery',
  };

  return (
    <div className="flex min-h-dvh flex-col">
      <a href="#workspace-main" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-card focus:p-3">{t('Skip to dashboard')}</a>
      <header className="workspace-controls mx-auto w-full max-w-app px-4 pt-3 sm:px-6 sm:pt-5">
        <div className="app-navbar">
          <div className="flex min-h-14 items-center justify-between gap-2 px-3 py-2 sm:px-4">
            <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-0.5">
              <Brand />
              <div className="flex min-w-0 flex-wrap items-center gap-1.5 sm:border-l sm:border-border sm:pl-3">
                <span className="text-xs leading-tight font-semibold text-muted-foreground sm:text-sm">{t(ROLE_LABELS[user.role])}</span>
                {isDemoSession && <Badge className="border-transparent bg-accent px-1.5 py-0.5">Demo</Badge>}
              </div>
            </div>
            <Sheet open={menuOpen} onOpenChange={setMenuOpen} title={t('Workspace menu')}
              trigger={<Button type="button" variant="ghost" iconOnly className="shrink-0 bg-muted/65" aria-label={t('Menu')} title={t('Menu')}><Menu aria-hidden /></Button>}>
              {user.role === 'ADMIN' && (
                <nav aria-label={t('More destinations')} className="mb-4 grid gap-1 lg:hidden">
                  {destinations.filter((item) => !bottomNav.includes(item)).map(({ to, label, icon: Icon }) => (
                    <NavLink key={to} to={to} onClick={() => setMenuOpen(false)} className="flex min-h-11 items-center gap-2 rounded-lg px-2 text-sm font-bold hover:bg-muted aria-[current=page]:bg-mint">
                      <Icon className="size-4" aria-hidden /> {t(label)}
                    </NavLink>
                  ))}
                </nav>
              )}
              <div className="space-y-4">
                <p className="wrap-anywhere font-bold">{user.name}</p>
                {isDemoSession && (
                  <label className="block text-sm font-bold">
                    {t('Try another demo role')}
                    <select className="mt-1 block w-full" value={user.role} onChange={(event) => {
                      const role = event.target.value as Role;
                      loginDemoRole(role);
                      setMenuOpen(false);
                      navigate(ROLE_HOME_PATH[role]);
                    }}>
                      {Object.entries(ROLE_LABELS).map(([role, label]) => <option key={role} value={role}>{t(label)}</option>)}
                    </select>
                  </label>
                )}
                <LanguageSelector />
                <ConnectionDetails />
                <Button type="button" variant="outline" onClick={() => { logout(); navigate('/login'); }}><LogOut aria-hidden /> {t('Sign out')}</Button>
              </div>
            </Sheet>
          </div>
          <nav aria-label={t('Dashboard navigation')} className="hidden flex-wrap gap-1 border-t border-border/70 px-3 py-1.5 lg:flex">
            {destinations.map(({ to, label, icon: Icon, end }) => (
              <NavLink key={to} to={to} end={end} className="flex min-h-11 items-center gap-2 rounded-xl px-3 text-sm font-bold text-muted-foreground hover:bg-muted aria-[current=page]:bg-primary aria-[current=page]:text-primary-foreground">
                <Icon className="size-4" aria-hidden /> {t(label)}
              </NavLink>
            ))}
          </nav>
        </div>
      </header>
      <main id="workspace-main" tabIndex={-1} className="workspace-content mx-auto w-full max-w-app flex-1 px-4 py-5 outline-none sm:px-6 sm:py-7">
        <Outlet />
      </main>
      <footer className="mt-10 border-t border-border bg-card sm:mt-16 pb-[calc(5rem+env(safe-area-inset-bottom))] lg:pb-0">
        <div className="mx-auto grid max-w-app gap-5 px-4 py-5 sm:grid-cols-[minmax(0,1fr)_auto] sm:gap-8 sm:px-6 sm:py-6">
          <div className="space-y-1">
            <Brand />
            <p className="max-w-xs text-sm leading-relaxed text-muted-foreground">
              {t('Aashray gets donated blankets and jackets to shelters that need them.')}
            </p>
          </div>
          <nav aria-label={t('Footer navigation')} className="grid grid-cols-[repeat(auto-fit,minmax(8rem,1fr))] gap-x-5 sm:grid-cols-2">
            {destinations.map(({ to, label, end }) => (
              <NavLink key={to} to={to} end={end}
                className="inline-flex min-h-11 items-center rounded-sm text-sm font-medium text-muted-foreground underline-offset-4 hover:text-primary hover:underline focus-visible:outline-2 focus-visible:outline-ring aria-[current=page]:text-primary">
                {t(label)}
              </NavLink>
            ))}
          </nav>
        </div>
      </footer>
      <nav aria-label={t('Dashboard navigation')} className="workspace-bottom-nav app-navbar fixed inset-x-3 bottom-[max(0.5rem,env(safe-area-inset-bottom))] z-30 mx-auto flex max-w-lg gap-0.5 p-1 lg:hidden">
        {bottomNav.map(({ to, label, icon: Icon, end }) => (
          <NavLink key={to} to={to} end={end} className="flex min-h-14 min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-xl px-1 text-center text-xs leading-tight font-bold text-muted-foreground hover:bg-muted aria-[current=page]:bg-mint aria-[current=page]:text-primary">
            <Icon className="size-[18px] shrink-0" aria-hidden />
            <span className="wrap-anywhere">{t(mobileLabels[to] ?? label)}</span>
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
