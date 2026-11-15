import { clsx } from 'clsx';
import { useState } from 'react';
import type { QueueItem } from '@/tools/types';
import type { Dictionary } from '@/i18n';
import { interpolate } from '@/i18n';
import { formatBytes, percentChange } from '@/lib/format';
import { downloadBlob } from '@/lib/files/download';
import { Badge } from '../ui/Badge';
import { Button, IconButton } from '../ui/Button';
import { Icon } from '../ui/Icon';
import { Progress } from '../ui/Progress';
import { BeforeAfter } from './BeforeAfter';

export interface FileQueueProps {
  items: QueueItem[];
  t: Dictionary['files'];
  onRemove: (id: string) => void;
  onCancel: (id: string) => void;
  onRetry: (id: string) => void;
  /** Show move up/down controls and allow drag reordering. */
  orderable?: boolean;
  onReorder?: (from: number, to: number) => void;
}

function isImageType(type: string) {
  return /^image\/(jpeg|png|webp|gif|bmp|svg\+xml|avif)$/.test(type);
}

function SizeDelta({ from, to, t }: { from: number; to: number; t: Dictionary['files'] }) {
  const pct = percentChange(from, to);
  if (pct === 0) return <Badge tone="neutral">{t.same}</Badge>;
  if (pct < 0) return <Badge tone="success">{interpolate(t.saved, { percent: Math.abs(pct) })}</Badge>;
  return <Badge tone="warning">{interpolate(t.larger, { percent: pct })}</Badge>;
}

function Row({ item, t, onRemove, onCancel, onRetry, orderable, index, count, onReorder }: { item: QueueItem; index: number; count: number } & Omit<FileQueueProps, 'items'>) {
  const [compare, setCompare] = useState(false);
  const out = item.output;
  const canCompare = !!out && isImageType(out.blob.type) && !!item.thumbnailUrl;

  return (
    <li
      className="card flex flex-col gap-2 p-3"
      data-testid="queue-item"
      data-status={item.status}
      aria-label={item.name}
      draggable={orderable || undefined}
      onDragStart={(e) => {
        if (!orderable) return;
        e.dataTransfer.setData('text/plain', String(index));
        e.dataTransfer.effectAllowed = 'move';
      }}
      onDragOver={(e) => {
        if (orderable) e.preventDefault();
      }}
      onDrop={(e) => {
        if (!orderable) return;
        e.preventDefault();
        const from = Number(e.dataTransfer.getData('text/plain'));
        if (Number.isInteger(from) && from !== index) onReorder?.(from, index);
      }}
    >
      <div className="flex items-center gap-3">
        {orderable ? (
          <div className="flex shrink-0 flex-col">
            <IconButton icon="chevron-down" label={`${t.moveUp} ${item.name}`} className="h-6 w-8 rotate-180" size={16} disabled={index === 0} onClick={() => onReorder?.(index, index - 1)} data-testid="move-up" />
            <IconButton icon="chevron-down" label={`${t.moveDown} ${item.name}`} className="h-6 w-8" size={16} disabled={index === count - 1} onClick={() => onReorder?.(index, index + 1)} data-testid="move-down" />
          </div>
        ) : null}
        <div className="checkerboard flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-lg text-fg-subtle">
          {item.thumbnailUrl ? (
            <img
              src={item.thumbnailUrl}
              alt={interpolate(t.thumbnailAlt, { name: item.name })}
              className="h-full w-full object-cover"
              loading="lazy"
              decoding="async"
            />
          ) : (
            <Icon name={item.type === 'application/pdf' ? 'pdf' : 'file'} size={22} />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium" title={item.name}>
            {item.name}
          </p>
          <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-fg-subtle">
            <span>{formatBytes(item.size)}</span>
            {item.width && item.height ? (
              <span>
                {item.width}×{item.height}
              </span>
            ) : null}
            {item.status === 'done' && out ? (
              <>
                <span aria-hidden="true">→</span>
                <span className="font-medium text-fg" data-testid="output-size" data-bytes={out.blob.size}>
                  {formatBytes(out.blob.size)}
                </span>
                {out.width && out.height ? (
                  <span data-testid="output-dims">
                    {out.width}×{out.height}
                  </span>
                ) : null}
                {out.note ? <span className="text-fg-subtle" data-testid="output-note">{out.note}</span> : null}
                <SizeDelta from={item.size} to={out.blob.size} t={t} />
              </>
            ) : null}
            {item.status === 'queued' ? <Badge>{t.queued}</Badge> : null}
            {item.status === 'cancelled' ? <Badge tone="warning">{t.cancelled}</Badge> : null}
            {item.status === 'error' ? <Badge tone="danger">{t.failed}</Badge> : null}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {item.status === 'processing' ? <IconButton icon="x" label={t.cancel} onClick={() => onCancel(item.id)} /> : null}
          {item.status === 'error' || item.status === 'cancelled' ? (
            <IconButton icon="refresh" label={t.retry} onClick={() => onRetry(item.id)} />
          ) : null}
          {item.status === 'done' && out ? (
            <>
              {canCompare ? (
                <IconButton
                  icon="arrow-left-right"
                  label={t.compareSlider}
                  aria-pressed={compare}
                  onClick={() => setCompare((c) => !c)}
                />
              ) : null}
              <Button
                size="sm"
                icon="download"
                onClick={() => downloadBlob(out.blob, out.name)}
                data-testid="download-one"
                aria-label={`${t.download} ${out.name}`}
              >
                <span className="hidden sm:inline">{t.download}</span>
              </Button>
            </>
          ) : null}
          {item.status !== 'processing' ? <IconButton icon="trash" label={t.remove} onClick={() => onRemove(item.id)} /> : null}
        </div>
      </div>

      {item.status === 'processing' ? (
        <Progress value={item.progress} label={interpolate(t.progress, { percent: item.progress })} showValue />
      ) : null}
      {item.status === 'error' && item.error ? (
        <p className="text-xs text-danger" role="alert">
          {item.error}
        </p>
      ) : null}
      {compare && out && item.thumbnailUrl ? (
        <BeforeAfter
          beforeUrl={item.thumbnailUrl}
          afterBlob={out.blob}
          beforeLabel={`${t.before} · ${formatBytes(item.size)}`}
          afterLabel={`${t.after} · ${formatBytes(out.blob.size)}`}
          sliderLabel={t.compareSlider}
        />
      ) : null}
    </li>
  );
}

export function FileQueue({ items, t, onRemove, onCancel, onRetry, orderable, onReorder }: FileQueueProps) {
  if (!items.length) return null;
  return (
    <ul className={clsx('flex flex-col gap-2')} aria-label={interpolate(t.fileCount, { count: items.length })} data-testid="file-queue">
      {items.map((item, i) => (
        <Row key={item.id} item={item} index={i} count={items.length} t={t} onRemove={onRemove} onCancel={onCancel} onRetry={onRetry} orderable={orderable} onReorder={onReorder} />
      ))}
    </ul>
  );
}
