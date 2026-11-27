'use client';

import { useCallback, useRef, useState } from 'react';

export interface FounderProfile {
  id: string;
  photo: string;
  eyebrow: string;
  overlay: string[];
  bio: string;
  headline: string;
  body: string;
  bodyEmphasis: string;
  signoff: string;
}

interface Props {
  people: FounderProfile[];
  kicker: string;
  swipeHint: string;
  prevLabel: string;
  nextLabel: string;
}

const SWIPE_THRESHOLD_PX = 50;

function Chevron({ direction }: { direction: 'left' | 'right' }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5" aria-hidden="true">
      <polyline points={direction === 'left' ? '15 18 9 12 15 6' : '9 18 15 12 9 6'} />
    </svg>
  );
}

/**
 * Gründer-Sektion als wischbares Karussell (Touch/Maus-Wischen, Pfeile,
 * Punkte, Pfeiltasten). Bild und Text wechseln gemeinsam.
 */
export function FounderCarousel({ people, kicker, swipeHint, prevLabel, nextLabel }: Props) {
  const [index, setIndex] = useState(0);
  const [dragX, setDragX] = useState(0);
  const start = useRef<{ x: number; y: number; id: number } | null>(null);
  const count = people.length;

  const go = useCallback(
    (next: number) => setIndex(((next % count) + count) % count),
    [count]
  );

  function onPointerDown(e: React.PointerEvent) {
    start.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
  }
  function onPointerMove(e: React.PointerEvent) {
    if (!start.current || start.current.id !== e.pointerId) return;
    const dx = e.clientX - start.current.x;
    const dy = e.clientY - start.current.y;
    // Nur horizontale Gesten übernehmen, vertikales Scrollen bleibt frei.
    if (Math.abs(dx) > Math.abs(dy)) setDragX(dx);
  }
  function onPointerEnd() {
    if (!start.current) return;
    if (dragX <= -SWIPE_THRESHOLD_PX) go(index + 1);
    else if (dragX >= SWIPE_THRESHOLD_PX) go(index - 1);
    start.current = null;
    setDragX(0);
  }

  return (
    <div
      role="region"
      aria-roledescription="Karussell"
      aria-label="Gründerteam"
      tabIndex={0}
      onKeyDown={e => {
        if (e.key === 'ArrowRight') go(index + 1);
        if (e.key === 'ArrowLeft') go(index - 1);
      }}
      className="outline-none"
    >
      <div
        className="touch-pan-y select-none overflow-hidden"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
        onPointerLeave={onPointerEnd}
      >
        <div
          className="flex"
          style={{
            transform: `translateX(calc(${-index * 100}% + ${dragX}px))`,
            transition: dragX === 0 ? 'transform 450ms cubic-bezier(0.22, 1, 0.36, 1)' : 'none'
          }}
        >
          {people.map((p, i) => (
            <article
              key={p.id}
              className="w-full flex-shrink-0"
              aria-roledescription="Folie"
              aria-label={`${i + 1} von ${count}: ${p.bio}`}
              aria-hidden={i !== index}
            >
              <div className="grid grid-cols-1 gap-10 md:grid-cols-12 md:gap-12">
                {/* Foto mit Forbes-Overlay */}
                <div className="md:col-span-7">
                  <div className="relative aspect-[4/5] overflow-hidden rounded-3xl bg-gradient-to-br from-slate-800 via-slate-700 to-slate-900 shadow-2xl ring-1 ring-white/10">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={p.photo}
                      alt={p.bio}
                      loading={i === 0 ? 'lazy' : 'eager'}
                      draggable={false}
                      className="absolute inset-0 h-full w-full object-cover"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-slate-950/95 via-slate-950/45 to-transparent" />
                    <div className="absolute inset-x-6 bottom-6 sm:inset-x-10 sm:bottom-10">
                      <div className="text-[10px] font-bold uppercase tracking-[0.4em] text-brand-300">
                        {p.eyebrow}
                      </div>
                      <h2 className="mt-3 text-5xl font-black uppercase leading-[0.85] tracking-tight text-white sm:text-7xl md:text-[5.5rem]">
                        {p.overlay.map(line => (
                          <span key={line} className="block">
                            {line}
                          </span>
                        ))}
                      </h2>
                      <div className="mt-5 max-w-[26ch] text-sm font-medium text-white/95 sm:text-base">
                        {p.bio}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Story */}
                <div className="md:col-span-5 md:self-center">
                  <div className="text-xs font-semibold uppercase tracking-[0.35em] text-brand-300">
                    {kicker}
                  </div>
                  <h3 className="mt-4 text-3xl font-bold leading-tight text-white sm:text-4xl">
                    {p.headline}
                  </h3>
                  <p className="mt-6 text-base leading-relaxed text-slate-300 sm:text-lg">{p.body}</p>
                  <p className="mt-4 text-base leading-relaxed text-white sm:text-lg">{p.bodyEmphasis}</p>
                  <div className="mt-8 flex items-center gap-3">
                    <div className="h-px w-10 bg-brand-400" />
                    <p className="text-sm font-medium tracking-wide text-brand-300">{p.signoff}</p>
                  </div>
                </div>
              </div>
            </article>
          ))}
        </div>
      </div>

      {/* Steuerung */}
      {count > 1 && (
        <div className="mt-10 flex items-center justify-center gap-5">
          <button
            type="button"
            onClick={() => go(index - 1)}
            aria-label={prevLabel}
            className="flex h-10 w-10 items-center justify-center rounded-full bg-white/10 text-white ring-1 ring-white/20 transition hover:bg-white/20"
          >
            <Chevron direction="left" />
          </button>
          <div className="flex items-center gap-2" role="tablist" aria-label="Person wählen">
            {people.map((p, i) => (
              <button
                key={p.id}
                type="button"
                role="tab"
                aria-selected={i === index}
                aria-label={p.bio}
                onClick={() => go(i)}
                className={`h-2 rounded-full transition-all ${
                  i === index ? 'w-8 bg-brand-400' : 'w-2 bg-white/30 hover:bg-white/50'
                }`}
              />
            ))}
          </div>
          <button
            type="button"
            onClick={() => go(index + 1)}
            aria-label={nextLabel}
            className="flex h-10 w-10 items-center justify-center rounded-full bg-white/10 text-white ring-1 ring-white/20 transition hover:bg-white/20"
          >
            <Chevron direction="right" />
          </button>
        </div>
      )}
      <p className="mt-3 text-center text-xs text-slate-400 md:hidden">{swipeHint}</p>
    </div>
  );
}
