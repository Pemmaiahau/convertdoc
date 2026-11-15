import { useState } from 'react';
import type { QueueItem } from '@/tools/types';
import type { Dictionary } from '@/i18n';
import { interpolate } from '@/i18n';
import { blobToFile, canShareFiles, downloadBlob, shareFiles } from '@/lib/files/download';
import { zipBlobs } from '@/lib/files/zip';
import { formatBytes, percentChange } from '@/lib/format';
import { Button } from '../ui/Button';
import { Progress } from '../ui/Progress';

export interface DownloadBarProps {
  done: QueueItem[];
  t: Dictionary['files'];
  zipName?: string;
}

export function DownloadBar({ done, t, zipName }: DownloadBarProps) {
  const [zipping, setZipping] = useState<number | null>(null);
  if (!done.length) return null;

  const outputs = done.flatMap((i) => (i.output ? [i.output, ...(i.output.extras ?? [])] : []));
  const files = outputs.map((o) => blobToFile(o.blob, o.name));
  const totalIn = done.reduce((a, i) => a + i.size, 0);
  const totalOut = outputs.reduce((a, o) => a + o.blob.size, 0);
  const delta = percentChange(totalIn, totalOut);
  const shareable = canShareFiles(files);

  const downloadZip = async () => {
    setZipping(0);
    try {
      const blob = await zipBlobs(
        outputs.map((o) => ({ name: o.name, blob: o.blob })),
        (d, total) => setZipping(Math.round((d / total) * 100)),
      );
      downloadBlob(blob, zipName ?? t.zipName);
    } finally {
      setZipping(null);
    }
  };

  return (
    <div className="card flex flex-col gap-3 p-3" data-testid="download-bar">
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <span className="font-medium">
          {interpolate(t.fileCount, { count: outputs.length })} · {formatBytes(totalOut)}
        </span>
        {delta !== 0 ? (
          <span className={delta < 0 ? 'text-success' : 'text-warning'}>
            {delta < 0 ? interpolate(t.saved, { percent: Math.abs(delta) }) : interpolate(t.larger, { percent: delta })}
          </span>
        ) : null}
      </div>
      {zipping != null ? <Progress value={zipping} label={t.downloadAll} showValue /> : null}
      <div className="flex flex-col gap-2 sm:flex-row">
        {outputs.length === 1 ? (
          <Button icon="download" block onClick={() => downloadBlob(outputs[0]!.blob, outputs[0]!.name)} data-testid="download-all">
            {t.download}
          </Button>
        ) : (
          <Button icon="zip" block onClick={downloadZip} loading={zipping != null} data-testid="download-all">
            {t.downloadAll}
          </Button>
        )}
        {shareable ? (
          <Button variant="outline" icon="share" block onClick={() => shareFiles(files)} data-testid="share">
            {t.share}
          </Button>
        ) : null}
      </div>
    </div>
  );
}
