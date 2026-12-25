'use client';

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { usePathname } from 'next/navigation';
import styles from './ChristmasOverlay.module.css';

const duration = 6500;
const sensitive = /^\/(admin|advertiser|auth|dashboard|journalists|submit|subscribe|contact|write-for-us|account-notice)(\/|$)/;

export default function ChristmasVisitor() {
  const path = usePathname();
  const [visitor, setVisitor] = useState<React.ReactPortal | null>(null);

  useEffect(() => {
    if (sensitive.test(location.pathname) || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const header = document.querySelector<HTMLElement>('.site-masthead');
    if (!header) return;

    let cancelled = false;
    let timer: number;
    function dismiss() {
      cancelled = true;
      window.clearTimeout(timer);
      setVisitor(null);
      window.removeEventListener('resize', dismiss);
      document.removeEventListener('visibilitychange', dismiss);
    }

    async function show() {
      const { default: Character, chooseCharacter } = await import('./ChristmasCharacter');
      await document.fonts.ready;
      if (cancelled || document.hidden || !header?.isConnected) return;
      const logo = header.querySelector('a');
      const menu = header.querySelector('nav button');
      const search = header.querySelector('button[aria-label="Search"]');
      const next = menu?.getClientRects().length ? menu : search;
      if (!logo || !next) return;
      const left = logo.getBoundingClientRect().right;
      const gap = next.getBoundingClientRect().left - left;
      const size = Math.min(51, gap - 6);
      if (size < 32) return;

      const name = chooseCharacter();
      setVisitor(createPortal(
        <div aria-hidden="true" className={styles.visitor} style={{
          left: left + (gap - size) / 2 - header.getBoundingClientRect().left,
          width: size, animationDuration: duration + 'ms',
        }}>
          <Character name={name} />
        </div>, header
      ));
      timer = window.setTimeout(dismiss, duration);
      window.addEventListener('resize', dismiss);
      document.addEventListener('visibilitychange', dismiss);
    }
    void show().catch(dismiss);
    return dismiss;
  }, []);

  useEffect(() => () => setVisitor(null), [path]);
  return visitor;
}
