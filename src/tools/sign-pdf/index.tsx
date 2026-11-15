import { useEffect, useRef, useState } from 'react';
import { transfer } from 'comlink';
import type { OptionsPanelProps, ProcessContext, ProcessOutput, QueueItem, ToolEngine, ToolModule } from '@/tools/types';
import { Button, IconButton } from '@/components/ui/Button';
import { Slider } from '@/components/ui/Field';
import { interpolate } from '@/i18n';
import { disposePdfWorkers, getPdfWorker, pdfInfo } from '@/lib/pdf/engine';
import { openPdf, renderPage } from '@/lib/pdf/pdfjs';
import type { StampPlacement } from '@/lib/pdf/types';
import { throwIfAborted } from '@/lib/workers/create';
import { pdfOutput } from '../_shared/pdf-common';
import { extrasStrings } from '../_shared/extras-strings';
import { SignaturePad, type Signature } from './SignaturePad';

export interface SignOptions {
  /** Placements per queue item id. */
  placements: Record<string, StampPlacement[]>;
}

/** The signature image itself stays in memory (or the opt-in saved copy). */
let current: Signature | null = null;

async function dataUrlBytes(url: string): Promise<ArrayBuffer> {
  return (await fetch(url)).arrayBuffer();
}

export const signEngine: ToolEngine<SignOptions> = {
  id: 'sign-pdf',
  defaultOptions: { placements: {} },
  async process(item: QueueItem, options: SignOptions, ctx: ProcessContext): Promise<ProcessOutput> {
    if (!current) throw new Error('Create a signature first.');
    const placements = options.placements?.[item.id] ?? [];
    if (!placements.length) throw new Error('Add the signature to at least one page.');
    const bytes = await item.file.arrayBuffer();
    const png = await dataUrlBytes(current.dataUrl);
    ctx.onProgress(30);
    const out = await getPdfWorker().stampImage(transfer(bytes, [bytes]), transfer({ bytes: png, kind: 'png' as const }, [png]), placements);
    throwIfAborted(ctx.signal);
    ctx.onProgress(100);
    return pdfOutput(item, out, `${placements.length} signature${placements.length === 1 ? '' : 's'}`, '-signed');
  },
  dispose: disposePdfWorkers,
};

function PagePlacer({ file, pages, sig, placements, onChange, s }: { file: File; pages: number; sig: Signature; placements: StampPlacement[]; onChange: (p: StampPlacement[]) => void; s: ReturnType<typeof extrasStrings> }) {
  const [page, setPage] = useState(1);
  const [img, setImg] = useState<{ url: string; w: number; h: number }>();
  const [selected, setSelected] = useState<number | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ index: number; dx: number; dy: number } | null>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      const doc = await openPdf(file);
      const r = await renderPage(doc, page, 1.2);
      if (!alive) return;
      setImg({ url: r.canvas.toDataURL('image/jpeg', 0.8), w: r.width, h: r.height });
    })().catch(() => {});
    return () => {
      alive = false;
    };
  }, [file, page]);

  const onPage = placements.map((p, i) => ({ p, i })).filter(({ p }) => p.page === page);
  const ratio = sig.height / sig.width;
  const pageRatio = img ? img.h / img.w : 1.414;

  const add = () => {
    const width = 0.3;
    const next = [...placements, { page, x: 0.6, y: Math.min(0.85, 0.8 - width * ratio / pageRatio + 0.1), width }];
    onChange(next);
    setSelected(next.length - 1);
  };

  const move = (clientX: number, clientY: number) => {
    const d = drag.current;
    const box = boxRef.current;
    if (!d || !box) return;
    const r = box.getBoundingClientRect();
    const p = placements[d.index]!;
    const hFrac = (p.width * ratio) / pageRatio;
    const x = Math.max(0, Math.min(1 - p.width, (clientX - r.left) / r.width - d.dx));
    const y = Math.max(0, Math.min(1 - hFrac, (clientY - r.top) / r.height - d.dy));
    onChange(placements.map((q, i) => (i === d.index ? { ...q, x, y } : q)));
  };

  const sel = selected != null ? placements[selected] : undefined;
  return (
    <div className="flex flex-col gap-3" data-testid="sign-placer">
      <div className="flex items-center justify-between gap-2">
        <IconButton icon="chevron-left" label={s.sigPrev} disabled={page <= 1} onClick={() => setPage((p) => p - 1)} variant="outline" />
        <span className="text-sm" data-testid="sign-page">
          {s.sigPage} {page} / {pages}
        </span>
        <IconButton icon="chevron-right" label={s.sigNext} disabled={page >= pages} onClick={() => setPage((p) => p + 1)} variant="outline" />
      </div>
      <div
        ref={boxRef}
        className="relative w-full touch-none select-none overflow-hidden rounded-xl border border-border bg-white shadow-card"
        style={{ aspectRatio: img ? `${img.w} / ${img.h}` : '1 / 1.414' }}
        onPointerMove={(e) => move(e.clientX, e.clientY)}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
      >
        {img ? <img src={img.url} alt="" className="pointer-events-none absolute inset-0 h-full w-full" draggable={false} /> : null}
        {onPage.map(({ p, i }) => (
          <img
            key={i}
            src={sig.dataUrl}
            alt={s.sigCreate}
            draggable={false}
            data-testid="sign-placement"
            className={`absolute cursor-move ${selected === i ? 'outline outline-2 outline-primary' : 'outline-dashed outline-1 outline-primary/60'}`}
            style={{ left: `${p.x * 100}%`, top: `${p.y * 100}%`, width: `${p.width * 100}%` }}
            onPointerDown={(e) => {
              e.stopPropagation();
              (e.currentTarget.parentElement as HTMLElement).setPointerCapture(e.pointerId);
              const r = boxRef.current!.getBoundingClientRect();
              drag.current = { index: i, dx: (e.clientX - r.left) / r.width - p.x, dy: (e.clientY - r.top) / r.height - p.y };
              setSelected(i);
            }}
          />
        ))}
      </div>
      <p className="text-xs text-fg-subtle">{s.sigHint}</p>
      <div className="flex flex-wrap items-center gap-2">
        <Button icon="plus" onClick={add} data-testid="sign-add">
          {s.sigAdd}
        </Button>
        <span className="text-xs text-fg-muted" data-testid="sign-count">
          {interpolate(s.sigPlacements, { count: placements.length })}
        </span>
      </div>
      {sel && selected != null ? (
        <div className="flex items-end gap-2">
          <Slider
            label={s.sigSize}
            value={Math.round(sel.width * 100)}
            min={5}
            max={80}
            onChange={(v) => onChange(placements.map((q, i) => (i === selected ? { ...q, width: v / 100, x: Math.min(q.x, 1 - v / 100) } : q)))}
            format={(v) => `${v}%`}
            className="flex-1"
          />
          <Button
            variant="ghost"
            icon="trash"
            onClick={() => {
              onChange(placements.filter((_, i) => i !== selected));
              setSelected(null);
            }}
          >
            {s.sigRemove}
          </Button>
        </div>
      ) : null}
    </div>
  );
}

function Panel({ options, onChange, items, locale }: OptionsPanelProps<SignOptions>) {
  const s = extrasStrings(locale);
  const [sig, setSig] = useState<Signature | null>(current);
  const [pages, setPages] = useState(0);
  const item = items[0];
  useEffect(() => {
    if (!item) return;
    pdfInfo(item.file)
      .then((i) => setPages(i.pages))
      .catch(() => setPages(0));
  }, [item]);
  const placements = item ? (options.placements?.[item.id] ?? []) : [];
  return (
    <div className="flex flex-col gap-4">
      <SignaturePad
        value={sig}
        onChange={(v) => {
          current = v;
          setSig(v);
        }}
        s={s}
      />
      {item && pages && sig ? (
        <PagePlacer file={item.file} pages={pages} sig={sig} placements={placements} onChange={(p) => onChange({ placements: { ...(options.placements ?? {}), [item.id]: p } })} s={s} />
      ) : (
        <p className="text-xs text-fg-subtle">{s.sigNone}</p>
      )}
      <p className="text-xs text-fg-subtle">{s.sigLegal}</p>
    </div>
  );
}

const module: ToolModule<SignOptions> = { engine: signEngine, OptionsPanel: Panel };
export default module;
