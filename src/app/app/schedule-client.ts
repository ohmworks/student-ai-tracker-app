
'use client';

import { useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import type { ScheduleMutation } from '../../contracts/schedule';
import { accountFetch, errorMessage } from './account-client';

export function useScheduleWrite() {
  const router = useRouter();
  const [network, setNetwork] = useState(false);
  const [refreshing, refresh] = useTransition();
  const [feedback, setFeedback] = useState<{ error: boolean; text: string }>();
  const inFlight = useRef(false);
  const attempt = useRef<{ signature: string; key: string } | null>(null);

  async function save(body: ScheduleMutation, message: string, onSaved?: () => void) {
    if (inFlight.current) return;
    inFlight.current = true;
    setNetwork(true);
    setFeedback(undefined);
    const signature = JSON.stringify(body);
    if (attempt.current?.signature!==signature) attempt.current={ signature, key: crypto.randomUUID() };
    try {
      await accountFetch('schedule', 'POST', body, attempt.current.key);
      attempt.current=null;
      setFeedback({ error: false, text: message });
      onSaved?.();
      refresh(() => router.refresh());
    } catch (error) {
      setFeedback({ error: true, text: errorMessage(error) });
    } finally {
      inFlight.current=false;
      setNetwork(false);
    }
  }
  return { save, busy: network || refreshing, feedback, setFeedback };
}
