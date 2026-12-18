import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  ROLE_HOME_PATH,
  ROLE_LABELS,
  useAuth,
} from '../context/AuthContext';
import { apiClient, getApiBaseUrl } from '../services/apiClient';
import type { Role } from '../types/domain';

interface NavItem {
  to: string;
  label: string;
  end?: boolean;
}

const NAV_BY_ROLE: Record<Role, NavItem[]> = {
  DONOR: [
    { to: '/donor', label: 'Overview', end: true },
    { to: '/donor/donations', label: 'My Donations' },
  ],
  CENTRE_OPERATOR: [
    { to: '/centre', label: 'Verification Queue', end: true },
    { to: '/centre/inventory', label: 'Inventory' },
    { to: '/centre/bundles', label: 'QR Bundles' },
  ],
  SHELTER_OPERATOR: [
    { to: '/shelter', label: 'Shelter Overview', end: true },
    { to: '/shelter/requests', label: 'Supply Requests' },
  ],
  VOLUNTEER: [
    { to: '/volunteer', label: 'Dispatch Feed', end: true },
    { to: '/volunteer/tasks', label: 'My Tasks' },
  ],
  ADMIN: [
    { to: '/admin', label: 'Command Overview', end: true },
    { to: '/admin/map', label: 'Logistics Map' },
    { to: '/admin/requests', label: 'Open Requests' },
    { to: '/admin/inventory', label: 'Network Stock' },
    { to: '/admin/deliveries', label: 'Deliveries' },
    { to: '/admin/analytics', label: 'Analytics' },
  ],
};

const ALL_ROLES: Role[] = [
  'DONOR',
  'CENTRE_OPERATOR',
  'SHELTER_OPERATOR',
  'VOLUNTEER',
  'ADMIN',
];

export function AppShell() {
  const { user, isDemoSession, isCheckingAuth, loginDemoRole, logout } = useAuth();
  const navigate = useNavigate();
  const [apiStatus, setApiStatus] = useState<'checking' | 'online' | 'offline'>(
    'checking',
  );
  const [apiTimestamp, setApiTimestamp] = useState<string | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const checkApiHealth = async () => {
    setApiStatus('checking');
    try {
      const res = await apiClient.checkHealth();
      setApiStatus(res.status === 'healthy' || res.status === 'ok' ? 'online' : 'offline');
      setApiTimestamp(res.timestamp ?? null);
    } catch {
      setApiStatus('offline');
      setApiTimestamp(null);
    }
  };

  useEffect(() => {
    void checkApiHealth();
  }, []);

  const activeRole: Role = user?.role ?? 'DONOR';
  const navItems = NAV_BY_ROLE[activeRole];

  const handleRoleSwitch = (nextRole: Role) => {
    loginDemoRole(nextRole);
    setMobileMenuOpen(false);
    navigate(ROLE_HOME_PATH[nextRole]);
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col md:flex-row">
      {/* Sidebar */}
      <aside
        className={`md:w-64 bg-slate-900 text-slate-100 flex-shrink-0 flex flex-col border-r border-slate-800 ${
          mobileMenuOpen ? 'block' : 'hidden md:flex'
        }`}
      >
        <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
          <Link to="/" className="flex items-center gap-2.5">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-amber-500 text-slate-950 font-bold text-sm">
              BR
            </span>
            <div>
              <p className="text-sm font-semibold tracking-tight text-white">
                Blanket Run
              </p>
              <p className="text-[11px] text-slate-400">
                Winter Relief Logistics
              </p>
            </div>
          </Link>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1">
          <p className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            {ROLE_LABELS[activeRole]} Portal
          </p>
          {navItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              onClick={() => setMobileMenuOpen(false)}
              className={({ isActive }) =>
                `block rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                  isActive
                    ? 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
                    : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                }`
              }
            >
              {item.label}
            </NavLink>
          ))}

          <div className="pt-5 mt-5 border-t border-slate-800">
            <p className="px-3 pb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Quick Role Switch (Phase 0)
            </p>
            <div className="space-y-1">
              {ALL_ROLES.map((role) => (
                <button
                  key={role}
                  type="button"
                  onClick={() => handleRoleSwitch(role)}
                  className={`w-full text-left rounded-md px-3 py-1.5 text-xs transition-colors ${
                    user?.role === role
                      ? 'bg-slate-800 text-white font-semibold'
                      : 'text-slate-400 hover:bg-slate-800/60 hover:text-slate-200'
                  }`}
                >
                  {ROLE_LABELS[role]}
                </button>
              ))}
            </div>
          </div>
        </nav>

        <div className="p-4 border-t border-slate-800 text-xs space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-slate-400">API Target</span>
            <button
              type="button"
              onClick={() => void checkApiHealth()}
              className="text-amber-400 hover:text-amber-300 font-medium"
            >
              Recheck
            </button>
          </div>
          <div className="flex items-center gap-2">
            <span
              className={`h-2 w-2 rounded-full ${
                apiStatus === 'online'
                  ? 'bg-emerald-400'
                  : apiStatus === 'checking'
                    ? 'bg-amber-400 animate-pulse'
                    : 'bg-rose-400'
              }`}
            />
            <span className="font-medium text-slate-200">
              {apiStatus === 'online'
                ? 'API Online'
                : apiStatus === 'checking'
                  ? 'Checking /health...'
                  : 'API Unreachable'}
            </span>
          </div>
          <p className="text-[11px] text-slate-500 break-all">
            {getApiBaseUrl()}
          </p>
          {apiTimestamp && (
            <p className="text-[10px] text-slate-500">Last OK: {apiTimestamp}</p>
          )}
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="bg-white border-b border-slate-200 px-4 sm:px-6 py-3 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              className="md:hidden inline-flex items-center justify-center rounded-md border border-slate-300 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
            >
              Menu
            </button>
            <div>
              <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700">
                {user ? ROLE_LABELS[user.role] : 'Guest Session'}
              </span>
              {isDemoSession && (
                <span className="ml-2 inline-flex items-center rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-800">
                  Demo Mode
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-3">
            {user ? (
              <>
                <span className="hidden sm:inline text-sm text-slate-600">
                  {user.name}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    logout();
                    navigate('/login');
                  }}
                  className="rounded-md border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
                >
                  Sign out
                </button>
              </>
            ) : (
              <Link
                to="/login"
                className="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
              >
                Sign in
              </Link>
            )}
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 max-w-6xl w-full mx-auto">
          {isCheckingAuth ? <p role="status" className="text-sm text-slate-600">Checking session…</p> : <Outlet />}
        </main>
      </div>
    </div>
  );
}
