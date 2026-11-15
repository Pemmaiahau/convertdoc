import { useState } from 'react';
import type { OptionsPanelProps, ProcessContext, ProcessOutput, QueueItem, ToolEngine, ToolModule } from '@/tools/types';
import { transfer } from 'comlink';
import { Input } from '@/components/ui/Field';
import { disposePdfWorkers, getPdfWorker } from '@/lib/pdf/engine';
import { throwIfAborted } from '@/lib/workers/create';
import { pdfOutput } from '../_shared/pdf-common';
import { pdfStrings } from '../_shared/pdf-strings';

export type UnlockUiOptions = Record<string, never>;

const secrets = { password: '' };

export const unlockEngine: ToolEngine<UnlockUiOptions> = {
  id: 'unlock-pdf',
  defaultOptions: {},
  async process(item: QueueItem, _options: UnlockUiOptions, ctx: ProcessContext): Promise<ProcessOutput> {
    const bytes = await item.file.arrayBuffer();
    ctx.onProgress(20);
    const out = await getPdfWorker().unlock(transfer(bytes, [bytes]), secrets.password);
    throwIfAborted(ctx.signal);
    ctx.onProgress(100);
    return pdfOutput(item, out, 'Password removed', '-unlocked');
  },
  dispose: disposePdfWorkers,
};

function Panel({ locale }: OptionsPanelProps<UnlockUiOptions>) {
  const s = pdfStrings(locale);
  const [pw, setPw] = useState(secrets.password);
  return (
    <div className="flex flex-col gap-3">
      <Input
        label={s.unlockPassword}
        type="password"
        autoComplete="current-password"
        value={pw}
        onChange={(e) => {
          setPw(e.target.value);
          secrets.password = e.target.value;
        }}
        data-testid="unlock-password"
      />
      <p className="text-xs text-fg-subtle">{s.unlockNote}</p>
    </div>
  );
}

const module: ToolModule<UnlockUiOptions> = { engine: unlockEngine, OptionsPanel: Panel };
export default module;
