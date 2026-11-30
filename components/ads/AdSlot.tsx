'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import AdBanner from '@/components/ads/AdBanner';
import type { ActiveAd } from '@/lib/advertiser/active-ads';
import { pickWeightedAd } from '@/lib/advertiser/active-ads';
import type { AdZone } from '@/lib/advertiser/placements';
import { useSubscription } from '@/lib/hooks/useSubscription';
import { getOrCreateReaderSessionId } from '@/components/ArticleReadersLine';

const ROTATE_MS = 30_000;

type Props = {
  zone: AdZone;
  variant?: 'featured' | 'sidebar' | 'inline' | 'footer';
  className?: string;
};

/** Sends one view or click. The server filters bots and counts each reader session once per ad per article. */
async function track(adId: string, event: 'view' | 'click', zone: string) {
  try {
    await fetch('/api/ads/track', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ad_id: adId,
        event,
        zone,
        session_id: getOrCreateReaderSessionId(),
        page: window.location.pathname,
      }),
    });
  } catch {
    /* non-blocking */
  }
}

export default function AdSlot({ zone, variant = 'sidebar', className = '' }: Props) {
  const { isSubscriber } = useSubscription();
  const [pool, setPool] = useState<ActiveAd[]>([]);
  const [current, setCurrent] = useState<ActiveAd | null>(null);
  const impressed = useRef<Set<string>>(new Set());
  const boxRef = useRef<HTMLDivElement | null>(null);

  const rotate = useCallback((ads: ActiveAd[]) => {
    if (!ads.length) {
      setCurrent(null);
      return;
    }
    setCurrent(pickWeightedAd(ads));
  }, []);

  useEffect(() => {
    // Active subscribers never see ads — skip the fetch entirely so we don't
    // even hit /api/ads/display for paying readers.
    if (isSubscriber) {
      setPool([]);
      setCurrent(null);
      return;
    }

    let cancelled = false;
    void fetch(`/api/ads/display?zone=${encodeURIComponent(zone)}`)
      .then((r) => r.json())
      .then((body: { ads?: ActiveAd[]; initial?: ActiveAd | null }) => {
        if (cancelled) return;
        const ads = body.ads || [];
        setPool(ads);
        setCurrent(body.initial || pickWeightedAd(ads));
      })
      .catch(() => {
        if (!cancelled) setCurrent(null);
      });
    return () => {
      cancelled = true;
    };
  }, [zone, isSubscriber]);

  useEffect(() => {
    if (pool.length <= 1) return;
    const id = window.setInterval(() => rotate(pool), ROTATE_MS);
    return () => window.clearInterval(id);
  }, [pool, rotate]);

  // An ad counts as seen only once at least half of it has been on screen for a full second. A page that is
  // loaded and never looked at (a crawler, a background tab, an ad far down the page) is not an impression.
  useEffect(() => {
    const id = current?.id;
    const el = boxRef.current;
    if (!id || !el) return;
    if (impressed.current.has(id)) return;

    const count = () => {
      if (impressed.current.has(id)) return;
      impressed.current.add(id);
      void track(id, 'view', zone);
    };
    if (typeof IntersectionObserver === 'undefined') {
      count();
      return;
    }
    let timer: number | undefined;
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries.some((e) => e.isIntersecting && e.intersectionRatio >= 0.5);
        if (visible && timer === undefined) {
          timer = window.setTimeout(() => {
            count();
            observer.disconnect();
          }, 1000);
        } else if (!visible && timer !== undefined) {
          window.clearTimeout(timer);
          timer = undefined;
        }
      },
      { threshold: [0, 0.5, 1] }
    );
    observer.observe(el);
    return () => {
      observer.disconnect();
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [current?.id, zone]);

  if (isSubscriber) return null;
  if (!current) return null;

  return (
    <div className={className} ref={boxRef}>
      <AdBanner
        ad={current}
        variant={variant}
        onClick={(id) => {
          void track(id, 'click', zone);
        }}
      />
    </div>
  );
}
