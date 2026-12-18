'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

export function SessionWatch() {
  const router = useRouter();
  useEffect(() => {
    function visible() {
      if (document.visibilityState === 'visible') router.refresh();
    }
    function restored(event: PageTransitionEvent) {
      if (event.persisted) window.location.reload();
    }
    function changed(event: StorageEvent) {
      if (event.key === 'tracker-session-ended') router.refresh();
    }
    document.addEventListener('visibilitychange', visible);
    window.addEventListener('pageshow', restored);
    window.addEventListener('storage', changed);
    return () => {
      document.removeEventListener('visibilitychange', visible);
      window.removeEventListener('pageshow', restored);
      window.removeEventListener('storage', changed);
    };
  }, [router]);
  return null;
}

export function SessionEnded() {
  useEffect(() => {
    try { localStorage.setItem('tracker-session-ended', String(Date.now())); } catch { /* Visibility refresh remains available. */ }
  }, []);
  return null;
}
