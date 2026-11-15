import { useState } from 'react';
import type { OptionsPanelProps, ProcessContext, ProcessOutput, QueueItem, ToolEngine, ToolModule } from '@/tools/types';
import { transfer } from 'comlink';
import { Input, Switch } from '@/components/ui/Field';
import { disposePdfWorkers, getPdfWorker } from '@/lib/pdf/engine';
import { throwIfAborted } from '@/lib/workers/create';
import { pdfOutput } from '../_shared/pdf-common';
import { pdfStrings } from '../_shared/pdf-strings';

/** Permissions persist; passwords live only in memory for the session. */
export interface ProtectUiOptions {
  allowPrint: boolean;
  allowCopy: boolean;
  allowModify: boolean;
  allowAnnotate: boolean;
}

export const defaultProtectOptions: ProtectUiOptions = { allowPrint: true, allowCopy: false, allowModify: false, allowAnnotate: false };

const secrets = { userPassword: '', ownerPassword: '' };

export const protectEngine: ToolEngine<ProtectUiOptions> = {
  id: 'protect-pdf',
  defaultOptions: defaultProtectOptions,
  async process(item: QueueItem, options: ProtectUiOptions, ctx: ProcessContext): Promise<ProcessOutput> {
    const o = { ...defaultProtectOptions, ...options };
    if (!secrets.userPassword) throw new Error('Enter a password to protect the PDF.');
    const bytes = await item.file.arrayBuffer();
    ctx.onProgress(20);
    const out = await getPdfWorker().protect(transfer(bytes, [bytes]), {
      userPassword: secrets.userPassword,
      ownerPassword: secrets.ownerPassword || secrets.userPassword,
      allowPrint: o.allowPrint,
      allowCopy: o.allowCopy,
      allowModify: o.allowModify,
      allowAnnotate: o.allowAnnotate,
    });
    throwIfAborted(ctx.signal);
    ctx.onProgress(100);
    return pdfOutput(item, out, 'AES-256 encrypted', '-protected');
  },
  dispose: disposePdfWorkers,
};

function Panel({ options, onChange, locale }: OptionsPanelProps<ProtectUiOptions>) {
  const s = pdfStrings(locale);
  const o = { ...defaultProtectOptions, ...options };
  const set = (patch: Partial<ProtectUiOptions>) => onChange({ ...o, ...patch });
  const [user, setUser] = useState(secrets.userPassword);
  const [owner, setOwner] = useState(secrets.ownerPassword);
  return (
    <div className="flex flex-col gap-4">
      <Input
        label={s.userPassword}
        type="password"
        autoComplete="new-password"
        value={user}
        onChange={(e) => {
          setUser(e.target.value);
          secrets.userPassword = e.target.value;
        }}
        error={user ? undefined : s.passwordRequired}
        data-testid="user-password"
      />
      <Input
        label={s.ownerPassword}
        type="password"
        autoComplete="new-password"
        value={owner}
        onChange={(e) => {
          setOwner(e.target.value);
          secrets.ownerPassword = e.target.value;
        }}
        help={s.ownerHelp}
      />
      <fieldset className="flex flex-col gap-2">
        <legend className="text-sm font-medium">{s.permissions}</legend>
        <Switch label={s.allowPrint} checked={o.allowPrint} onChange={(v) => set({ allowPrint: v })} />
        <Switch label={s.allowCopy} checked={o.allowCopy} onChange={(v) => set({ allowCopy: v })} />
        <Switch label={s.allowModify} checked={o.allowModify} onChange={(v) => set({ allowModify: v })} />
        <Switch label={s.allowAnnotate} checked={o.allowAnnotate} onChange={(v) => set({ allowAnnotate: v })} />
      </fieldset>
      <p className="text-xs text-fg-subtle">{s.passwordNote}</p>
    </div>
  );
}

const module: ToolModule<ProtectUiOptions> = { engine: protectEngine, OptionsPanel: Panel };
export default module;
