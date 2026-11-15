import type { OptionsPanelProps, ProcessContext, ProcessOutput, QueueItem, ToolEngine, ToolModule } from '@/tools/types';
import { convertItem } from '../_shared/office-common';
import { officeStrings } from '../_shared/office-strings';

export type PptxOptions = Record<string, never>;

export const pptxEngine: ToolEngine<PptxOptions> = {
  id: 'powerpoint-to-pdf',
  defaultOptions: {},
  async process(item: QueueItem, _options: PptxOptions, ctx: ProcessContext): Promise<ProcessOutput> {
    return convertItem(item, ['pptx'], 'pdf', {}, ctx);
  },
};

function Panel({ locale }: OptionsPanelProps<PptxOptions>) {
  const s = officeStrings(locale);
  return (
    <div className="flex flex-col gap-2 text-xs text-fg-subtle">
      <p>{s.slidesNote}</p>
      <p>{s.honesty}</p>
    </div>
  );
}

const module: ToolModule<PptxOptions> = { engine: pptxEngine, OptionsPanel: Panel };
export default module;
