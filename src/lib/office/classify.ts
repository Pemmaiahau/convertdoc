import { readHead, sniffBytes } from '../files/sniff';
import { OfficeFileError, OFFICE_MAX_BYTES, type OfficeInput } from './types';

export type OfficeKind = 'docx' | 'xlsx' | 'pptx' | 'csv' | 'pdf' | 'image' | 'legacy' | 'encrypted' | 'odf' | 'rtf' | 'unknown';

/** Classify an Office-ish file from its bytes (never from the extension alone). */
export async function classifyOfficeFile(file: File): Promise<OfficeKind> {
  if (file.size === 0) return 'unknown';
  const head = await readHead(file, 8192);
  const type = sniffBytes(head, file.name);
  if (type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') return 'docx';
  if (type === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet') return 'xlsx';
  if (type === 'application/vnd.openxmlformats-officedocument.presentationml.presentation') return 'pptx';
  if (type === 'text/csv') return 'csv';
  if (type === 'application/pdf') return 'pdf';
  if (type.startsWith('image/')) return 'image';
  if (type === 'application/x-ole-storage') {
    // Encrypted OOXML is wrapped in an OLE container with an EncryptedPackage stream.
    const text = new TextDecoder('utf-16le').decode(head);
    return /EncryptedPackage|EncryptionInfo/.test(text) ? 'encrypted' : 'legacy';
  }
  if (type === 'application/zip') {
    const ascii = new TextDecoder('latin1').decode(head);
    if (ascii.includes('application/vnd.oasis.opendocument')) return 'odf';
  }
  const ascii = new TextDecoder('latin1').decode(head.subarray(0, 6));
  if (ascii.startsWith('{\\rtf')) return 'rtf';
  return 'unknown';
}

/** Throw a friendly OfficeFileError unless the file is one of `allowed`. */
export async function assertOfficeInput(file: File, allowed: OfficeInput[]): Promise<OfficeInput> {
  if (file.size > OFFICE_MAX_BYTES) throw new OfficeFileError('Office files are limited to 25 MB.', 'unsupported');
  const kind = await classifyOfficeFile(file);
  if (kind === 'encrypted') throw new OfficeFileError('This file is password-protected. Remove the password in the original app first.', 'password');
  if (kind === 'legacy' || kind === 'odf' || kind === 'rtf') {
    const target = allowed.includes('docx') ? '.docx' : allowed.includes('xlsx') ? '.xlsx' : '.pptx';
    throw new OfficeFileError(`This is an older or different format. Save it as ${target} first (File → Save As) in Word, Google Docs or LibreOffice.`, 'legacy');
  }
  if (kind === 'unknown') throw new OfficeFileError('The file could not be read. It may be corrupted.', 'corrupted');
  if (!allowed.includes(kind as OfficeInput)) throw new OfficeFileError('This file type is not supported by this tool.', 'unsupported');
  return kind as OfficeInput;
}
