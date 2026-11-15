import { useCallback, useEffect, useRef, useState } from 'react';
import type { QueueItem } from '@/tools/types';
import type { Rect } from '@/lib/image/raw';
import { Button, IconButton } from '@/components/ui/Button';
import { Select } from '@/components/ui/Field';
import { probeFile } from '@/lib/image/engine';
import { orientationSwapsAxes } from '@/lib/image/raw';
import type { ToolStrings } from '../_shared/strings';
import { centredRect, RATIOS, type RatioId } from './index';

export interface CropEditorProps {
  item: QueueItem;
  ratio: RatioId;
  crop?: Rect;
  onRatio: (r: RatioId) => void;
  onCrop: (rect: Rect) => void;
  s: ToolStrings;
  /** Lock to this aspect ratio and hide the ratio picker (passport sheet). */
  fixedRatio?: number;
}

type Handle = 'move' | 'nw' | 'ne' | 'sw' | 'se' | 'n' | 's' | 'e' | 'w';
const MIN = 8;

/**
 * Crop editor: the image is shown inside a viewport; the crop box is in image
 * pixel coordinates and rendered scaled. Pointer events handle move/resize
 * with touch, pinch-zoom and wheel zoom the viewport, keyboard arrows nudge.
 * Undo/redo keep a history of rectangles.
 */
export function CropEditor({ item, ratio, crop, onRatio, onCrop, s, fixedRatio }: CropEditorProps) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const [imgUrl, setImgUrl] = useState<string>();
  const [dims, setDims] = useState<{ width: number; height: number }>();
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [history, setHistory] = useState<Rect[]>([]);
  const [future, setFuture] = useState<Rect[]>([]);
  const drag = useRef<{ handle: Handle; start: { x: number; y: number }; rect: Rect } | null>(null);
  const pinch = useRef<{ dist: number; zoom: number } | null>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const ratioValue = fixedRatio ?? RATIOS.find((r) => r.id === ratio)?.value ?? null;

  // Load a displayable preview. HEIC/TIFF get decoded through the worker into a PNG blob.
  useEffect(() => {
    let url: string | undefined;
    let alive = true;
    (async () => {
      if (item.thumbnailUrl && item.width && item.height) {
        setImgUrl(item.thumbnailUrl);
        setDims({ width: item.width, height: item.height });
        return;
      }
      const p = await probeFile(item.file);
      const swapped = orientationSwapsAxes(p.orientation);
      const size = swapped ? { width: p.height, height: p.width } : { width: p.width, height: p.height };
      const { processImage } = await import('@/lib/image/engine');
      const out = await processImage(
        item,
        {
          autoOrient: true,
          rotate: 0,
          flipH: false,
          flipV: false,
          resize: { width: Math.min(1600, size.width), height: Math.min(1600, size.height), fit: 'contain', background: null, noEnlarge: true },
          output: { format: 'png', quality: 100, lossless: true, background: '#ffffff', keepExif: false, pngOptimise: 0, icoSizes: [] },
          frames: 'first',
          stripMetadata: true,
        },
        { signal: new AbortController().signal, onProgress: () => {}, index: 0, namePattern: '{name}' },
      );
      if (!alive) return;
      url = URL.createObjectURL(out.blob);
      setImgUrl(url);
      setDims(size);
    })().catch(() => {});
    return () => {
      alive = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [item]);

  // Initialise the crop once dimensions are known.
  useEffect(() => {
    if (dims && !crop) onCrop(centredRect(dims.width, dims.height, ratioValue));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dims]);

  const commit = useCallback(
    (rect: Rect) => {
      if (crop) setHistory((h) => [...h.slice(-49), crop]);
      setFuture([]);
      onCrop(rect);
    },
    [crop, onCrop],
  );

  const changeRatio = (id: RatioId) => {
    onRatio(id);
    if (!dims) return;
    const r = RATIOS.find((x) => x.id === id)?.value ?? null;
    commit(centredRect(dims.width, dims.height, r));
  };

  const undo = () => {
    const prev = history[history.length - 1];
    if (!prev || !crop) return;
    setHistory((h) => h.slice(0, -1));
    setFuture((f) => [...f, crop]);
    onCrop(prev);
  };
  const redo = () => {
    const next = future[future.length - 1];
    if (!next || !crop) return;
    setFuture((f) => f.slice(0, -1));
    setHistory((h) => [...h, crop]);
    onCrop(next);
  };

  // --- geometry -----------------------------------------------------------
  const vp = viewportRef.current;
  const vw = vp?.clientWidth ?? 1;
  const vh = vp?.clientHeight ?? 1;
  const base = dims ? Math.min(vw / dims.width, vh / dims.height) : 1;
  const scale = base * zoom;
  const imgW = (dims?.width ?? 0) * scale;
  const imgH = (dims?.height ?? 0) * scale;
  const offX = (vw - imgW) / 2 + pan.x;
  const offY = (vh - imgH) / 2 + pan.y;

  const clampRect = (r: Rect): Rect => {
    if (!dims) return r;
    let { x, y, width, height } = r;
    width = Math.max(MIN, Math.min(dims.width, width));
    height = Math.max(MIN, Math.min(dims.height, height));
    x = Math.max(0, Math.min(dims.width - width, x));
    y = Math.max(0, Math.min(dims.height - height, y));
    return { x: Math.round(x), y: Math.round(y), width: Math.round(width), height: Math.round(height) };
  };

  const applyRatio = (r: Rect, handle: Handle): Rect => {
    if (!ratioValue) return r;
    const out = { ...r };
    if (handle === 'n' || handle === 's') out.width = out.height * ratioValue;
    else out.height = out.width / ratioValue;
    if (dims) {
      if (out.width > dims.width) {
        out.width = dims.width;
        out.height = out.width / ratioValue;
      }
      if (out.height > dims.height) {
        out.height = dims.height;
        out.width = out.height * ratioValue;
      }
    }
    return out;
  };

  const onPointerDown = (e: React.PointerEvent, handle: Handle) => {
    e.stopPropagation();
    if (!crop) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    drag.current = { handle, start: { x: e.clientX, y: e.clientY }, rect: crop };
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || !crop) return;
    const dx = (e.clientX - d.start.x) / scale;
    const dy = (e.clientY - d.start.y) / scale;
    let r: Rect = { ...d.rect };
    switch (d.handle) {
      case 'move':
        r = { ...r, x: r.x + dx, y: r.y + dy };
        break;
      case 'se':
        r = { ...r, width: r.width + dx, height: r.height + dy };
        break;
      case 'sw':
        r = { x: r.x + dx, y: r.y, width: r.width - dx, height: r.height + dy };
        break;
      case 'ne':
        r = { x: r.x, y: r.y + dy, width: r.width + dx, height: r.height - dy };
        break;
      case 'nw':
        r = { x: r.x + dx, y: r.y + dy, width: r.width - dx, height: r.height - dy };
        break;
      case 'n':
        r = { ...r, y: r.y + dy, height: r.height - dy };
        break;
      case 's':
        r = { ...r, height: r.height + dy };
        break;
      case 'e':
        r = { ...r, width: r.width + dx };
        break;
      case 'w':
        r = { ...r, x: r.x + dx, width: r.width - dx };
        break;
    }
    if (d.handle !== 'move') {
      r.width = Math.max(MIN, r.width);
      r.height = Math.max(MIN, r.height);
      r = applyRatio(r, d.handle);
      // keep anchored edges in place when ratio adjusts the size
      if (d.handle.includes('w')) r.x = d.rect.x + d.rect.width - r.width;
      if (d.handle.includes('n')) r.y = d.rect.y + d.rect.height - r.height;
    }
    onCrop(clampRect(r));
  };

  const onPointerUp = () => {
    if (drag.current && crop) {
      const before = drag.current.rect;
      drag.current = null;
      if (before.x !== crop.x || before.y !== crop.y || before.width !== crop.width || before.height !== crop.height) {
        setHistory((h) => [...h.slice(-49), before]);
        setFuture([]);
      }
    }
  };

  // Viewport: pinch zoom + wheel zoom + pan
  const onViewportPointerDown = (e: React.PointerEvent) => {
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      pinch.current = { dist: Math.hypot(a!.x - b!.x, a!.y - b!.y), zoom };
    }
  };
  const onViewportPointerMove = (e: React.PointerEvent) => {
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2 && pinch.current) {
      const [a, b] = [...pointers.current.values()];
      const dist = Math.hypot(a!.x - b!.x, a!.y - b!.y);
      setZoom(Math.max(1, Math.min(8, (pinch.current.zoom * dist) / pinch.current.dist)));
    }
  };
  const onViewportPointerUp = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) pinch.current = null;
  };
  const onWheel = (e: React.WheelEvent) => {
    if (!e.ctrlKey && Math.abs(e.deltaY) < 1) return;
    e.preventDefault();
    setZoom((z) => Math.max(1, Math.min(8, z * (e.deltaY < 0 ? 1.1 : 0.9))));
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!crop) return;
    const step = e.shiftKey ? 10 : 1;
    const map: Record<string, Partial<Rect>> = {
      ArrowLeft: { x: crop.x - step },
      ArrowRight: { x: crop.x + step },
      ArrowUp: { y: crop.y - step },
      ArrowDown: { y: crop.y + step },
    };
    const patch = map[e.key];
    if (patch) {
      e.preventDefault();
      commit(clampRect({ ...crop, ...patch }));
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      if (e.shiftKey) redo();
      else undo();
    }
  };

  const box = crop
    ? { left: offX + crop.x * scale, top: offY + crop.y * scale, width: crop.width * scale, height: crop.height * scale }
    : undefined;

  const handleClass = 'absolute h-6 w-6 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-primary shadow touch-none';
  const handles: { h: Handle; style: React.CSSProperties; cursor: string }[] = [
    { h: 'nw', style: { left: 0, top: 0 }, cursor: 'nwse-resize' },
    { h: 'ne', style: { left: '100%', top: 0 }, cursor: 'nesw-resize' },
    { h: 'sw', style: { left: 0, top: '100%' }, cursor: 'nesw-resize' },
    { h: 'se', style: { left: '100%', top: '100%' }, cursor: 'nwse-resize' },
    { h: 'n', style: { left: '50%', top: 0 }, cursor: 'ns-resize' },
    { h: 's', style: { left: '50%', top: '100%' }, cursor: 'ns-resize' },
    { h: 'e', style: { left: '100%', top: '50%' }, cursor: 'ew-resize' },
    { h: 'w', style: { left: 0, top: '50%' }, cursor: 'ew-resize' },
  ];

  return (
    <div className="flex flex-col gap-3" data-testid="crop-editor">
      <div className="flex flex-wrap items-end gap-2">
        {fixedRatio == null ? (
          <Select
            label={s.ratio}
            value={ratio}
            options={RATIOS.map((r) => ({ value: r.id, label: r.id === 'free' ? s.free : r.id === 'passport' ? s.passport : r.id }))}
            onChange={(e) => changeRatio(e.target.value as RatioId)}
            wrapClassName="flex-1"
            data-testid="crop-ratio"
          />
        ) : (
          <div className="flex-1" />
        )}
        <IconButton icon="undo" label={s.undo} onClick={undo} disabled={!history.length} variant="outline" data-testid="crop-undo" />
        <IconButton icon="redo" label={s.redo} onClick={redo} disabled={!future.length} variant="outline" data-testid="crop-redo" />
        <Button variant="outline" onClick={() => dims && commit(centredRect(dims.width, dims.height, ratioValue))}>
          {s.resetCrop}
        </Button>
      </div>

      <div
        ref={viewportRef}
        className="checkerboard relative h-72 w-full touch-none select-none overflow-hidden rounded-xl sm:h-96"
        onPointerDown={onViewportPointerDown}
        onPointerMove={(e) => {
          onViewportPointerMove(e);
          onPointerMove(e);
        }}
        onPointerUp={(e) => {
          onViewportPointerUp(e);
          onPointerUp();
        }}
        onPointerCancel={(e) => {
          onViewportPointerUp(e);
          onPointerUp();
        }}
        onWheel={onWheel}
        onKeyDown={onKeyDown}
        tabIndex={0}
        role="application"
        aria-label={s.cropHint}
      >
        {imgUrl && dims ? (
          <img src={imgUrl} alt="" className="pointer-events-none absolute max-w-none" style={{ left: offX, top: offY, width: imgW, height: imgH }} draggable={false} />
        ) : null}
        {box ? (
          <>
            <div className="pointer-events-none absolute inset-0 bg-black/50" style={{ clipPath: `polygon(0 0, 100% 0, 100% 100%, 0 100%, 0 0, ${box.left}px ${box.top}px, ${box.left}px ${box.top + box.height}px, ${box.left + box.width}px ${box.top + box.height}px, ${box.left + box.width}px ${box.top}px, ${box.left}px ${box.top}px)` }} />
            <div
              className="absolute cursor-move border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,.5)]"
              style={{ left: box.left, top: box.top, width: box.width, height: box.height }}
              onPointerDown={(e) => onPointerDown(e, 'move')}
              data-testid="crop-box"
            >
              <div className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3 opacity-60">
                {Array.from({ length: 9 }).map((_, i) => (
                  <span key={i} className="border border-white/40" />
                ))}
              </div>
              {handles.map(({ h, style, cursor }) => (
                <span key={h} className={handleClass} style={{ ...style, cursor }} onPointerDown={(e) => onPointerDown(e, h)} data-handle={h} />
              ))}
            </div>
          </>
        ) : null}
      </div>
      <p className="text-xs text-fg-subtle">
        {s.cropHint}
        {crop ? (
          <span className="ml-2 font-medium text-fg" data-testid="crop-size">
            {s.cropSize}: {crop.width}×{crop.height}
          </span>
        ) : null}
      </p>
      {zoom > 1 ? (
        <input type="range" min={1} max={8} step={0.05} value={zoom} onChange={(e) => setZoom(Number(e.target.value))} aria-label="Zoom" className="h-11 w-full" />
      ) : null}
      <div className="hidden">{pan.x}</div>
    </div>
  );
}
