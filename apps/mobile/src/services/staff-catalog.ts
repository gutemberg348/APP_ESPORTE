import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { fetch as expoFetch } from 'expo/fetch';
import { config } from '../config/env';
import { authClient } from './auth-client';

export function useStaffCatalog(token: string | null, refresh: () => void) {
  const onRefresh = useRef(refresh);
  onRefresh.current = refresh;

  useEffect(() => {
    if (!token) return;
    const accessToken = token;
    let active = !AppState.currentState || AppState.currentState === 'active';
    let connection: AbortController | null = null;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let refreshTimer: ReturnType<typeof setTimeout> | undefined;
    let delay = 1000;

    function invalidate() {
      if (refreshTimer === undefined) {
        refreshTimer = setTimeout(() => {
          refreshTimer = undefined;
          if (active) onRefresh.current();
        }, 150);
      }
    }

    async function connect() {
      if (!active || connection) return;
      const controller = new AbortController();
      connection = controller;
      let retryable = true;
      let timeout = setTimeout(() => controller.abort(), 10000);
      try {
        const response = await expoFetch(config.apiUrl + '/staff/catalog-events', {
          headers: { Accept: 'text/event-stream', Authorization: `Bearer ${accessToken}` },
          credentials: 'omit', signal: controller.signal,
        });
        if (response.status === 401 && authClient.current()?.accessToken === accessToken) {
          await authClient.refresh();
          return;
        }
        if (response.status === 403 || response.status === 404) {
          retryable = false;
          return;
        }
        if (!response.ok || !response.body || !response.headers.get('content-type')?.includes('text/event-stream')) return;
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        try {
          while (!controller.signal.aborted) {
            clearTimeout(timeout);
            timeout = setTimeout(() => controller.abort(), 40000);
            const { done, value } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value);
            const frames = buffer.split('\n\n');
            buffer = frames.pop() ?? '';
            if (frames.includes('data: catalog')) {
              delay = 1000;
              invalidate();
            }
          }
        } finally {
          reader.releaseLock();
        }
      } catch {
        // A failed stream can reconnect. The manual action reports request errors.
      } finally {
        clearTimeout(timeout);
        controller.abort();
        if (connection === controller) {
          connection = null;
          if (active && retryable) {
            retry = setTimeout(() => void connect(), delay);
            delay = Math.min(delay * 2, 30000);
          }
        }
      }
    }

    function stop() {
      clearTimeout(retry);
      clearTimeout(refreshTimer);
      refreshTimer = undefined;
      connection?.abort();
      connection = null;
    }
    const appState = AppState.addEventListener('change', state => {
      const wasActive = active;
      active = state === 'active';
      if (!active) stop();
      else if (!wasActive) {
        delay = 1000;
        invalidate();
        void connect();
      }
    });
    void connect();
    return () => {
      active = false;
      appState.remove();
      stop();
    };
  }, [token]);
}
