import { i18n } from '../locales/i18n';
import type {
  ApiErrorCode,
  ApiErrorEnvelope,
  HealthResponse,
  UserProfile,
} from '../types/domain';

const DEFAULT_API_BASE_URL = 'http://localhost:4000/api/v1';
const TOKEN_STORAGE_KEY = 'blanket_run_auth_token';

type TokenRefresher = () => Promise<string | null>;
let tokenRefresher: TokenRefresher | null = null;

export function setTokenRefresher(refresher: TokenRefresher | null): void {
  tokenRefresher = refresher;
}

export class ApiClientError extends Error {
  public readonly status: number;
  public readonly code: ApiErrorCode;
  public readonly details?: unknown;

  constructor(
    message: string,
    status: number,
    code: ApiErrorCode = 'INTERNAL_ERROR',
    details?: unknown,
  ) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export interface RequestOptions extends Omit<RequestInit, 'body' | 'headers'> {
  body?: unknown;
  headers?: Record<string, string>;
  idempotencyKey?: string;
  token?: string | null;
}

export function getApiBaseUrl(): string {
  const configured = import.meta.env.VITE_API_BASE_URL;
  return (configured || DEFAULT_API_BASE_URL).replace(/\/+$/, '');
}

export function getStoredAuthToken(): string | null {
  try {
    return window.localStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function setStoredAuthToken(token: string | null): void {
  try {
    if (token) {
      window.localStorage.setItem(TOKEN_STORAGE_KEY, token);
    } else {
      window.localStorage.removeItem(TOKEN_STORAGE_KEY);
    }
  } catch {
    // Ignore storage unavailability in restricted browser contexts
  }
}

async function parseErrorResponse(response: Response): Promise<ApiClientError> {
  const contentType = response.headers.get('content-type') || '';

  if (contentType.includes('application/json')) {
    try {
      const payload = (await response.json()) as Partial<ApiErrorEnvelope>;
      if (payload?.error?.message) {
        const localizedErrors: Record<string, string> = {
          VALIDATION_ERROR: 'Please check the form and try again.',
          FORBIDDEN: 'You do not have permission for this action.',
          UNAUTHORIZED: 'Please sign in again.',
        };
        const localized = localizedErrors[payload.error.code];
        return new ApiClientError(
          localized && i18n.language === 'hi' ? i18n.t(localized) : payload.error.message,
          response.status,
          payload.error.code || 'INTERNAL_ERROR',
          payload.error.details,
        );
      }
    } catch {
      // Fall through to status text
    }
  }

  const fallbackMessage =
    response.statusText || `Request failed with HTTP ${response.status}`;
  return new ApiClientError(fallbackMessage, response.status, 'INTERNAL_ERROR');
}

export async function apiRequest<T>(
  path: string,
  options: RequestOptions = {},
  hasRetriedAfterRefresh = false,
): Promise<T> {
  const baseUrl = getApiBaseUrl();
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const url = `${baseUrl}${normalizedPath}`;

  const token = options.token !== undefined ? options.token : getStoredAuthToken();
  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...(options.headers || {}),
  };

  if (options.body !== undefined) {
    headers['Content-Type'] = headers['Content-Type'] || 'application/json';
  }
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  if (options.idempotencyKey) {
    headers['Idempotency-Key'] = options.idempotencyKey;
  }

  let response: Response;
  try {
    response = await fetch(url, {
      ...options,
      headers,
      body:
        options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
  } catch (err) {
    throw new ApiClientError(
      err instanceof Error ? err.message : 'Unable to reach Blanket Run API.',
      0,
      'NETWORK_ERROR',
    );
  }

  if (
    response.status === 401 &&
    !hasRetriedAfterRefresh &&
    options.token === undefined &&
    tokenRefresher
  ) {
    const refreshedToken = await tokenRefresher();
    if (refreshedToken && refreshedToken !== token) {
      setStoredAuthToken(refreshedToken);
      return apiRequest<T>(path, options, true);
    }
  }

  if (!response.ok) {
    throw await parseErrorResponse(response);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    return (await response.json()) as T;
  }

  return (await response.text()) as unknown as T;
}

export const apiClient = {
  get: <T>(path: string, options?: RequestOptions) =>
    apiRequest<T>(path, { ...options, method: 'GET' }),

  post: <T>(path: string, body?: unknown, options?: RequestOptions) =>
    apiRequest<T>(path, { ...options, method: 'POST', body }),

  patch: <T>(path: string, body?: unknown, options?: RequestOptions) =>
    apiRequest<T>(path, { ...options, method: 'PATCH', body }),

  delete: <T>(path: string, options?: RequestOptions) =>
    apiRequest<T>(path, { ...options, method: 'DELETE' }),

  checkHealth: () => apiRequest<HealthResponse>('/health', { token: null }),

  getMe: async (): Promise<UserProfile> => {
    const { data } = await apiRequest<{ data: Omit<UserProfile, 'name' | 'email'> & { email?: string } }>('/auth/me');
    return { ...data, name: data.email || data.userId, email: data.email || '' };
  },
};
