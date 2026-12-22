'use client';

import { useEffect, useLayoutEffect, useRef, type MouseEvent, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';

const ease = 'cubic-bezier(.22, 1, .36, 1)';
const leaveMs = 140;
const arriveMs = 360;
/** Dimmed, not blank: on a slow connection the old copy stays faintly visible until the next screen is ready. */
const leaveTo = .2;
/** Below this width the register sits under the copy instead of beside it, so it leaves with the copy. */
const stacked = '(max-width: 999px)';

const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
// Runs before paint in the browser. The server has no layout phase.
const useBeforePaint = typeof window==='undefined' ? useEffect : useLayoutEffect;

/** The last entry screen shown in this tab. Undefined on a fresh load, so a direct visit never animates. */
let lastScreen: string | undefined;

/** The column that changes between the cover and the account screens. It rises in after an in-app change of screen. */
export function EntryCopy({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const column = useRef<HTMLDivElement>(null);
  useBeforePaint(() => {
    const from = lastScreen;
    lastScreen = pathname;
    if (!from || from===pathname || !column.current) return;
    if (!still()) column.current.animate?.(
      [{ opacity: leaveTo, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: arriveMs, easing: ease });
    // Continue from "Sign in" to the first field. Touch devices are left alone so the keyboard does not cover the form.
    if (from==='/' && matchMedia('(pointer: fine)').matches) {
      column.current.querySelector<HTMLInputElement>('input[name=email]')?.focus({ preventScroll: true });
    }
  }, [pathname]);
  return <div className="entry-copy" ref={column}>{children}</div>;
}

/**
 * A normal link that fades the current copy out before the next screen rises in. The register stays where it is.
 * New-tab clicks, reduced motion and missing script all keep the browser's own link behaviour.
 */
export function EntryLink({ href, className, children }: { href: string; className?: string; children: ReactNode }) {
  const router = useRouter();
  const leaving = useRef<{ timer: number; fades: Animation[] } | null>(null);

  useEffect(() => {
    function reset() {
      if (!leaving.current) return;
      clearTimeout(leaving.current.timer);
      leaving.current.fades.forEach(fade => fade.cancel());
      leaving.current = null;
    }
    // A page restored from the back-forward cache must not come back faded out.
    const restored = (event: PageTransitionEvent) => { if (event.persisted) reset(); };
    window.addEventListener('pageshow', restored);
    return () => { window.removeEventListener('pageshow', restored); reset(); };
  }, []);

  function follow(event: MouseEvent<HTMLAnchorElement>) {
    if (event.button!==0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (leaving.current) { event.preventDefault(); return; }
    const page = event.currentTarget.closest('.entry');
    if (!page || still() || !Element.prototype.animate) return;
    event.preventDefault();
    const parts = page.querySelectorAll(matchMedia(stacked).matches ? '.entry-copy, .entry-visual' : '.entry-copy');
    leaving.current = {
      fades: [...parts].map(part => part.animate([{ opacity: 1 }, { opacity: leaveTo }], { duration: leaveMs, easing: 'linear', fill: 'forwards' })),
      timer: window.setTimeout(() => router.push(href), leaveMs),
    };
  }

  return <Link href={href} className={className} prefetch onClick={follow}>{children}</Link>;
}
