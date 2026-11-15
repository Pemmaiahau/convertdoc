import type { OptionsPanelProps, ProcessContext, ProcessOutput, QueueItem, ToolEngine, ToolModule } from '@/tools/types';
import { convertItem } from '../_shared/office-common';
import { officeStrings } from '../_shared/office-strings';
import { PathFields } from '../_shared/OfficeFields';

export interface WordToPdfOptions {
  path: 'vector' | 'direct';
  scale: number;
  quality: number;
}

export const defaultWordToPdfOptions: WordToPdfOptions = { path: 'vector', scale: 2, quality: 85 };

export const wordToPdfEngine: ToolEngine<WordToPdfOptions> = {
  id: 'word-to-pdf',
  defaultOptions: defaultWordToPdfOptions,
  async process(item: QueueItem, options: WordToPdfOptions, ctx: ProcessContext): Promise<ProcessOutput> {
    const o = { ...defaultWordToPdfOptions, ...options };
    return convertItem(item, ['docx'], o.path === 'vector' ? 'html' : 'pdf', { path: o.path, scale: o.scale, quality: o.quality }, ctx);
  },
};

function Panel({ options, onChange, locale }: OptionsPanelProps<WordToPdfOptions>) {
  const s = officeStrings(locale);
  const o = { ...defaultWordToPdfOptions, ...options };
  return <PathFields path={o.path} scale={o.scale} quality={o.quality} onChange={(n) => onChange({ ...o, ...n })} s={s} />;
}

const module: ToolModule<WordToPdfOptions> = { engine: wordToPdfEngine, OptionsPanel: Panel };
export default module;
