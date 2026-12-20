import { useTranslation } from 'react-i18next';
import { LanguageSelector, Localized } from '../locales/i18n';
import { Activity, Boxes, ChevronDown, ClipboardList, Gift, House, LayoutGrid, LogOut, Map, Menu, RefreshCw, PackageCheck, QrCode, Truck, UserRound, type LucideIcon } from 'lucide-react';
import { AnimatePresence, m, useIsPresent, useReducedMotion } from 'framer-motion';
import { Suspense, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Navigate, NavLink, matchPath, useLocation, useNavigate, useOutlet } from 'react-router-dom';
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

function WorkspaceNav({ items, mobileLabels, className }: {
  items: NavItem[];
  mobileLabels?: Record<string, string>;
  className: string;
}) {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const nav = useRef<HTMLElement>(null);
  const highlight = useRef<HTMLSpanElement>(null);
  const active = items.find(({ to, end }) => matchPath({ path: to, end: Boolean(end) }, pathname))?.to;

  useLayoutEffect(() => {
    const container = nav.current!;
    const indicator = highlight.current!;
    const links = Array.from(container.querySelectorAll('a'));
    const measure = () => {
      const link = links.find((item) => item.getAttribute('aria-current') === 'page');
      if (!link?.offsetWidth) {
        indicator.removeAttribute('data-positioned');
        return;
      }
      indicator.style.transform = `translate(${link.offsetLeft}px,${link.offsetTop}px)`;
      indicator.style.width = `${link.offsetWidth}px`;
      indicator.style.height = `${link.offsetHeight}px`;
      indicator.getBoundingClientRect();
      indicator.dataset.positioned = '';
    };
    measure();
    const observer = new ResizeObserver(measure);
    [container, ...links].forEach((element) => observer.observe(element));
    return () => observer.disconnect();
  }, [active, items]);

  return (
    <nav ref={nav} aria-label={t('Dashboard navigation')} className={`workspace-nav ${className}`}>
      <span ref={highlight} aria-hidden className="workspace-nav-highlight" />
      {items.map(({ to, label, icon: Icon, end }) => (
        <NavLink key={to} to={to} end={end} className={mobileLabels
          ? 'relative flex min-h-14 min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-xl px-1 text-center text-xs leading-tight font-bold text-muted-foreground hover:text-primary aria-[current=page]:text-primary'
          : 'relative flex min-h-11 items-center gap-2 rounded-xl px-3 text-sm font-bold text-muted-foreground hover:text-primary aria-[current=page]:text-primary-foreground'}>
          <Icon className={mobileLabels ? 'size-[18px] shrink-0' : 'size-4'} aria-hidden />
          <span className="wrap-anywhere">{t(mobileLabels?.[to] ?? label)}</span>
        </NavLink>
      ))}
    </nav>
  );
}

const pageMotion = {
  enter: (direction: number) => ({ opacity: 0, x: direction * 14 }),
  shown: { opacity: 1, x: 0 },
  exit: (direction: number) => ({ opacity: 0, x: -direction * 10 }),
};

function WorkspacePage({ children, direction }: { children: ReactNode; direction: number }) {
  const present = useIsPresent();
  return (
    <m.div inert={!present} custom={direction} variants={pageMotion} initial="enter" animate="shown" exit="exit"
      transition={{ duration: 0.16, ease: 'easeOut' }}>
      {children}
    </m.div>
  );
}

function WorkspaceOutlet({ items }: { items: NavItem[] }) {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const outlet = useOutlet();
  const reduced = useReducedMotion();
  const index = items.findIndex(({ to, end }) => matchPath({ path: to, end: Boolean(end) }, pathname));
  const previous = useRef({ pathname, index, direction: 0 });
  const direction = previous.current.pathname === pathname ? previous.current.direction
    : index < 0 || previous.current.index < 0 ? 0 : Math.sign(index - previous.current.index);
  useLayoutEffect(() => { previous.current = { pathname, index, direction }; }, [pathname, index, direction]);

  const content = <Suspense fallback={<p role="status">{t('Loading page…')}</p>}>{outlet}</Suspense>;
  if (reduced) return content;

  return (
    <AnimatePresence initial={false} mode="wait" custom={direction}>
      <WorkspacePage key={pathname} direction={direction}>{content}</WorkspacePage>
    </AnimatePresence>
  );
}

function ConnectionDetails() {
  const { t } = useTranslation();
  const [status, setStatus] = useState('');
  const checking = status === 'Checking connection…';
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
    <details onToggle={(event) => { if (event.currentTarget.open && !status) void check(); }} className="group rounded-xl border border-border px-3 text-sm">
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 font-semibold [&::-webkit-details-marker]:hidden"><Activity className="size-4" aria-hidden /> <Localized text="Connection details" /><ChevronDown className="ml-auto size-4 group-open:rotate-180" aria-hidden /></summary>
      <div className="space-y-2 pb-3 opacity-90">
        <p role="status">{status && t(status)}</p>
        <p className="wrap-anywhere text-xs">{getApiBaseUrl()}</p>
        <Button type="button" iconOnly variant="outline" disabled={checking} aria-label={t('Check again')} title={t('Check again')} onClick={() => void check()}><RefreshCw aria-hidden /></Button>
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
              trigger={<Button type="button" variant="outline" className="shrink-0 data-[state=open]:bg-muted" aria-label={t('Workspace menu')}>
                <Menu aria-hidden /><span className="hidden sm:inline">{t('Workspace menu')}</span>
              </Button>}
              footer={<Button type="button" variant="ghost" className="w-full justify-start text-destructive hover:bg-destructive/10"
                onClick={() => { logout(); navigate('/login'); }}><LogOut aria-hidden /> {t('Sign out')}</Button>}>
              <div className="mb-5 flex items-center gap-3 rounded-xl border border-border bg-muted/50 p-3">
                <span className="grid size-10 shrink-0 place-items-center rounded-full bg-mint text-primary"><UserRound className="size-5" aria-hidden /></span>
                <div className="min-w-0 wrap-anywhere">
                  <p className="font-bold">{user.name}</p>
                  <p className="text-sm text-muted-foreground">{t(ROLE_LABELS[user.role])}</p>
                </div>
              </div>
              {user.role === 'ADMIN' && (
                <nav aria-label={t('More destinations')} className="mb-5 grid gap-1 border-b border-border pb-4 lg:hidden">
                  <p className="mb-1 text-sm font-bold">{t('More destinations')}</p>
                  {destinations.filter((item) => !bottomNav.includes(item)).map(({ to, label, icon: Icon }) => (
                    <NavLink key={to} to={to} onClick={() => setMenuOpen(false)} className="flex min-h-11 items-center gap-2 rounded-lg px-2 text-sm font-bold hover:bg-muted aria-[current=page]:bg-mint">
                      <Icon className="size-4" aria-hidden /> {t(label)}
                    </NavLink>
                  ))}
                </nav>
              )}
              <section aria-labelledby="workspace-preferences" className="space-y-3">
                <h3 id="workspace-preferences" className="text-sm font-bold">{t('Preferences')}</h3>
                <div className="rounded-xl border border-border px-3 py-2 [&_label]:flex [&_label]:justify-between"><LanguageSelector /></div>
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
              </section>
              <div className="mt-5 border-t border-border pt-5"><ConnectionDetails /></div>
            </Sheet>
          </div>
          <WorkspaceNav items={destinations} className="relative hidden flex-wrap gap-1 border-t border-border/70 px-3 py-1.5 lg:flex" />
        </div>
      </header>
      <main id="workspace-main" tabIndex={-1} className="workspace-content mx-auto w-full max-w-app flex-1 px-4 py-5 outline-none sm:px-6 sm:py-7">
        <WorkspaceOutlet items={destinations} />
      </main>
      <footer className="mt-10 border-t border-border bg-card sm:mt-16 pb-[calc(5rem+env(safe-area-inset-bottom))] lg:pb-0">
        <div className="mx-auto max-w-app px-4 py-5 sm:px-6 sm:py-6">
          <div className="space-y-1">
            <Brand />
            <p className="max-w-xs text-sm leading-relaxed text-muted-foreground">
              {t('Aashray gets donated blankets and jackets to shelters that need them.')}
            </p>
          </div>
        </div>
      </footer>
      <WorkspaceNav items={bottomNav} mobileLabels={mobileLabels}
        className="workspace-bottom-nav app-navbar fixed inset-x-3 bottom-[max(0.5rem,env(safe-area-inset-bottom))] z-30 mx-auto flex max-w-lg gap-0.5 p-1 lg:hidden" />
    </div>
  );
}
