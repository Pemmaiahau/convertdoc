import { useEffect, useState } from 'react';
import type { OptionsPanelProps, ProcessContext, ProcessOutput, QueueItem, ToolEngine, ToolModule } from '@/tools/types';
import { disposeImageWorkers, processImage, readExif } from '@/lib/image/engine';
import type { ImageJob } from '@/lib/image/types';
import { Segmented } from '@/components/ui/Field';
import { buildOutputSpec, DEFAULT_OUTPUT_OPTIONS } from '../_shared/output';
import { toolStrings } from '../_shared/strings';
import { ExifTable } from './ExifTable';

export interface ExifOptions {
  mode: 'remove' | 'view';
}

export const defaultExifOptions: ExifOptions = { mode: 'remove' };

export const exifEngine: ToolEngine<ExifOptions> = {
  id: 'exif-remover',
  defaultOptions: defaultExifOptions,
  async process(item: QueueItem, options: ExifOptions, ctx: ProcessContext): Promise<ProcessOutput> {
    if (options.mode === 'view') {
      ctx.onProgress(100);
      return { blob: item.file, name: item.name, width: item.width, height: item.height, note: 'Unchanged' };
    }
    const job: ImageJob = {
      autoOrient: true,
      rotate: 0,
      flipH: false,
      flipV: false,
      output: buildOutputSpec({ ...DEFAULT_OUTPUT_OPTIONS, quality: 92, stripMetadata: true }, item),
      frames: 'all',
      stripMetadata: true,
      losslessStripOnly: true,
    };
    const out = await processImage(item, job, ctx);
    return { ...out, width: out.width ?? item.width, height: out.height ?? item.height, note: 'Metadata removed' };
  },
  dispose: disposeImageWorkers,
};

function ExifOptionsPanel({ options, onChange, items, locale }: OptionsPanelProps<ExifOptions>) {
  const s = toolStrings(locale);
  const o = { ...defaultExifOptions, ...options };
  const [data, setData] = useState<Record<string, Awaited<ReturnType<typeof readExif>> | 'loading' | 'error'>>({});

  useEffect(() => {
    for (const it of items) {
      if (data[it.id]) continue;
      setData((d) => ({ ...d, [it.id]: 'loading' }));
      readExif(it.file)
        .then((r) => setData((d) => ({ ...d, [it.id]: r })))
        .catch(() => setData((d) => ({ ...d, [it.id]: 'error' })));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items]);

  return (
    <div className="flex flex-col gap-4">
      <Segmented
        label={s.exifMode}
        value={o.mode}
        onChange={(mode) => onChange({ ...o, mode })}
        options={[
          { value: 'remove', label: s.exifRemove },
          { value: 'view', label: s.exifView },
        ]}
      />
      <p className="text-xs text-fg-subtle">{s.exifLossless}</p>
      <div className="flex flex-col gap-3">
        {items.map((it) => (
          <ExifTable key={it.id} name={it.name} result={data[it.id]} s={s} />
        ))}
      </div>
    </div>
  );
}

const module: ToolModule<ExifOptions> = { engine: exifEngine, OptionsPanel: ExifOptionsPanel };
export default module;
