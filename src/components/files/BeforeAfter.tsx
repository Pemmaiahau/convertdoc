import { useEffect, useId, useRef, useState } from 'react';

export interface BeforeAfterProps {
  beforeUrl: string;
  afterBlob: Blob;
  beforeLabel: string;
  afterLabel: string;
  sliderLabel: string;
}

/**
 * Before/after comparison with a draggable divider. The "after" image is
 * clipped by the slider position. Keyboard accessible through the range
 * input (arrow keys), pointer-draggable on touch and mouse.
 */
export function BeforeAfter({ beforeUrl, afterBlob, beforeLabel, afterLabel, sliderLabel }: BeforeAfterProps) {
  const [pos, setPos] = useState(50);
  const [afterUrl, setAfterUrl] = useState<string>();
  const boxRef = useRef<HTMLDivElement>(null);
  const id = useId();

  useEffect(() => {
    const url = URL.createObjectURL(afterBlob);
    setAfterUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [afterBlob]);

  const updateFromPointer = (clientX: number) => {
    const box = boxRef.current;
    if (!box) return;
    const rect = box.getBoundingClientRect();
    const pct = ((clientX - rect.left) / rect.width) * 100;
    setPos(Math.max(0, Math.min(100, pct)));
  };

  return (
    <div className="flex flex-col gap-2" data-testid="before-after">
      <div
        ref={boxRef}
        className="checkerboard relative aspect-[4/3] w-full touch-none select-none overflow-hidden rounded-xl"
        onPointerDown={(e) => {
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
          updateFromPointer(e.clientX);
        }}
        onPointerMove={(e) => {
          if (e.buttons === 1) updateFromPointer(e.clientX);
        }}
      >
        <img src={beforeUrl} alt={beforeLabel} className="absolute inset-0 h-full w-full object-contain" draggable={false} />
        {afterUrl ? (
          <img
            src={afterUrl}
            alt={afterLabel}
            className="absolute inset-0 h-full w-full object-contain"
            style={{ clipPath: `inset(0 0 0 ${pos}%)` }}
            draggable={false}
          />
        ) : null}
        <div className="pointer-events-none absolute inset-y-0 w-0.5 bg-white shadow-[0_0_0_1px_rgba(0,0,0,.4)]" style={{ left: `${pos}%` }}>
          <div className="absolute top-1/2 left-1/2 flex h-9 w-9 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-white text-slate-800 shadow-pop">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="m9 6-6 6 6 6" />
              <path d="m15 6 6 6-6 6" />
            </svg>
          </div>
        </div>
        <span className="absolute left-2 top-2 rounded-md bg-black/60 px-1.5 py-0.5 text-xs text-white">{beforeLabel}</span>
        <span className="absolute right-2 top-2 rounded-md bg-black/60 px-1.5 py-0.5 text-xs text-white">{afterLabel}</span>
      </div>
      <label htmlFor={id} className="sr-only">
        {sliderLabel}
      </label>
      <input
        id={id}
        type="range"
        min={0}
        max={100}
        value={Math.round(pos)}
        onChange={(e) => setPos(Number(e.target.value))}
        className="h-11 w-full accent-[var(--color-primary)]"
      />
    </div>
  );
}
