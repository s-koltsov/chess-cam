import { useCallback, useEffect, useRef, useState } from 'react';

interface WakeLockSentinelLike {
  released: boolean;
  release: () => Promise<void>;
  addEventListener?: (type: string, listener: () => void) => void;
}

interface NavigatorWithWakeLock {
  wakeLock?: {
    request: (type: 'screen') => Promise<WakeLockSentinelLike>;
  };
}

export interface WakeLockState {
  supported: boolean;
  active: boolean;
  error: string | null;
  request: () => Promise<boolean>;
  release: () => Promise<void>;
}

/**
 * Prevents the mobile screen from sleeping during live chess game recording
 * using the Screen Wake Lock API, automatically re-acquiring on tab return.
 */
export function useWakeLock(autoEnable: boolean): WakeLockState {
  const supported =
    typeof navigator !== 'undefined' && 'wakeLock' in (navigator as NavigatorWithWakeLock);
  const [active, setActive] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const sentinelRef = useRef<WakeLockSentinelLike | null>(null);
  const wantedRef = useRef(autoEnable);

  useEffect(() => {
    wantedRef.current = autoEnable;
  }, [autoEnable]);

  const request = useCallback(async (): Promise<boolean> => {
    if (!supported) {
      setActive(false);
      setError('Браузер не поддерживает Screen Wake Lock API');
      return false;
    }

    try {
      const nav = navigator as unknown as NavigatorWithWakeLock;
      if (!nav.wakeLock) return false;
      const sentinel = await nav.wakeLock.request('screen');
      sentinelRef.current = sentinel;
      setActive(true);
      setError(null);

      sentinel.addEventListener?.('release', () => {
        setActive(false);
      });
      return true;
    } catch {
      setActive(false);
      setError('Не удалось заблокировать экран (возможно, включён системный режим экономии заряда)');
      return false;
    }
  }, [supported]);

  const release = useCallback(async (): Promise<void> => {
    wantedRef.current = false;
    if (sentinelRef.current && !sentinelRef.current.released) {
      try {
        await sentinelRef.current.release();
      } catch {
        // Ignore release errors
      }
    }
    sentinelRef.current = null;
    setActive(false);
  }, []);

  useEffect(() => {
    if (!autoEnable) {
      if (sentinelRef.current && !sentinelRef.current.released) {
        sentinelRef.current.release().catch(() => {});
      }
      sentinelRef.current = null;
      setActive(false);
      return;
    }

    request();

    const handleVisibility = () => {
      if (document.visibilityState === 'visible' && wantedRef.current) {
        request();
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      if (sentinelRef.current && !sentinelRef.current.released) {
        sentinelRef.current.release().catch(() => {});
      }
      sentinelRef.current = null;
    };
  }, [autoEnable, request]);

  return { supported, active, error, request, release };
}
