import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { clsx } from 'clsx';
import { Button, IconButton } from '@/components/ui/Button';
import { Input, Select } from '@/components/ui/Field';
import { interpolate } from '@/i18n';
import { openPdf, renderPage } from '@/lib/pdf/pdfjs';
import { BASELINE, LINE_HEIGHT, type EditElement, type EditRect, type TextElement } from '@/lib/pdf/edit-types';
import { addUploadedFont, allFonts, fontChoice, loadFace, textWidth } from './fonts';
import { detectLines, sampleColors, type TextLine } from './text-detect';
import type { EditorStrings } from './strings';

type Mode = 'select' | 'editText' | 'addText' | 'whiteout' | 'highlight' | 'check' | 'cross';

const MODES: { mode: Mode; hint: keyof EditorStrings }[] = [
  { mode: 'select', hint: 'hintSelect' },
  { mode: 'editText', hint: 'hintEdit' },
  { mode: 'addText', hint: 'hintAdd' },
  { mode: 'whiteout', hint: 'hintBox' },
  { mode: 'highlight', hint: 'hintBox' },
  { mode: 'check', hint: 'hintMark' },
  { mode: 'cross', hint: 'hintMark' },
];

const ZOOMS = [0.5, 0.75, 1, 1.5, 2, 3];

interface PageView {
  page: number;
  /** Size in points. */
  width: number;
  height: number;
  url: string;
  canvas: HTMLCanvasElement;
  scale: number;
  lines: TextLine[];
}

type Drag =
  | { kind: 'move'; id: string; dx: number; dy: number }
  | { kind: 'resize'; id: string }
  | { kind: 'draw'; id: string; x: number; y: number };

const newId = () => Math.random().toString(36).slice(2, 10);

function bounds(el: EditElement): EditRect {
  if (el.type !== 'text') return el;
  const lines = el.text.split('\n');
  const width = Math.max(el.size, ...lines.map((l) => textWidth(l, el.font, el.size, el.bold, el.italic)));
  return { x: el.x, y: el.y, width, height: el.size * LINE_HEIGHT * lines.length };
}

const inside = (a: EditRect, b: EditRect) => {
  const cx = b.x + b.width / 2;
  const cy = b.y + b.height / 2;
  return cx >= a.x && cx <= a.x + a.width && cy >= a.y && cy <= a.y + a.height;
};

function Shape({ el }: { el: EditElement }) {
  switch (el.type) {
    case 'text':
      return (
        <>
          {el.text.split('\n').map((line, i) => (
            <text
              key={i}
              x={el.x}
              y={el.y + el.size * (BASELINE + i * LINE_HEIGHT)}
              fontFamily={fontChoice(el.font).css}
              fontSize={el.size}
              fontWeight={el.bold ? 700 : 400}
              fontStyle={el.italic ? 'italic' : 'normal'}
              fill={el.color}
              style={{ whiteSpace: 'pre' }}
            >
              {line}
            </text>
          ))}
        </>
      );
    case 'whiteout':
      return <rect x={el.x} y={el.y} width={el.width} height={el.height} fill={el.color} />;
    case 'highlight':
      return <rect x={el.x} y={el.y} width={el.width} height={el.height} fill={el.color} style={{ mixBlendMode: 'multiply' }} />;
    case 'image':
      return <image href={el.dataUrl} x={el.x} y={el.y} width={el.width} height={el.height} preserveAspectRatio="none" />;
    default: {
      const at = (px: number, py: number) => `${el.x + px * el.width} ${el.y + (1 - py) * el.height}`;
      const d = el.type === 'check' ? `M${at(0.1, 0.5)} L${at(0.4, 0.18)} L${at(0.9, 0.82)}` : `M${at(0.15, 0.15)} L${at(0.85, 0.85)} M${at(0.15, 0.85)} L${at(0.85, 0.15)}`;
      return <path d={d} fill="none" stroke={el.color} strokeWidth={Math.min(el.width, el.height) * 0.12} strokeLinecap="round" />;
    }
  }
}

/** Decode any browser-readable image to a PNG or JPEG data URL pdf-lib can embed. */
async function readImage(file: File): Promise<{ dataUrl: string; width: number; height: number }> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 2400 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const dataUrl = canvas.toDataURL(file.type === 'image/jpeg' ? 'image/jpeg' : 'image/png', 0.92);
  return { dataUrl, width: canvas.width, height: canvas.height };
}

export function Editor({ file, elements, onChange, s }: { file: File; elements: EditElement[]; onChange: (next: EditElement[]) => void; s: EditorStrings }) {
  const [pages, setPages] = useState(0);
  const [page, setPage] = useState(1);
  const [view, setView] = useState<PageView>();
  const [error, setError] = useState('');
  const [zoom, setZoom] = useState(1);
  const [fit, setFit] = useState(600);
  const [mode, setMode] = useState<Mode>('editText');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [els, setEls] = useState(elements);
  const [, setFontTick] = useState(0);
  const [style, setStyle] = useState({ font: 'helvetica', size: 12, color: '#000000', bold: false, italic: false });

  const history = useRef<{ past: EditElement[][]; future: EditElement[][] }>({ past: [], future: [] });
  const latest = useRef(els);
  const drag = useRef<Drag | null>(null);
  /** State before a gesture or typing burst, pushed to history once it changes. */
  const pending = useRef<EditElement[] | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const focusText = useRef(false);

  /** Apply a change without recording history. */
  const apply = (next: EditElement[]) => {
    latest.current = next;
    setEls(next);
    onChange(next);
  };
  const record = (before: EditElement[]) => {
    history.current.past = [...history.current.past.slice(-99), before];
    history.current.future = [];
  };
  const commit = (next: EditElement[]) => {
    record(latest.current);
    pending.current = null;
    apply(next);
  };
  /** Change that belongs to the current burst (typing, dragging). */
  const amend = (next: EditElement[]) => {
    if (pending.current) {
      record(pending.current);
      pending.current = null;
    }
    apply(next);
  };
  const begin = () => {
    pending.current = latest.current;
  };

  const step = (from: 'past' | 'future') => {
    const h = history.current;
    const next = h[from].pop();
    if (!next) return;
    h[from === 'past' ? 'future' : 'past'].push(latest.current);
    pending.current = null;
    apply(next);
    setSelectedId(null);
  };

  const selected = els.find((e) => e.id === selectedId);

  useEffect(() => {
    let alive = true;
    openPdf(file)
      .then((doc) => alive && setPages(doc.numPages))
      .catch((e) => alive && setError(e instanceof Error ? e.message : String(e)));
    return () => {
      alive = false;
    };
  }, [file]);

  useEffect(() => {
    let alive = true;
    setView(undefined);
    (async () => {
      const doc = await openPdf(file);
      const proxy = await doc.getPage(page);
      const size = proxy.getViewport({ scale: 1 });
      const scale = Math.min(2.5, 1800 / size.width);
      const rendered = await renderPage(doc, page, scale, 8_000_000);
      const lines = await detectLines(await doc.getPage(page));
      if (!alive) return;
      setView({ page, width: size.width, height: size.height, url: rendered.canvas.toDataURL('image/png'), canvas: rendered.canvas, scale: rendered.width / size.width, lines });
    })().catch((e) => alive && setError(e instanceof Error ? e.message : String(e)));
    return () => {
      alive = false;
    };
  }, [file, page]);

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const update = () => setFit(Math.max(240, Math.min(900, el.clientWidth - 16)));
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Load the fonts in use, then repaint so widths are measured correctly.
  const faces = els.map((e) => (e.type === 'text' ? `${e.font}|${e.bold}|${e.italic}` : '')).join();
  useEffect(() => {
    const wanted = latest.current.filter((e): e is TextElement => e.type === 'text');
    Promise.all(wanted.map((e) => loadFace(e.font, e.bold, e.italic)))
      .then(() => setFontTick((n) => n + 1))
      .catch(() => {});
  }, [faces]);

  useEffect(() => {
    if (focusText.current && textarea.current) {
      focusText.current = false;
      textarea.current.focus();
      textarea.current.select();
    }
  }, [selectedId]);

  const displayWidth = fit * zoom;
  const px = view ? displayWidth / view.width : 1;

  const point = (e: ReactPointerEvent) => {
    const r = svg.current!.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * view!.width, y: ((e.clientY - r.top) / r.height) * view!.height };
  };

  const onPage = els.filter((e) => e.page === view?.page);
  const replaced = onPage.flatMap((e) => (e.type === 'text' && e.replaces ? [e] : []));

  const addElement = (el: EditElement) => {
    commit([...latest.current, el]);
    setSelectedId(el.id);
  };

  const editLine = (line: TextLine) => {
    if (!view) return;
    const sampled = sampleColors(view.canvas, line.rect, view.scale);
    const el: TextElement = {
      id: newId(),
      type: 'text',
      page: view.page,
      x: line.rect.x,
      y: line.baseline - line.size * BASELINE,
      text: line.text,
      font: line.font,
      size: Math.round(line.size * 10) / 10,
      color: sampled.color,
      bold: line.bold,
      italic: line.italic,
      replaces: { rect: line.rect, background: sampled.background, original: line.text },
    };
    focusText.current = true;
    addElement(el);
    setMode('select');
  };

  const pageDown = (e: ReactPointerEvent) => {
    if (!view || e.button !== 0) return;
    const p = point(e);
    const base = { id: newId(), page: view.page };
    if (mode === 'addText') {
      e.preventDefault();
      focusText.current = true;
      addElement({ ...base, ...style, type: 'text', x: p.x, y: p.y - style.size * 0.6, text: '' });
      setMode('select');
    } else if (mode === 'check' || mode === 'cross') {
      const size = 14;
      addElement({ ...base, type: mode, x: p.x - size / 2, y: p.y - size / 2, width: size, height: size, color: '#000000' });
    } else if (mode === 'whiteout' || mode === 'highlight') {
      e.preventDefault();
      svg.current!.setPointerCapture(e.pointerId);
      begin();
      amend([...latest.current, { ...base, type: mode, x: p.x, y: p.y, width: 0, height: 0, color: mode === 'whiteout' ? '#ffffff' : '#ffe94a' }]);
      drag.current = { kind: 'draw', id: base.id, x: p.x, y: p.y };
      setSelectedId(base.id);
    } else setSelectedId(null);
  };

  const startDrag = (e: ReactPointerEvent, el: EditElement, kind: 'move' | 'resize') => {
    e.stopPropagation();
    e.preventDefault();
    svg.current!.setPointerCapture(e.pointerId);
    const p = point(e);
    begin();
    drag.current = kind === 'move' ? { kind, id: el.id, dx: p.x - el.x, dy: p.y - el.y } : { kind, id: el.id };
    setSelectedId(el.id);
  };

  const pointerMove = (e: ReactPointerEvent) => {
    const d = drag.current;
    if (!d || !view) return;
    const p = point(e);
    amend(
      latest.current.map((el) => {
        if (el.id !== d.id) return el;
        if (d.kind === 'move') return { ...el, x: p.x - d.dx, y: p.y - d.dy };
        if (el.type === 'text') return el;
        if (d.kind === 'draw') return { ...el, x: Math.min(d.x, p.x), y: Math.min(d.y, p.y), width: Math.abs(p.x - d.x), height: Math.abs(p.y - d.y) };
        const width = Math.max(4, p.x - el.x);
        // Pictures and marks keep their shape; boxes resize freely.
        const height = el.type === 'whiteout' || el.type === 'highlight' ? Math.max(4, p.y - el.y) : (width * el.height) / el.width;
        return { ...el, width, height };
      }),
    );
  };

  const pointerUp = () => {
    const d = drag.current;
    drag.current = null;
    if (d?.kind !== 'draw') return;
    const el = latest.current.find((x) => x.id === d.id);
    if (el && el.type !== 'text' && (el.width < 3 || el.height < 3)) {
      history.current.past.pop();
      apply(latest.current.filter((x) => x.id !== d.id));
      setSelectedId(null);
    }
  };

  const patch = (changes: Record<string, unknown>, burst = false) => {
    const next = latest.current.map((el) => (el.id === selectedId ? ({ ...el, ...changes } as EditElement) : el));
    if (burst) amend(next);
    else commit(next);
  };

  const remove = () => {
    commit(latest.current.filter((e) => e.id !== selectedId));
    setSelectedId(null);
  };

  const duplicate = () => {
    if (!selected) return;
    const copy = { ...selected, id: newId(), x: selected.x + 12, y: selected.y + 12 } as EditElement;
    if (copy.type === 'text') delete copy.replaces;
    addElement(copy);
  };

  const onKeyDown = (e: ReactKeyboardEvent) => {
    if ((e.target as HTMLElement).closest('textarea, input, select')) return;
    const key = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && (key === 'z' || key === 'y')) {
      e.preventDefault();
      step(key === 'y' || e.shiftKey ? 'future' : 'past');
      return;
    }
    if (!selected) return;
    const nudge = e.shiftKey ? 10 : 1;
    const moves: Record<string, [number, number]> = { arrowleft: [-nudge, 0], arrowright: [nudge, 0], arrowup: [0, -nudge], arrowdown: [0, nudge] };
    if (key === 'delete' || key === 'backspace') {
      e.preventDefault();
      remove();
    } else if (moves[key]) {
      e.preventDefault();
      patch({ x: selected.x + moves[key][0], y: selected.y + moves[key][1] });
    } else if (key === 'escape') setSelectedId(null);
  };

  const addImage = async (picked: File) => {
    if (!view) return;
    try {
      const img = await readImage(picked);
      const width = Math.min(view.width * 0.4, img.width);
      const height = (width * img.height) / img.width;
      addElement({ id: newId(), page: view.page, type: 'image', dataUrl: img.dataUrl, x: (view.width - width) / 2, y: (view.height - height) / 2, width, height });
      setMode('select');
    } catch {
      setError('This image could not be read.');
    }
  };

  const selectedText = selected?.type === 'text' ? selected : undefined;
  const current = selectedText ?? style;
  /** Style controls edit the selection and set the default for new text. */
  const restyle = (changes: Partial<typeof style>) => {
    setStyle((v) => ({ ...v, ...changes }));
    if (selectedText) patch(changes);
  };

  const uploadFont = async (picked: File) => {
    try {
      restyle({ font: await addUploadedFont(picked) });
      setError('');
    } catch {
      setError(s.fontError);
    }
  };

  const hint = MODES.find((m) => m.mode === mode)!.hint;
  const zoomStep = (dir: 1 | -1) => setZoom((z) => ZOOMS[Math.max(0, Math.min(ZOOMS.length - 1, ZOOMS.indexOf(z) + dir))]!);

  return (
    <div className="flex flex-col gap-3" data-testid="pdf-editor" onKeyDown={onKeyDown}>
      <div role="toolbar" aria-label={s.tools} className="flex flex-wrap items-center gap-1">
        {MODES.map((m) => (
          <Button
            key={m.mode}
            size="sm"
            variant={mode === m.mode ? 'primary' : 'secondary'}
            aria-pressed={mode === m.mode}
            onClick={() => {
              setMode(m.mode);
              if (m.mode !== 'select') setSelectedId(null);
            }}
            data-testid={`mode-${m.mode}`}
          >
            {s[m.mode]}
          </Button>
        ))}
        <label className="inline-flex h-9 cursor-pointer items-center rounded-xl bg-surface-2 px-3 text-sm font-medium focus-within:outline focus-within:outline-2 focus-within:outline-primary hover:bg-surface-3">
          {s.image}
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="sr-only"
            data-testid="add-image"
            onChange={(e) => {
              const picked = e.target.files?.[0];
              if (picked) void addImage(picked);
              e.target.value = '';
            }}
          />
        </label>
        <span className="ml-auto flex items-center">
          <IconButton icon="undo" label={s.undo} onClick={() => step('past')} disabled={!history.current.past.length} data-testid="undo" />
          <IconButton icon="redo" label={s.redo} onClick={() => step('future')} disabled={!history.current.future.length} data-testid="redo" />
        </span>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <span className="flex items-center gap-1">
          <IconButton
            icon="chevron-left"
            label={s.prev}
            variant="outline"
            disabled={page <= 1}
            onClick={() => {
              setPage((p) => p - 1);
              setSelectedId(null);
            }}
          />
          <span data-testid="editor-page">
            {s.page} {page} / {pages || '…'}
          </span>
          <IconButton
            icon="chevron-right"
            label={s.next}
            variant="outline"
            disabled={page >= pages}
            onClick={() => {
              setPage((p) => p + 1);
              setSelectedId(null);
            }}
          />
        </span>
        <span className="text-xs text-fg-muted" data-testid="edit-count">
          {interpolate(s.edits, { count: els.length })}
        </span>
        <span className="flex items-center gap-1">
          <Button size="sm" variant="outline" onClick={() => zoomStep(-1)} disabled={zoom <= ZOOMS[0]!} aria-label={s.zoomOut}>
            −
          </Button>
          <span className="w-12 text-center tabular-nums">{Math.round(zoom * 100)}%</span>
          <Button size="sm" variant="outline" onClick={() => zoomStep(1)} disabled={zoom >= ZOOMS[ZOOMS.length - 1]!} aria-label={s.zoomIn}>
            +
          </Button>
        </span>
      </div>

      <p className="text-xs text-fg-subtle">{mode === 'editText' && view && !view.lines.length ? s.noText : s[hint]}</p>
      {error ? (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-[1fr_16rem] lg:items-start">
        <div ref={scroller} className="max-h-[75vh] min-w-0 overflow-auto rounded-xl border border-border bg-surface-2 p-2" tabIndex={0} aria-label={`${s.page} ${page}`}>
          {view ? (
            <svg
              ref={svg}
              width={displayWidth}
              height={(displayWidth * view.height) / view.width}
              viewBox={`0 0 ${view.width} ${view.height}`}
              className={clsx('mx-auto block select-none bg-white shadow-card', mode !== 'select' && mode !== 'editText' && 'cursor-crosshair', (mode === 'whiteout' || mode === 'highlight') && 'touch-none')}
              data-testid="editor-page-view"
              onPointerDown={pageDown}
              onPointerMove={pointerMove}
              onPointerUp={pointerUp}
              onPointerCancel={pointerUp}
            >
              <image href={view.url} x={0} y={0} width={view.width} height={view.height} />
              {replaced.map((e) => (
                <rect key={`bg-${e.id}`} {...e.replaces!.rect} fill={e.replaces!.background} />
              ))}
              {onPage.map((el) => {
                const b = bounds(el);
                const active = el.id === selectedId;
                const grabbable = mode === 'select' || mode === 'editText';
                return (
                  <g key={el.id} data-testid="edit-element" data-type={el.type}>
                    <Shape el={el} />
                    <rect
                      x={b.x}
                      y={b.y}
                      width={b.width}
                      height={b.height}
                      fill="transparent"
                      stroke={active ? '#2563eb' : 'none'}
                      strokeWidth={1.5 / px}
                      strokeDasharray={`${4 / px}`}
                      pointerEvents={grabbable ? 'all' : 'none'}
                      className={grabbable ? 'cursor-move touch-none' : undefined}
                      onPointerDown={(e) => grabbable && startDrag(e, el, 'move')}
                      onDoubleClick={() => el.type === 'text' && textarea.current?.focus()}
                    />
                    {active && el.type !== 'text' ? (
                      <circle cx={b.x + b.width} cy={b.y + b.height} r={9 / px} fill="#2563eb" className="cursor-nwse-resize touch-none" onPointerDown={(e) => startDrag(e, el, 'resize')} data-testid="resize-handle" />
                    ) : null}
                  </g>
                );
              })}
              {mode === 'editText'
                ? view.lines
                    .filter((line) => !replaced.some((e) => inside(e.replaces!.rect, line.rect)))
                    .map((line, i) => (
                      <rect
                        key={i}
                        {...line.rect}
                        fill="rgba(37,99,235,0.08)"
                        stroke="rgba(37,99,235,0.6)"
                        strokeWidth={1 / px}
                        className="cursor-text hover:fill-[rgba(37,99,235,0.2)]"
                        role="button"
                        tabIndex={0}
                        aria-label={`${s.editText}: ${line.text}`}
                        data-testid="text-line"
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={() => editLine(line)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            editLine(line);
                          }
                        }}
                      />
                    ))
                : null}
            </svg>
          ) : (
            <p className="p-8 text-center text-sm text-fg-subtle">{s.loading}</p>
          )}
        </div>

        <div className="flex flex-col gap-3" data-testid="editor-properties">
          {selectedText ? (
            <label className="flex flex-col gap-1.5 text-sm font-medium">
              {s.text}
              <textarea
                ref={textarea}
                className="min-h-24 rounded-xl border border-border-strong bg-surface p-3 text-base font-normal"
                value={selectedText.text}
                placeholder={s.typeHere}
                onFocus={begin}
                onChange={(e) => patch({ text: e.target.value }, true)}
                data-testid="edit-text"
              />
            </label>
          ) : null}

          {selectedText || mode === 'addText' ? (
            <>
              <Select label={s.font} value={current.font} onChange={(e) => restyle({ font: e.target.value })} options={allFonts().map((f) => ({ value: f.key, label: f.label }))} data-testid="edit-font" />
              <label className="cursor-pointer text-sm font-medium text-primary underline focus-within:outline focus-within:outline-2 focus-within:outline-primary">
                {s.uploadFont}
                <input
                  type="file"
                  accept=".ttf,.otf,.woff,font/ttf,font/otf,font/woff"
                  className="sr-only"
                  data-testid="upload-font"
                  onChange={(e) => {
                    const picked = e.target.files?.[0];
                    if (picked) void uploadFont(picked);
                    e.target.value = '';
                  }}
                />
              </label>
              <Input
                label={s.size}
                type="number"
                min={4}
                max={200}
                step={0.5}
                value={current.size}
                onChange={(e) => {
                  const size = Number(e.target.value);
                  if (size > 0 && size <= 400) restyle({ size });
                }}
                data-testid="edit-size"
              />
              <div className="flex gap-2">
                <Button size="sm" variant={current.bold ? 'primary' : 'secondary'} aria-pressed={current.bold} onClick={() => restyle({ bold: !current.bold })} data-testid="edit-bold">
                  {s.bold}
                </Button>
                <Button size="sm" variant={current.italic ? 'primary' : 'secondary'} aria-pressed={current.italic} onClick={() => restyle({ italic: !current.italic })}>
                  {s.italic}
                </Button>
              </div>
            </>
          ) : null}

          {selectedText || mode === 'addText' || (selected && selected.type !== 'image') ? (
            <label className="flex items-center justify-between gap-3 text-sm font-medium">
              {s.color}
              <input
                type="color"
                className="h-11 w-16 cursor-pointer rounded-lg border border-border-strong bg-surface p-1"
                value={selected && selected.type !== 'image' ? selected.color : style.color}
                onFocus={begin}
                onChange={(e) => {
                  if (!selected || selected.type === 'text') setStyle((v) => ({ ...v, color: e.target.value }));
                  if (selected) patch({ color: e.target.value }, true);
                }}
                data-testid="edit-color"
              />
            </label>
          ) : null}

          {selected ? (
            <>
              {selectedText ? (
                <Button size="sm" variant="outline" onClick={() => patch({ text: selectedText.text + new Date().toLocaleDateString() })}>
                  {s.today}
                </Button>
              ) : null}
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="outline" icon="plus" onClick={duplicate}>
                  {s.duplicate}
                </Button>
                <Button size="sm" variant="ghost" icon="trash" onClick={remove} data-testid="edit-delete">
                  {selectedText?.replaces ? s.restore : s.remove}
                </Button>
              </div>
            </>
          ) : mode !== 'addText' ? (
            <p className="text-sm text-fg-muted">{s.nothing}</p>
          ) : null}
          <p className="text-xs text-fg-subtle">{s.note}</p>
        </div>
      </div>
    </div>
  );
}
