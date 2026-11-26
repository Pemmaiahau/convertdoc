/**
 * Delete glyphs from a PDF content stream.
 *
 * The stream is walked while tracking just enough of the graphics and text
 * state to know where each glyph lands. Glyphs whose centre falls inside a
 * target rectangle are replaced by an equal-width gap in a TJ array, so the
 * surrounding text does not move. All other bytes are copied unchanged.
 *
 * Text inside form XObjects is not visited; callers cover those areas instead.
 */

/** Axis-aligned rectangle in default user space. */
export interface UserRect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface FontMetrics {
  /** Bytes per character code: 1 for simple fonts, 2 for Identity CID fonts. */
  bytes: 1 | 2;
  /** Glyph advance in thousandths of the font size. */
  width(code: number): number;
}

type Matrix = [number, number, number, number, number, number];

type Operand =
  | { t: 'num'; v: number }
  | { t: 'name'; v: string }
  | { t: 'str'; v: number[]; hex: boolean }
  | { t: 'arr'; v: Operand[] }
  | { t: 'other' };

interface Instruction {
  op: string;
  args: Operand[];
  /** Byte span from the first operand to the end of the operator. */
  start: number;
  end: number;
}

const WHITESPACE = new Set([0, 9, 10, 12, 13, 32]);
const DELIMITERS = new Set(['(', ')', '<', '>', '[', ']', '{', '}', '/', '%'].map((c) => c.charCodeAt(0)));
const isRegular = (c: number) => !WHITESPACE.has(c) && !DELIMITERS.has(c);

const ascii = (data: Uint8Array, start: number, end: number) => {
  let s = '';
  for (let i = start; i < end; i++) s += String.fromCharCode(data[i]!);
  return s;
};

function parse(data: Uint8Array): Instruction[] {
  let pos = 0;
  const n = data.length;

  const skip = () => {
    while (pos < n) {
      const c = data[pos]!;
      if (WHITESPACE.has(c)) pos++;
      else if (c === 0x25) {
        while (pos < n && data[pos] !== 10 && data[pos] !== 13) pos++;
      } else break;
    }
  };

  const literalString = (): Operand => {
    const out: number[] = [];
    let depth = 1;
    pos++;
    while (pos < n) {
      let c = data[pos++]!;
      if (c === 0x5c) {
        const e = data[pos++]!;
        const simple: Record<number, number> = { 110: 10, 114: 13, 116: 9, 98: 8, 102: 12 };
        if (e in simple) out.push(simple[e]!);
        else if (e >= 48 && e <= 55) {
          let v = e - 48;
          for (let k = 0; k < 2 && data[pos]! >= 48 && data[pos]! <= 55; k++) v = v * 8 + data[pos++]! - 48;
          out.push(v & 0xff);
        } else if (e === 13) {
          if (data[pos] === 10) pos++;
        } else if (e !== 10) out.push(e);
        continue;
      }
      if (c === 0x28) depth++;
      else if (c === 0x29 && --depth === 0) break;
      else if (c === 13) {
        if (data[pos] === 10) pos++;
        c = 10;
      }
      out.push(c);
    }
    return { t: 'str', v: out, hex: false };
  };

  const hexString = (): Operand => {
    let hex = '';
    pos++;
    while (pos < n && data[pos] !== 0x3e) {
      const ch = String.fromCharCode(data[pos++]!);
      if (/[0-9a-fA-F]/.test(ch)) hex += ch;
    }
    pos++;
    if (hex.length % 2) hex += '0';
    const out: number[] = [];
    for (let i = 0; i < hex.length; i += 2) out.push(parseInt(hex.slice(i, i + 2), 16));
    return { t: 'str', v: out, hex: true };
  };

  /** One object, or the operator keyword as a string. */
  const next = (): Operand | string => {
    const c = data[pos]!;
    if (c === 0x28) return literalString();
    if (c === 0x3c) {
      if (data[pos + 1] !== 0x3c) return hexString();
      pos += 2;
      for (;;) {
        skip();
        if (pos >= n) break;
        if (data[pos] === 0x3e) {
          pos += 2;
          break;
        }
        next();
      }
      return { t: 'other' };
    }
    if (c === 0x5b) {
      pos++;
      const items: Operand[] = [];
      for (;;) {
        skip();
        if (pos >= n) break;
        if (data[pos] === 0x5d) {
          pos++;
          break;
        }
        const item = next();
        items.push(typeof item === 'string' ? { t: 'other' } : item);
      }
      return { t: 'arr', v: items };
    }
    if (c === 0x2f) {
      const start = ++pos;
      while (pos < n && isRegular(data[pos]!)) pos++;
      return { t: 'name', v: ascii(data, start, pos).replace(/#([0-9a-fA-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16))) };
    }
    if (DELIMITERS.has(c)) {
      pos++;
      return { t: 'other' };
    }
    const start = pos;
    while (pos < n && isRegular(data[pos]!)) pos++;
    const word = ascii(data, start, pos);
    if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(word)) return { t: 'num', v: Number(word) };
    if (word === 'true' || word === 'false' || word === 'null') return { t: 'other' };
    return word;
  };

  const out: Instruction[] = [];
  let args: Operand[] = [];
  let start = -1;
  for (;;) {
    skip();
    if (pos >= n) break;
    if (start < 0) start = pos;
    const item = next();
    if (typeof item !== 'string') {
      args.push(item);
      continue;
    }
    if (item === 'ID') {
      // Inline image: binary data runs until a delimited "EI".
      pos++;
      while (pos + 1 < n && !(data[pos] === 0x45 && data[pos + 1] === 0x49 && WHITESPACE.has(data[pos - 1]!) && (pos + 2 >= n || !isRegular(data[pos + 2]!)))) pos++;
      pos += 2;
    }
    out.push({ op: item, args, start, end: Math.min(pos, n) });
    args = [];
    start = -1;
  }
  return out;
}

const multiply = (a: Matrix, b: Matrix): Matrix => [
  a[0] * b[0] + a[1] * b[2],
  a[0] * b[1] + a[1] * b[3],
  a[2] * b[0] + a[3] * b[2],
  a[2] * b[1] + a[3] * b[3],
  a[4] * b[0] + a[5] * b[2] + b[4],
  a[4] * b[1] + a[5] * b[3] + b[5],
];

const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

interface State {
  ctm: Matrix;
  charSpace: number;
  wordSpace: number;
  hScale: number;
  leading: number;
  rise: number;
  size: number;
  font: FontMetrics | undefined;
}

const num = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(4));
const hex = (bytes: number[]) => `<${bytes.map((b) => b.toString(16).padStart(2, '0')).join('')}>`;

export interface RemoveResult {
  data: Uint8Array;
  /** Number of glyphs removed for each target, in target order. */
  hits: number[];
}

export function removeText(data: Uint8Array, targets: UserRect[], fontFor: (resourceName: string) => FontMetrics | undefined): RemoveResult {
  const hits = targets.map(() => 0);
  const edits: { start: number; end: number; text: string }[] = [];
  let state: State = { ctm: IDENTITY, charSpace: 0, wordSpace: 0, hScale: 1, leading: 0, rise: 0, size: 0, font: undefined };
  const stack: State[] = [];
  let tm: Matrix = IDENTITY;
  let tlm: Matrix = IDENTITY;

  const moveLine = (tx: number, ty: number) => {
    tlm = multiply([1, 0, 0, 1, tx, ty], tlm);
    tm = tlm;
  };

  const targetAt = (x: number, y: number) => targets.findIndex((r) => x >= r.x0 && x <= r.x1 && y >= r.y0 && y <= r.y1);

  /** Advance through shown strings. Returns TJ items if anything was removed. */
  const show = (items: Operand[]): string | undefined => {
    const out: string[] = [];
    let changed = false;
    const font = state.font;
    for (const item of items) {
      if (item.t === 'num') {
        tm = multiply([1, 0, 0, 1, (-item.v / 1000) * state.size * state.hScale, 0], tm);
        out.push(num(item.v));
        continue;
      }
      if (item.t !== 'str') continue;
      if (!font) {
        out.push(hex(item.v));
        continue;
      }
      let kept: number[] = [];
      const flush = () => {
        if (kept.length) out.push(hex(kept));
        kept = [];
      };
      for (let i = 0; i < item.v.length; i += font.bytes) {
        const code = font.bytes === 2 ? (item.v[i]! << 8) | (item.v[i + 1] ?? 0) : item.v[i]!;
        const w = font.width(code);
        const spacing = state.charSpace + (font.bytes === 1 && code === 32 ? state.wordSpace : 0);
        const advance = ((w / 1000) * state.size + spacing) * state.hScale;
        const trm = multiply(tm, state.ctm);
        // Centre of the glyph: halfway along, a third of the size above the baseline.
        const gx = ((w / 2000) * state.size) * state.hScale;
        const gy = state.rise + state.size * 0.3;
        const target = targetAt(gx * trm[0] + gy * trm[2] + trm[4], gx * trm[1] + gy * trm[3] + trm[5]);
        if (target >= 0 && state.size !== 0) {
          flush();
          out.push(num(-(w + (spacing * 1000) / state.size)));
          hits[target]!++;
          changed = true;
        } else {
          kept.push(...item.v.slice(i, i + font.bytes));
        }
        tm = multiply([1, 0, 0, 1, advance, 0], tm);
      }
      flush();
    }
    return changed ? `[${out.join(' ')}] TJ` : undefined;
  };

  for (const ins of parse(data)) {
    const a = ins.args;
    const n = (i: number) => {
      const v = a[i];
      return v?.t === 'num' ? v.v : 0;
    };
    switch (ins.op) {
      case 'q':
        stack.push({ ...state });
        break;
      case 'Q':
        state = stack.pop() ?? state;
        break;
      case 'cm':
        state.ctm = multiply([n(0), n(1), n(2), n(3), n(4), n(5)], state.ctm);
        break;
      case 'BT':
        tm = tlm = IDENTITY;
        break;
      case 'Tf': {
        const name = a[0];
        state.font = name?.t === 'name' ? fontFor(name.v) : undefined;
        state.size = n(1);
        break;
      }
      case 'Tc':
        state.charSpace = n(0);
        break;
      case 'Tw':
        state.wordSpace = n(0);
        break;
      case 'Tz':
        state.hScale = n(0) / 100;
        break;
      case 'TL':
        state.leading = n(0);
        break;
      case 'Ts':
        state.rise = n(0);
        break;
      case 'Td':
        moveLine(n(0), n(1));
        break;
      case 'TD':
        state.leading = -n(1);
        moveLine(n(0), n(1));
        break;
      case 'Tm':
        tm = tlm = [n(0), n(1), n(2), n(3), n(4), n(5)];
        break;
      case 'T*':
        moveLine(0, -state.leading);
        break;
      case 'Tj':
      case 'TJ':
      case "'":
      case '"': {
        let prefix = '';
        if (ins.op === '"') {
          state.wordSpace = n(0);
          state.charSpace = n(1);
          prefix = `${num(n(0))} Tw ${num(n(1))} Tc `;
        }
        if (ins.op === "'" || ins.op === '"') {
          moveLine(0, -state.leading);
          prefix += 'T* ';
        }
        const last = a[a.length - 1];
        const replaced = show(last?.t === 'arr' ? last.v : last ? [last] : []);
        if (replaced) edits.push({ start: ins.start, end: ins.end, text: prefix + replaced });
        break;
      }
    }
  }

  if (!edits.length) return { data, hits };

  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  let from = 0;
  for (const e of edits) {
    chunks.push(data.subarray(from, e.start), encoder.encode(e.text));
    from = e.end;
  }
  chunks.push(data.subarray(from));
  const out = new Uint8Array(chunks.reduce((s, c) => s + c.length, 0));
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return { data: out, hits };
}
