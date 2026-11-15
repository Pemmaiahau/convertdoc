import { useEffect, useState } from 'react';
import { clsx } from 'clsx';
import { interpolate } from '@/i18n';
import { openPdf, renderThumbnail } from '@/lib/pdf/pdfjs';
import type { OrganisePage } from '@/lib/pdf/types';
import { Button, IconButton } from '../ui/Button';
import type { PdfStrings } from '@/tools/_shared/pdf-strings';

const thumbCache = new WeakMap<File, Map<number, string>>();

async function thumbsFor(file: File, pages: number, onOne: (n: number, url: string) => void) {
  let cache = thumbCache.get(file);
  if (!cache) {
    cache = new Map();
    thumbCache.set(file, cache);
  }
  const doc = await openPdf(file);
  for (let n = 1; n <= pages; n++) {
    let url = cache.get(n);
    if (!url) {
      url = await renderThumbnail(doc, n, 140);
      cache.set(n, url);
    }
    onOne(n, url);
  }
}

export interface SelectGridProps {
  file: File;
  pageCount: number;
  selected: number[];
  onChange: (pages: number[]) => void;
  s: PdfStrings;
}

/** Thumbnail grid with click-to-select pages (1-based). */
export function SelectGrid({ file, pageCount, selected, onChange, s }: SelectGridProps) {
  const [thumbs, setThumbs] = useState<Record<number, string>>({});
  useEffect(() => {
    let alive = true;
    setThumbs({});
    thumbsFor(file, pageCount, (n, url) => {
      if (alive) setThumbs((t) => ({ ...t, [n]: url }));
    }).catch(() => {});
    return () => {
      alive = false;
    };
  }, [file, pageCount]);
  const set = new Set(selected);
  const toggle = (n: number) => {
    const next = new Set(set);
    if (next.has(n)) next.delete(n);
    else next.add(n);
    onChange([...next].sort((a, b) => a - b));
  };
  return (
    <div className="flex flex-col gap-2" data-testid="page-grid">
      <div className="flex items-center justify-between text-xs text-fg-muted">
        <span>{interpolate(s.selected, { count: selected.length })}</span>
        <span className="flex gap-1">
          <Button size="sm" variant="ghost" onClick={() => onChange(Array.from({ length: pageCount }, (_, i) => i + 1))}>
            {s.selectAll}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => onChange([])}>
            {s.selectNone}
          </Button>
        </span>
      </div>
      <ul className="grid max-h-80 grid-cols-3 gap-2 overflow-auto rounded-xl bg-surface-2 p-2 sm:grid-cols-4">
        {Array.from({ length: pageCount }, (_, i) => i + 1).map((n) => (
          <li key={n}>
            <button
              type="button"
              aria-pressed={set.has(n)}
              onClick={() => toggle(n)}
              className={clsx('flex w-full flex-col items-center gap-1 rounded-lg border-2 p-1 text-xs', set.has(n) ? 'border-primary bg-primary-soft' : 'border-transparent bg-surface')}
              data-testid="page-thumb"
              data-page={n}
            >
              {thumbs[n] ? <img src={thumbs[n]} alt="" className="h-20 w-auto max-w-full rounded shadow-card" /> : <span className="flex h-20 w-14 items-center justify-center rounded bg-surface-3 text-fg-subtle">…</span>}
              <span>{n}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export interface OrganiseGridProps {
  file: File;
  pageCount: number;
  value: OrganisePage[];
  onChange: (pages: OrganisePage[]) => void;
  s: PdfStrings;
}

/** Page manager: reorder, rotate, delete, duplicate, insert blank. */
export function OrganiseGrid({ file, pageCount, value, onChange, s }: OrganiseGridProps) {
  const [thumbs, setThumbs] = useState<Record<number, string>>({});
  useEffect(() => {
    let alive = true;
    setThumbs({});
    thumbsFor(file, pageCount, (n, url) => {
      if (alive) setThumbs((t) => ({ ...t, [n]: url }));
    }).catch(() => {});
    return () => {
      alive = false;
    };
  }, [file, pageCount]);

  const update = (i: number, patch: Partial<OrganisePage>) => onChange(value.map((p, j) => (j === i ? { ...p, ...patch } : p)));
  const move = (from: number, to: number) => {
    if (to < 0 || to >= value.length) return;
    const next = [...value];
    const [m] = next.splice(from, 1);
    next.splice(to, 0, m!);
    onChange(next);
  };
  const remove = (i: number) => onChange(value.filter((_, j) => j !== i));
  const duplicate = (i: number) => onChange([...value.slice(0, i + 1), { ...value[i]! }, ...value.slice(i + 1)]);
  const insertBlank = (i: number) => onChange([...value.slice(0, i + 1), { src: 'blank', rotate: 0 }, ...value.slice(i + 1)]);

  return (
    <div className="flex flex-col gap-2" data-testid="organise-grid">
      <div className="flex items-center justify-between text-xs text-fg-muted">
        <span>{interpolate(s.pageCount, { count: value.length })}</span>
        <Button size="sm" variant="ghost" onClick={() => onChange(Array.from({ length: pageCount }, (_, i) => ({ src: i, rotate: 0 })))}>
          {s.restore}
        </Button>
      </div>
      <ol className="grid max-h-[28rem] grid-cols-2 gap-2 overflow-auto rounded-xl bg-surface-2 p-2 sm:grid-cols-3">
        {value.map((p, i) => (
          <li
            key={`${i}-${p.src}`}
            className="flex flex-col items-center gap-1 rounded-lg bg-surface p-1 text-xs"
            data-testid="organise-page"
            data-src={p.src}
            data-rotate={p.rotate}
            draggable
            onDragStart={(e) => e.dataTransfer.setData('text/plain', String(i))}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              const from = Number(e.dataTransfer.getData('text/plain'));
              if (Number.isInteger(from) && from !== i) move(from, i);
            }}
          >
            <div className="flex h-24 items-center justify-center">
              {p.src === 'blank' ? (
                <span className="flex h-20 w-14 items-center justify-center rounded border border-dashed border-border-strong text-fg-subtle">{s.blankPage}</span>
              ) : thumbs[p.src + 1] ? (
                <img src={thumbs[p.src + 1]} alt="" className="h-20 w-auto max-w-full rounded shadow-card transition-transform" style={{ transform: `rotate(${p.rotate}deg)` }} />
              ) : (
                <span className="flex h-20 w-14 items-center justify-center rounded bg-surface-3 text-fg-subtle">…</span>
              )}
            </div>
            <span className="font-medium">{i + 1}{p.src !== 'blank' ? <span className="text-fg-subtle"> · {interpolate(s.pageN, { n: p.src + 1 })}</span> : null}</span>
            <div className="flex flex-wrap justify-center">
              <IconButton icon="chevron-left" label={s.movePrev} className="h-9 w-9" size={16} disabled={i === 0} onClick={() => move(i, i - 1)} />
              <IconButton icon="chevron-right" label={s.moveNext} className="h-9 w-9" size={16} disabled={i === value.length - 1} onClick={() => move(i, i + 1)} />
              <IconButton icon="rotate" label={s.rotatePage} className="h-9 w-9" size={16} onClick={() => update(i, { rotate: (p.rotate + 90) % 360 })} data-testid="page-rotate" />
              <IconButton icon="plus" label={s.duplicatePage} className="h-9 w-9" size={16} onClick={() => duplicate(i)} data-testid="page-duplicate" />
              <IconButton icon="file" label={s.insertBlank} className="h-9 w-9" size={16} onClick={() => insertBlank(i)} data-testid="page-blank" />
              <IconButton icon="trash" label={s.deletePage} className="h-9 w-9" size={16} onClick={() => remove(i)} data-testid="page-delete" />
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}
