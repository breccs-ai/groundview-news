'use client';

import { useEffect, useState } from 'react';
import { Snowflake } from 'lucide-react';
import ChristmasVisitor from './ChristmasVisitor';
import styles from './ChristmasOverlay.module.css';

const expires = Date.parse('2027-01-02T00:00:00Z');

export default function ChristmasOverlay() {
  const [expired, setExpired] = useState(true);
  const [active, setActive] = useState(false);

  useEffect(() => {
    let timer: number;
    function cleanup() {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('pageshow', refresh);
    }
    function refresh() {
      window.clearTimeout(timer);
      const remaining = expires - Date.now();
      setExpired(remaining <= 0);
      setActive(remaining > 0 && !document.hidden);
      if (remaining <= 0) {
        cleanup();
        return;
      }
      timer = window.setTimeout(refresh, Math.min(remaining, 2147483647));
    }
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('pageshow', refresh);
    refresh();
    return cleanup;
  }, []);

  if (expired) return null;

  return (
    <>
    <ChristmasVisitor />
    {active && <div className={styles.snow} aria-hidden="true">
      {Array.from({ length: 28 }, (_, i) => (
        <span key={i} style={{
          left: ((i * 37 + 2) % 100) + '%',
          width: i % 2 === 0 ? 15 + i % 7 : i % 4 === 1 ? 12 : 5,
          animationDuration: (16 + i * 7 % 13) + 's',
          animationDelay: -(i * 5.73 % (16 + i * 7 % 13)) + 's',
        }}>
          {i % 2 === 0 && <Snowflake size="100%" strokeWidth={1.6} />}
        </span>
      ))}
    </div>}
    </>
  );
}
