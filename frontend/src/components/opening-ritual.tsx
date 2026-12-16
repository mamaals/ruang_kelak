'use client';

import { useEffect, useRef, useState } from 'react';
import { formatCapsuleDate } from '@/lib/capsules';

export function OpeningRitual({ title, unlockedAt, onOpen }: {
  title: string; unlockedAt: string | null; onOpen: () => void;
}) {
  const [opening, setOpening] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  function reveal(skip: boolean) {
    clearTimeout(timer.current);
    if (skip || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      onOpen();
      return;
    }
    setOpening(true);
    timer.current = setTimeout(onOpen, 320);
  }

  return <section className="opening-ritual" data-opening={opening} aria-labelledby="opening-title">
    <p className="eyebrow">A story ready to open</p>
    <h1 id="opening-title">{title}</h1>
    {unlockedAt && <p>Opened {formatCapsuleDate(unlockedAt)}</p>}
    <div className="opening-ritual-actions">
      <button className="button" type="button" onClick={() => reveal(false)} disabled={opening}>Open capsule</button>
      <button className="text-action" type="button" onClick={() => reveal(true)}>Skip animation</button>
    </div>
  </section>;
}
