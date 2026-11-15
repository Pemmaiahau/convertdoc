import { clsx } from 'clsx';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { AcceptSpec, ToolLimits } from '@/tools/types';
import type { Dictionary } from '@/i18n';
import { interpolate } from '@/i18n';
import { formatBytes } from '@/lib/format';
import { Button } from '../ui/Button';
import { Icon } from '../ui/Icon';
import { LoadFromUrlDialog } from './LoadFromUrlDialog';

export interface FileDropProps {
  accept: AcceptSpec;
  limits: ToolLimits;
  multiple: boolean;
  onFiles: (files: File[]) => void;
  t: Dictionary['files'];
  /** Compact variant used once files are already queued. */
  compact?: boolean;
  /** Camera capture only makes sense for image tools. */
  camera?: boolean;
  onError?: (message: string) => void;
}

function acceptAttr(accept: AcceptSpec): string {
  // iOS Safari ignores unknown MIME types but honours extensions; list both.
  return [...accept.mime, ...accept.ext].join(',');
}

export function FileDrop({ accept, limits, multiple, onFiles, t, compact = false, camera = true, onError }: FileDropProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [urlOpen, setUrlOpen] = useState(false);
  const dragDepth = useRef(0);

  const emit = useCallback(
    (list: FileList | File[] | null) => {
      if (!list) return;
      const files = Array.from(list);
      if (files.length) onFiles(multiple ? files : files.slice(0, 1));
    },
    [onFiles, multiple],
  );

  // Paste from clipboard anywhere on the page.
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return;
      const items = e.clipboardData?.files;
      if (items && items.length) {
        e.preventDefault();
        emit(items);
      }
    };
    document.addEventListener('paste', onPaste);
    return () => document.removeEventListener('paste', onPaste);
  }, [emit]);

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    dragDepth.current = 0;
    setDragging(false);
    emit(e.dataTransfer.files);
  };

  const zoneClass = clsx(
    'relative flex flex-col items-center justify-center rounded-[var(--radius-card)] border-2 border-dashed text-center transition-colors',
    dragging ? 'border-primary bg-primary-soft/40' : 'border-border-strong bg-surface',
    compact ? 'gap-2 px-4 py-4' : 'gap-3 px-4 py-10 sm:py-14',
  );

  return (
    <div
      className={zoneClass}
      data-testid="file-drop"
      onDragEnter={(e) => {
        e.preventDefault();
        dragDepth.current++;
        setDragging(true);
      }}
      onDragOver={(e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
      }}
      onDragLeave={() => {
        dragDepth.current--;
        if (dragDepth.current <= 0) {
          dragDepth.current = 0;
          setDragging(false);
        }
      }}
      onDrop={onDrop}
    >
      <input
        ref={inputRef}
        type="file"
        className="sr-only"
        accept={acceptAttr(accept)}
        multiple={multiple}
        onChange={(e) => {
          emit(e.target.files);
          e.target.value = '';
        }}
        data-testid="file-input"
        aria-label={multiple ? t.choose : t.chooseOne}
        tabIndex={-1}
      />
      {camera ? (
        <input
          ref={cameraRef}
          type="file"
          className="sr-only"
          accept="image/*"
          capture="environment"
          onChange={(e) => {
            emit(e.target.files);
            e.target.value = '';
          }}
          aria-label={t.takePhoto}
          tabIndex={-1}
        />
      ) : null}

      {!compact ? (
        <>
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-primary-soft text-primary">
            <Icon name="upload" size={28} />
          </div>
          <p className="text-lg font-semibold">{t.dropTitle}</p>
          <p className="text-sm text-fg-subtle">{t.dropOr}</p>
        </>
      ) : null}

      <div className={clsx('flex flex-wrap items-center justify-center gap-2', compact && 'w-full')}>
        <Button
          size={compact ? 'md' : 'lg'}
          icon={compact ? 'plus' : 'upload'}
          onClick={() => inputRef.current?.click()}
          data-testid="choose-files"
        >
          {compact ? t.addMore : multiple ? t.choose : t.chooseOne}
        </Button>
        {camera ? (
          <Button variant="outline" size={compact ? 'md' : 'lg'} icon="camera" onClick={() => cameraRef.current?.click()} className="sm:hidden">
            {t.takePhoto}
          </Button>
        ) : null}
        <Button variant="outline" size={compact ? 'md' : 'lg'} icon="link" onClick={() => setUrlOpen(true)} data-testid="from-url">
          {t.fromUrl}
        </Button>
      </div>

      {!compact ? (
        <div className="mt-2 flex flex-col items-center gap-1 text-xs text-fg-subtle">
          <p>{interpolate(t.limits, { maxFiles: limits.maxFiles, maxSize: formatBytes(limits.maxFileSize, 0) })}</p>
          <p>{interpolate(t.accepted, { formats: accept.label })}</p>
          <p className="hidden sm:block">{t.pasteHint}</p>
        </div>
      ) : null}

      <LoadFromUrlDialog
        open={urlOpen}
        onClose={() => setUrlOpen(false)}
        onFile={(f) => {
          setUrlOpen(false);
          emit([f]);
        }}
        onError={onError}
        t={t}
      />
    </div>
  );
}
