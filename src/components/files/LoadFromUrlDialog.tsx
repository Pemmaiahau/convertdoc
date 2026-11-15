import { useState } from 'react';
import type { Dictionary } from '@/i18n';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import { Input } from '../ui/Field';

export interface LoadFromUrlDialogProps {
  open: boolean;
  onClose: () => void;
  onFile: (file: File) => void;
  onError?: (message: string) => void;
  t: Dictionary['files'];
}

/** Fetches a remote file through the SSRF-guarded Worker proxy at /api/fetch-url. */
export async function fetchViaProxy(url: string, signal?: AbortSignal): Promise<File> {
  const res = await fetch(`/api/fetch-url?url=${encodeURIComponent(url)}`, { signal });
  if (!res.ok) {
    let detail = '';
    try {
      const j = (await res.json()) as { error?: string };
      detail = j.error ?? '';
    } catch {
      /* ignore */
    }
    throw new Error(detail || `HTTP ${res.status}`);
  }
  const blob = await res.blob();
  const cd = res.headers.get('content-disposition') ?? '';
  const m = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(cd);
  let name = m?.[1] ? decodeURIComponent(m[1]) : '';
  if (!name) {
    try {
      name = decodeURIComponent(new URL(url).pathname.split('/').filter(Boolean).pop() ?? '');
    } catch {
      /* ignore */
    }
  }
  if (!name || !name.includes('.')) {
    const ext = blob.type.split('/')[1]?.split('+')[0] ?? 'bin';
    name = `${name || 'download'}.${ext === 'jpeg' ? 'jpg' : ext}`;
  }
  return new File([blob], name, { type: blob.type });
}

export function LoadFromUrlDialog({ open, onClose, onFile, onError, t }: LoadFromUrlDialogProps) {
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();

  const submit = async () => {
    const value = url.trim();
    if (!value) return;
    setBusy(true);
    setError(undefined);
    try {
      const file = await fetchViaProxy(value);
      setUrl('');
      onFile(file);
    } catch (err) {
      const msg = `${t.urlError} ${err instanceof Error ? err.message : ''}`.trim();
      setError(msg);
      onError?.(msg);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t.urlTitle}
      closeLabel={t.cancel}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t.cancel}
          </Button>
          <Button onClick={submit} loading={busy} data-testid="url-load">
            {t.urlLoad}
          </Button>
        </>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <Input
          label={t.urlLabel}
          type="url"
          inputMode="url"
          autoComplete="off"
          placeholder={t.urlPlaceholder}
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          help={t.urlHelp}
          error={error}
          data-testid="url-input"
        />
      </form>
    </Dialog>
  );
}
