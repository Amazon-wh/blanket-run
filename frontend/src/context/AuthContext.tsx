import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import {
  apiClient,
  getStoredAuthToken,
  setStoredAuthToken,
  setTokenRefresher,
} from '../services/apiClient';
import {
  getValidCognitoIdToken,
  isCognitoConfigured,
  signOutCognito,
} from '../services/cognitoAuth';
import type { Role, UserProfile } from '../types/domain';

const DEMO_ROLE_STORAGE_KEY = 'blanket_run_demo_role';

const DEMO_USERS_BY_ROLE: Record<Role, UserProfile> = {
  DONOR: {
    userId: 'U-DONOR-1',
    name: 'Meera Singh (Donor)',
    email: 'donor@blanketrun.local',
    role: 'DONOR',
  },
  CENTRE_OPERATOR: {
    userId: 'U-CENTRE-1',
    name: 'Patna Hub Operator',
    email: 'centre@blanketrun.local',
    role: 'CENTRE_OPERATOR',
    centerId: 'C101',
  },
  SHELTER_OPERATOR: {
    userId: 'U-SHELTER-1',
    name: 'Gandhi Maidan Shelter',
    email: 'shelter@blanketrun.local',
    role: 'SHELTER_OPERATOR',
    shelterId: 'S101',
  },
  VOLUNTEER: {
    userId: 'U-VOL-1',
    name: 'Ravi Kumar (Volunteer)',
    email: 'volunteer@blanketrun.local',
    role: 'VOLUNTEER',
    volunteerId: 'V101',
  },
  ADMIN: {
    userId: 'U-ADMIN-1',
    name: 'Operations Coordinator',
    email: 'admin@blanketrun.local',
    role: 'ADMIN',
  },
};

export const ROLE_HOME_PATH: Record<Role, string> = {
  DONOR: '/donor',
  CENTRE_OPERATOR: '/centre',
  SHELTER_OPERATOR: '/shelter',
  VOLUNTEER: '/volunteer',
  ADMIN: '/admin/map',
};

export const ROLE_LABELS: Record<Role, string> = {
  DONOR: 'Donor',
  CENTRE_OPERATOR: 'Centre Operator',
  SHELTER_OPERATOR: 'Shelter Operator',
  VOLUNTEER: 'Volunteer',
  ADMIN: 'Administrator',
};

interface AuthContextValue {
  user: UserProfile | null;
  token: string | null;
  isDemoSession: boolean;
  isCheckingAuth: boolean;
  authError: string | null;
  loginDemoRole: (role: Role) => void;
  loginWithToken: (token: string) => Promise<UserProfile>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

function getStoredDemoRole(): Role | null {
  try {
    const raw = window.localStorage.getItem(DEMO_ROLE_STORAGE_KEY);
    if (raw && raw in DEMO_USERS_BY_ROLE) {
      return raw as Role;
    }
  } catch {
    // Ignore storage errors
  }
  return null;
}

function setStoredDemoRole(role: Role | null): void {
  try {
    if (role) {
      window.localStorage.setItem(DEMO_ROLE_STORAGE_KEY, role);
    } else {
      window.localStorage.removeItem(DEMO_ROLE_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [token, setToken] = useState<string | null>(() => getStoredAuthToken());
  const [user, setUser] = useState<UserProfile | null>(() => {
    if (getStoredAuthToken()) return null;
    const demoRole = getStoredDemoRole();
    return demoRole ? DEMO_USERS_BY_ROLE[demoRole] : null;
  });
  const [isDemoSession, setIsDemoSession] = useState<boolean>(
    () => !getStoredAuthToken() && getStoredDemoRole() !== null,
  );
  const [isCheckingAuth, setIsCheckingAuth] = useState<boolean>(() =>
    Boolean(getStoredAuthToken()),
  );
  const [authError, setAuthError] = useState<string | null>(null);

  const loginWithToken = useCallback(async (newToken: string): Promise<UserProfile> => {
    setIsCheckingAuth(true);
    setAuthError(null);
    setStoredAuthToken(newToken);
    setStoredDemoRole(null);
    setToken(newToken);
    setIsDemoSession(false);

    try {
      const profile = await apiClient.getMe();
      setUser(profile);
      return profile;
    } catch (err) {
      setUser(null);
      setStoredAuthToken(null);
      setToken(null);
      setAuthError(
        err instanceof Error ? err.message : 'Token verification failed.',
      );
      throw err;
    } finally {
      setIsCheckingAuth(false);
    }
  }, []);

  useEffect(() => {
    setTokenRefresher(isCognitoConfigured() ? getValidCognitoIdToken : null);
    return () => {
      setTokenRefresher(null);
    };
  }, []);

  useEffect(() => {
    if (!token) {
      if (isDemoSession || !isCognitoConfigured()) {
        setIsCheckingAuth(false);
        return;
      }

      let cancelled = false;
      setIsCheckingAuth(true);
      getValidCognitoIdToken()
        .then((refreshed) => {
          if (!cancelled && refreshed) {
            setStoredAuthToken(refreshed);
            setToken(refreshed);
          } else if (!cancelled) {
            setIsCheckingAuth(false);
          }
        })
        .catch(() => {
          if (!cancelled) {
            setIsCheckingAuth(false);
          }
        });

      return () => {
        cancelled = true;
      };
    }

    let cancelled = false;
    apiClient
      .getMe()
      .then((profile) => {
        if (!cancelled) {
          setUser(profile);
          setIsDemoSession(false);
          setAuthError(null);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setStoredAuthToken(null);
          setToken(null);
          setUser(null);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setIsCheckingAuth(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [token, isDemoSession]);

  const loginDemoRole = useCallback((role: Role) => {
    void signOutCognito();
    setStoredAuthToken(null);
    setToken(null);
    setStoredDemoRole(role);
    setUser(DEMO_USERS_BY_ROLE[role]);
    setIsDemoSession(true);
    setAuthError(null);
  }, []);

  const logout = useCallback(() => {
    void signOutCognito();
    setStoredAuthToken(null);
    setStoredDemoRole(null);
    setToken(null);
    setUser(null);
    setIsDemoSession(false);
    setAuthError(null);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        isDemoSession,
        isCheckingAuth,
        authError,
        loginDemoRole,
        loginWithToken,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider.');
  }
  return ctx;
}
