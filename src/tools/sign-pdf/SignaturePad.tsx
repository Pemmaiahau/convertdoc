import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Input, Segmented, Select, Switch } from '@/components/ui/Field';
import { sniffFile } from '@/lib/files/sniff';
import type { ExtrasStrings } from '../_shared/extras-strings';

const SAVED_KEY = 'pf:signature';

export interface Signature {
  /** PNG data URL with a transparent background. */
  dataUrl: string;
  width: number;
  height: number;
}

const FONTS = [
  { id: 'script', label: 'Script', css: '"Segoe Script", "Brush Script MT", "Snell Roundhand", "Apple Chancery", cursive' },
  { id: 'hand', label: 'Handwriting', css: '"Bradley Hand", "Comic Sans MS", "Segoe Print", cursive' },
  { id: 'serif', label: 'Serif italic', css: 'Georgia, "Times New Roman", serif' },
];

/** Crop transparent edges so the signature box is tight. */
function trim(canvas: HTMLCanvasElement): Signature | null {
  const ctx = canvas.getContext('2d')!;
  const { width, height } = canvas;
  const data = ctx.getImageData(0, 0, width, height).data;
  let x0 = width;
  let y0 = height;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3]! > 8) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  if (x1 < 0) return null;
  const pad = 6;
  x0 = Math.max(0, x0 - pad);
  y0 = Math.max(0, y0 - pad);
  x1 = Math.min(width - 1, x1 + pad);
  y1 = Math.min(height - 1, y1 + pad);
  const out = document.createElement('canvas');
  out.width = x1 - x0 + 1;
  out.height = y1 - y0 + 1;
  out.getContext('2d')!.drawImage(canvas, x0, y0, out.width, out.height, 0, 0, out.width, out.height);
  return { dataUrl: out.toDataURL('image/png'), width: out.width, height: out.height };
}

function loadSaved(): Signature | null {
  try {
    const raw = localStorage.getItem(SAVED_KEY);
    return raw ? (JSON.parse(raw) as Signature) : null;
  } catch {
    return null;
  }
}

export function SignaturePad({ value, onChange, s }: { value: Signature | null; onChange: (sig: Signature | null) => void; s: ExtrasStrings }) {
  const [mode, setMode] = useState<'draw' | 'type' | 'upload'>('draw');
  const [ink, setInk] = useState('#1e3a8a');
  const [typed, setTyped] = useState('');
  const [font, setFont] = useState(FONTS[0]!.id);
  const [saved, setSaved] = useState<Signature | null>(null);
  const [remember, setRemember] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawing = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => setSaved(loadSaved()), []);

  useEffect(() => {
    if (!remember || !value) return;
    try {
      localStorage.setItem(SAVED_KEY, JSON.stringify(value));
      setSaved(value);
    } catch {
      /* quota */
    }
  }, [remember, value]);

  // Typed signatures render to a canvas whenever inputs change.
  useEffect(() => {
    if (mode !== 'type') return;
    if (!typed.trim()) {
      onChange(null);
      return;
    }
    const c = document.createElement('canvas');
    c.width = 1200;
    c.height = 300;
    const ctx = c.getContext('2d')!;
    const css = FONTS.find((f) => f.id === font)!.css;
    ctx.font = `italic 140px ${css}`;
    ctx.fillStyle = ink;
    ctx.textBaseline = 'middle';
    ctx.fillText(typed, 30, 150, 1140);
    onChange(trim(c));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, typed, font, ink]);

  const pos = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * e.currentTarget.width, y: ((e.clientY - r.top) / r.height) * e.currentTarget.height };
  };

  const clear = () => {
    const c = canvasRef.current;
    if (c) c.getContext('2d')!.clearRect(0, 0, c.width, c.height);
    setTyped('');
    onChange(null);
  };

  return (
    <div className="flex flex-col gap-3" data-testid="signature-pad">
      <Segmented
        label={s.sigCreate}
        value={mode}
        onChange={(m) => {
          setMode(m);
          onChange(null);
        }}
        options={[
          { value: 'draw', label: s.sigDraw },
          { value: 'type', label: s.sigType },
          { value: 'upload', label: s.sigUpload },
        ]}
      />
      {mode !== 'upload' ? <Input label={s.sigInk} type="color" value={ink} onChange={(e) => setInk(e.target.value)} className="h-11 w-full cursor-pointer p-1" /> : null}
      {mode === 'draw' ? (
        <canvas
          ref={canvasRef}
          width={900}
          height={300}
          className="h-40 w-full touch-none rounded-xl border-2 border-dashed border-border-strong bg-white"
          aria-label={s.sigDraw}
          data-testid="signature-canvas"
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            drawing.current = pos(e);
          }}
          onPointerMove={(e) => {
            if (!drawing.current) return;
            const ctx = e.currentTarget.getContext('2d')!;
            const p = pos(e);
            ctx.strokeStyle = ink;
            ctx.lineWidth = 5;
            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';
            ctx.beginPath();
            ctx.moveTo(drawing.current.x, drawing.current.y);
            ctx.lineTo(p.x, p.y);
            ctx.stroke();
            drawing.current = p;
          }}
          onPointerUp={(e) => {
            drawing.current = null;
            onChange(trim(e.currentTarget));
          }}
        />
      ) : null}
      {mode === 'type' ? (
        <>
          <Input label={s.sigTypeLabel} value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="name" data-testid="signature-typed" />
          <Select label={s.sigFont} value={font} options={FONTS.map((f) => ({ value: f.id, label: f.label }))} onChange={(e) => setFont(e.target.value)} />
        </>
      ) : null}
      {mode === 'upload' ? (
        <Input
          label={s.sigUploadLabel}
          type="file"
          accept="image/png,image/jpeg,.png,.jpg,.jpeg"
          className="h-11 w-full py-2"
          data-testid="signature-upload"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            const type = await sniffFile(f);
            if (type !== 'image/png' && type !== 'image/jpeg') return;
            const url = URL.createObjectURL(f);
            const img = new Image();
            img.onload = () => {
              const c = document.createElement('canvas');
              c.width = img.naturalWidth;
              c.height = img.naturalHeight;
              c.getContext('2d')!.drawImage(img, 0, 0);
              URL.revokeObjectURL(url);
              onChange({ dataUrl: c.toDataURL('image/png'), width: c.width, height: c.height });
            };
            img.src = url;
          }}
        />
      ) : null}
      {value ? (
        <div className="checkerboard flex items-center justify-center rounded-xl p-2">
          <img src={value.dataUrl} alt={s.sigCreate} className="max-h-20" data-testid="signature-preview" />
        </div>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" size="sm" icon="trash" onClick={clear}>
          {s.sigClear}
        </Button>
        {saved && !value ? (
          <Button variant="outline" size="sm" onClick={() => onChange(saved)} data-testid="signature-use-saved">
            {s.sigUseSaved}
          </Button>
        ) : null}
        {saved ? (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              try {
                localStorage.removeItem(SAVED_KEY);
              } catch {
                /* ignore */
              }
              setSaved(null);
              setRemember(false);
            }}
          >
            {s.sigForget}
          </Button>
        ) : null}
      </div>
      <Switch label={s.sigSave} checked={remember} onChange={setRemember} />
    </div>
  );
}
