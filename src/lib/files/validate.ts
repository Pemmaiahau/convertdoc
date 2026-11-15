import type { AcceptSpec, ToolLimits } from '@/tools/types';
import { readHead, sniffBytes, type SniffedType } from './sniff';

export type RejectReason = 'too-large' | 'unsupported' | 'corrupted' | 'password-protected';

export interface ValidationResult {
  ok: boolean;
  reason?: RejectReason;
  /** Detected MIME type (may differ from file.type). */
  detected: SniffedType;
}

function extOf(name: string): string {
  const i = name.lastIndexOf('.');
  return i >= 0 ? name.slice(i).toLowerCase() : '';
}

/** Does `type` satisfy any entry of `accept.mime`, including wildcards? */
export function mimeMatches(type: string, accept: AcceptSpec): boolean {
  if (!type) return false;
  return accept.mime.some((m) => {
    if (m.endsWith('/*')) return type.startsWith(m.slice(0, -1));
    return m === type;
  });
}

const PDF_ENCRYPT_RE = /\/Encrypt\s/;

/** Cheap check for an encrypted PDF: looks for /Encrypt in the trailer tail. */
export async function isPdfEncrypted(file: Blob): Promise<boolean> {
  const tailLen = Math.min(file.size, 64 * 1024);
  const tail = await file.slice(file.size - tailLen).arrayBuffer();
  const text = new TextDecoder('latin1').decode(tail);
  return PDF_ENCRYPT_RE.test(text);
}

/**
 * Validate a file for a tool: size, magic bytes and (for PDFs) encryption.
 * Pass `allowEncryptedPdf` for tools like Unlock PDF.
 */
export async function validateFile(
  file: File,
  accept: AcceptSpec,
  limits: ToolLimits,
  opts: { allowEncryptedPdf?: boolean } = {},
): Promise<ValidationResult> {
  const head = await readHead(file);
  const detected = sniffBytes(head, file.name);
  if (file.size > limits.maxFileSize) return { ok: false, reason: 'too-large', detected };
  if (file.size === 0) return { ok: false, reason: 'corrupted', detected };

  const ext = extOf(file.name);
  const extOk = accept.ext.includes(ext);
  const detectedOk = detected !== 'unknown' && mimeMatches(detected, accept);
  const declaredOk = mimeMatches(file.type, accept);

  if (detected === 'unknown') {
    // Nothing recognisable in the bytes: a matching extension means the file is
    // damaged, otherwise it is simply not a supported format.
    return { ok: false, reason: extOk || declaredOk ? 'corrupted' : 'unsupported', detected };
  }
  if (!detectedOk) {
    return { ok: false, reason: 'unsupported', detected };
  }

  if (detected === 'application/pdf' && !opts.allowEncryptedPdf && (await isPdfEncrypted(file))) {
    return { ok: false, reason: 'password-protected', detected };
  }
  return { ok: true, detected };
}
