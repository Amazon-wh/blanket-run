import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { useAuth } from '../context/AuthContext';
import { getValidCognitoIdToken } from './cognitoAuth';

export interface RealtimeMessage {
  eventId: string;
  timestamp: string;
  version: number;
  type: string;
  data: Record<string, unknown>;
}

const MESSAGE_EVENT = 'blanket-run:realtime';
const RECONNECTED_EVENT = 'blanket-run:reconnected';
const RealtimeStatusContext = createContext(false);

export function RealtimeProvider({ children }: { children: ReactNode }) {
  const { user, token, isDemoSession } = useAuth();
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    const endpoint = import.meta.env.VITE_WS_URL;
    if (!endpoint || !user || !token || isDemoSession) {
      setConnected(false);
      return;
    }

    let stopped = false;
    let socket: WebSocket | undefined;
    let timer = 0;
    let stableTimer = 0;
    let attempts = 0;
    let hasConnected = false;

    const connect = async () => {
      let authToken = token;
      try {
        authToken = (await getValidCognitoIdToken()) ?? token;
      } catch {
        // A manual token login has no refresh session; retry using the active token.
      }
      if (stopped) return;
      const url = new URL(endpoint);
      url.searchParams.set('token', authToken);
      socket = new WebSocket(url);
      socket.onopen = () => {
        window.clearTimeout(stableTimer);
        stableTimer = window.setTimeout(() => { attempts = 0; }, 10_000);
        setConnected(true);
        if (hasConnected) window.dispatchEvent(new Event(RECONNECTED_EVENT));
        hasConnected = true;
      };
      socket.onmessage = ({ data }) => {
        try {
          const message = JSON.parse(String(data)) as RealtimeMessage;
          if (typeof message.type === 'string' && typeof message.eventId === 'string') {
            window.dispatchEvent(new CustomEvent<RealtimeMessage>(MESSAGE_EVENT, { detail: message }));
          }
        } catch {
          // Ignore malformed server messages; the next state refresh remains authoritative.
        }
      };
      socket.onclose = () => {
        window.clearTimeout(stableTimer);
        setConnected(false);
        if (stopped) return;
        const delay = Math.min(1000 * 2 ** attempts, 30_000);
        attempts += 1;
        timer = window.setTimeout(() => void connect(), delay);
      };
      socket.onerror = () => socket?.close();
    };

    void connect();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      window.clearTimeout(stableTimer);
      socket?.close();
      setConnected(false);
    };
  }, [isDemoSession, token, user]);

  return <RealtimeStatusContext.Provider value={connected}>{children}</RealtimeStatusContext.Provider>;
}

export function useRealtimeConnected(): boolean {
  return useContext(RealtimeStatusContext);
}

export function useRealtimeRefresh(onRefresh: () => void, eventTypes: readonly string[]): void {
  const callback = useRef(onRefresh);
  callback.current = onRefresh;
  const eventKey = eventTypes.join('|');

  useEffect(() => {
    const subscribed = new Set(eventKey.split('|').filter(Boolean));
    const handleMessage = (event: Event) => {
      const message = (event as CustomEvent<RealtimeMessage>).detail;
      if (subscribed.has(message.type)) callback.current();
    };
    const handleReconnect = () => callback.current();
    window.addEventListener(MESSAGE_EVENT, handleMessage);
    window.addEventListener(RECONNECTED_EVENT, handleReconnect);
    return () => {
      window.removeEventListener(MESSAGE_EVENT, handleMessage);
      window.removeEventListener(RECONNECTED_EVENT, handleReconnect);
    };
  }, [eventKey]);
}
