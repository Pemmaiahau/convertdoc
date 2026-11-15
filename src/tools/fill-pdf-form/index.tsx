import { useEffect, useState } from 'react';
import { transfer } from 'comlink';
import type { OptionsPanelProps, ProcessContext, ProcessOutput, QueueItem, ToolEngine, ToolModule } from '@/tools/types';
import { Input, Select, Switch } from '@/components/ui/Field';
import { interpolate } from '@/i18n';
import { disposePdfWorkers, getPdfWorker } from '@/lib/pdf/engine';
import type { FormField, FormValue } from '@/lib/pdf/types';
import { throwIfAborted } from '@/lib/workers/create';
import { pdfOutput } from '../_shared/pdf-common';
import { extrasStrings } from '../_shared/extras-strings';

export interface FillFormOptions {
  flatten: boolean;
}

/** Field values are personal data: kept in memory only, never persisted. */
const values = new Map<string, Record<string, FormValue>>();
const fieldCache = new WeakMap<File, Promise<FormField[]>>();

function fieldsFor(file: File): Promise<FormField[]> {
  let p = fieldCache.get(file);
  if (!p) {
    p = file.arrayBuffer().then((b) => getPdfWorker().formFields(transfer(b, [b])));
    fieldCache.set(file, p);
  }
  return p;
}

export const fillFormEngine: ToolEngine<FillFormOptions> = {
  id: 'fill-pdf-form',
  defaultOptions: { flatten: false },
  async process(item: QueueItem, options: FillFormOptions, ctx: ProcessContext): Promise<ProcessOutput> {
    const fields = await fieldsFor(item.file);
    if (!fields.length) throw new Error('This PDF has no fillable form fields.');
    const vals = values.get(item.id) ?? {};
    const bytes = await item.file.arrayBuffer();
    ctx.onProgress(30);
    const out = await getPdfWorker().fillForm(transfer(bytes, [bytes]), vals, !!options.flatten);
    throwIfAborted(ctx.signal);
    ctx.onProgress(100);
    return pdfOutput(item, out, `${Object.keys(vals).length} field${Object.keys(vals).length === 1 ? '' : 's'} filled${options.flatten ? ' · flattened' : ''}`, '-filled');
  },
  dispose: disposePdfWorkers,
};

function Panel({ options, onChange, items, locale }: OptionsPanelProps<FillFormOptions>) {
  const s = extrasStrings(locale);
  const item = items[0];
  const [fields, setFields] = useState<FormField[] | null>(null);
  const [vals, setVals] = useState<Record<string, FormValue>>({});

  useEffect(() => {
    if (!item) return;
    setFields(null);
    fieldsFor(item.file)
      .then((f) => {
        setFields(f);
        const initial: Record<string, FormValue> = {};
        for (const field of f) initial[field.name] = field.value;
        const merged = { ...initial, ...(values.get(item.id) ?? {}) };
        values.set(item.id, merged);
        setVals(merged);
      })
      .catch(() => setFields([]));
  }, [item]);

  const set = (name: string, v: FormValue) => {
    if (!item) return;
    const next = { ...vals, [name]: v };
    values.set(item.id, next);
    setVals(next);
  };

  if (!item) return null;
  if (!fields) return <p className="text-xs text-fg-subtle">{s.formLoading}</p>;
  if (!fields.length)
    return (
      <p className="text-sm text-fg-muted" data-testid="form-none">
        {s.formNone}
      </p>
    );
  return (
    <div className="flex flex-col gap-3" data-testid="form-fields">
      <p className="text-xs text-fg-subtle">{interpolate(s.formFields, { count: fields.length })}</p>
      {fields.map((f) => {
        const label = `${f.name}${f.readOnly ? ` (${s.formReadOnly})` : ''}`;
        const v = vals[f.name];
        switch (f.type) {
          case 'text':
            return f.multiline ? (
              <label key={f.name} className="flex flex-col gap-1.5 text-sm font-medium">
                {label}
                <textarea
                  className="min-h-24 rounded-xl border border-border-strong bg-surface p-3 text-sm font-normal"
                  value={String(v ?? '')}
                  maxLength={f.maxLength}
                  disabled={f.readOnly}
                  onChange={(e) => set(f.name, e.target.value)}
                  data-field={f.name}
                />
              </label>
            ) : (
              <Input key={f.name} label={label} value={String(v ?? '')} maxLength={f.maxLength} disabled={f.readOnly} onChange={(e) => set(f.name, e.target.value)} data-field={f.name} />
            );
          case 'checkbox':
            return <Switch key={f.name} label={label} checked={!!v} disabled={f.readOnly} onChange={(c) => set(f.name, c)} data-testid={`field-${f.name}`} />;
          case 'radio':
          case 'dropdown':
            return (
              <Select
                key={f.name}
                label={label}
                value={String(v ?? '')}
                disabled={f.readOnly}
                options={[{ value: '', label: s.formChoose }, ...f.options.map((o) => ({ value: o, label: o }))]}
                onChange={(e) => set(f.name, e.target.value)}
                data-field={f.name}
              />
            );
          case 'optionlist':
            return (
              <label key={f.name} className="flex flex-col gap-1.5 text-sm font-medium">
                {label}
                <select
                  multiple
                  className="min-h-24 rounded-xl border border-border-strong bg-surface p-2 text-sm"
                  value={Array.isArray(v) ? v : []}
                  disabled={f.readOnly}
                  onChange={(e) => set(f.name, Array.from(e.target.selectedOptions).map((o) => o.value))}
                  data-field={f.name}
                >
                  {f.options.map((o) => (
                    <option key={o} value={o}>
                      {o}
                    </option>
                  ))}
                </select>
              </label>
            );
        }
      })}
      <Switch label={s.formFlatten} help={s.formFlattenHelp} checked={!!options.flatten} onChange={(c) => onChange({ flatten: c })} data-testid="form-flatten" />
      <p className="text-xs text-fg-subtle">{s.formLatin}</p>
    </div>
  );
}

const module: ToolModule<FillFormOptions> = { engine: fillFormEngine, OptionsPanel: Panel };
export default module;
