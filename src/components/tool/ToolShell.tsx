import { useCallback, useEffect, useMemo, useState } from 'react';
import type { AcceptSpec, ToolLimits, ToolModule, ToolStatus } from '@/tools/types';
import { toolLoaders } from '@/tools/loaders';
import { getDictionary, interpolate, type Locale } from '@/i18n';
import { useQueue, selectDone } from '@/lib/files/queue';
import { validateFile, type RejectReason } from '@/lib/files/validate';
import { exceedsMemoryBudget } from '@/lib/files/memory';
import { formatBytes } from '@/lib/format';
import { DEFAULT_NAME_PATTERN } from '@/lib/filename';
import { useSettings } from '@/lib/settings/useSettings';
import { effectiveLimits } from '@/lib/env';
import { clearSharedFiles, takeSharedFiles } from '@/lib/pwa';
import { officeStrings } from '@/tools/_shared/office-strings';
import { Alert } from '../ui/Alert';
import { Button } from '../ui/Button';
import { Input } from '../ui/Field';
import { Icon } from '../ui/Icon';
import { Progress } from '../ui/Progress';
import { LiveRegion } from '../ui/VisuallyHidden';
import { DownloadBar } from '../files/DownloadBar';
import { FileDrop } from '../files/FileDrop';
import { FileQueue } from '../files/FileQueue';

export interface ToolShellProps {
  slug: string;
  name: string;
  status: ToolStatus;
  accept: AcceptSpec;
  limits: ToolLimits;
  multiFile: boolean;
  ordered?: boolean;
  category: 'image' | 'pdf' | 'office';
  locale: Locale;
}

interface SharedSettings {
  namePattern: string;
}

type Notice = { id: number; tone: 'warning' | 'danger' | 'info'; text: string };

export default function ToolShell(props: ToolShellProps) {
  const { slug, status, accept, multiFile, ordered, category, locale } = props;
  const dict = getDictionary(locale);
  const t = dict.files;
  const limits = useMemo(() => effectiveLimits(props.limits), [props.limits]);

  const items = useQueue((s) => s.items);
  const running = useQueue((s) => s.running);
  const overall = useQueue((s) => s.overall);
  const add = useQueue((s) => s.add);
  const remove = useQueue((s) => s.remove);
  const clear = useQueue((s) => s.clear);
  const cancel = useQueue((s) => s.cancel);
  const cancelAll = useQueue((s) => s.cancelAll);
  const retry = useQueue((s) => s.retry);
  const run = useQueue((s) => s.run);
  const reorder = useQueue((s) => s.reorder);

  // Derived lists (zustand v5 needs stable snapshots, so derive from `items`).
  const done = useMemo(() => items.filter((i) => i.status === 'done' && i.output), [items]);
  const queued = useMemo(() => items.filter((i) => i.status === 'queued'), [items]);
  const failed = useMemo(() => items.filter((i) => i.status === 'error' || i.status === 'cancelled'), [items]);

  const [shared, setShared, resetShared] = useSettings<SharedSettings>('naming', { namePattern: DEFAULT_NAME_PATTERN });
  const [mod, setMod] = useState<ToolModule | null>(null);
  const [options, setOptions, resetOptions] = useSettings<Record<string, unknown>>(`tool:${slug}`, {});
  const [notices, setNotices] = useState<Notice[]>([]);
  const [announce, setAnnounce] = useState('');

  // Load the tool module lazily (falls back to the pass-through engine).
  useEffect(() => {
    let alive = true;
    const loader = toolLoaders[slug];
    const p = loader
      ? loader()
      : import('@/lib/workers/passthrough-engine').then((m) => ({ default: { engine: m.passthroughEngine } as unknown as ToolModule }));
    p.then((m) => {
      if (alive) setMod(m.default);
    }).catch((err) => pushNotice('danger', err instanceof Error ? err.message : dict.errors.generic));
    return () => {
      alive = false;
      clear();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug]);

  const pushNotice = useCallback((tone: Notice['tone'], text: string) => {
    setNotices((n) => [...n.slice(-4), { id: Date.now() + Math.random(), tone, text }]);
  }, []);

  const reasonText = (reason: RejectReason, file: File) => {
    if (category === 'office' && (reason === 'unsupported' || reason === 'corrupted')) {
      const ext = file.name.slice(file.name.lastIndexOf('.')).toLowerCase();
      const os = officeStrings(locale);
      if (/^\.(doc|xls|ppt|odt|ods|odp|rtf|pages|numbers|key|wps)$/.test(ext)) {
        const target = accept.ext.includes('.docx') ? '.docx' : accept.ext.includes('.xlsx') ? '.xlsx' : accept.ext.includes('.pptx') ? '.pptx' : accept.ext[0] ?? '';
        return interpolate(os.legacy, { name: file.name, target });
      }
    }
    switch (reason) {
      case 'too-large':
        return interpolate(t.tooLarge, { name: file.name, size: formatBytes(file.size), maxSize: formatBytes(limits.maxFileSize, 0) });
      case 'unsupported':
        return interpolate(t.unsupported, { name: file.name });
      case 'password-protected':
        return interpolate(t.passwordProtected, { name: file.name });
      default:
        return interpolate(t.corrupted, { name: file.name });
    }
  };

  const onFiles = useCallback(
    async (files: File[]) => {
      const room = multiFile ? limits.maxFiles - items.length : 1;
      let picked = files;
      if (picked.length > room) {
        picked = picked.slice(0, Math.max(0, room));
        pushNotice('warning', interpolate(t.tooManyFiles, { maxFiles: limits.maxFiles }));
      }
      const accepted: File[] = [];
      for (const f of picked) {
        const v = await validateFile(f, accept, limits, { allowEncryptedPdf: slug === 'unlock-pdf' });
        if (v.ok) accepted.push(f);
        else pushNotice('danger', reasonText(v.reason!, f));
      }
      if (!accepted.length) return;
      if (!multiFile) clear();
      add(accepted);
      const total = [...items, ...accepted].reduce((a, f) => a + f.size, 0);
      if (exceedsMemoryBudget(total)) pushNotice('warning', interpolate(t.memoryWarning, { size: formatBytes(total) }));
      setAnnounce(interpolate(t.fileCount, { count: items.length + accepted.length }));
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [items, limits, accept, multiFile, slug, add, clear, pushNotice],
  );

  // Files handed over from the share sheet / share chooser (?shared=1).
  useEffect(() => {
    if (!mod) return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('shared') !== '1') return;
    takeSharedFiles()
      .then(async (files) => {
        if (files.length) await onFiles(files);
        await clearSharedFiles();
        params.delete('shared');
        const qs = params.toString();
        window.history.replaceState(null, '', window.location.pathname + (qs ? `?${qs}` : ''));
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mod]);

  const start = async () => {
    if (!mod) return;
    const opts = { ...(mod.engine.defaultOptions as Record<string, unknown>), ...options };
    setAnnounce(t.processing);
    await run(mod.engine, opts, shared.namePattern || DEFAULT_NAME_PATTERN);
    const s = useQueue.getState();
    setAnnounce(interpolate(t.overallProgress, { done: selectDone(s).length, total: s.items.length }));
  };

  const OptionsPanel = mod?.OptionsPanel;
  const mergedOptions = useMemo(
    () => ({ ...((mod?.engine.defaultOptions as Record<string, unknown>) ?? {}), ...options }),
    [mod, options],
  );

  return (
    <section className="flex flex-col gap-4 pb-bottom-nav md:pb-0" aria-label={props.name} data-testid="tool-shell">
      <LiveRegion>{announce}</LiveRegion>

      {status === 'soon' ? (
        <Alert tone="info">
          <span className="font-medium">{dict.home.comingSoon}.</span> {dict.tool.engineSoon}
        </Alert>
      ) : null}

      {notices.map((n) => (
        <Alert key={n.id} tone={n.tone} onDismiss={() => setNotices((all) => all.filter((x) => x.id !== n.id))} dismissLabel={t.remove}>
          {n.text}
        </Alert>
      ))}

      <FileDrop
        accept={accept}
        limits={limits}
        multiple={multiFile}
        onFiles={onFiles}
        t={t}
        compact={items.length > 0}
        camera={category === 'image' || slug === 'ocr'}
        onError={(m) => pushNotice('danger', m)}
      />

      {items.length > 0 ? (
        <div className={mod?.wide ? 'flex flex-col gap-4' : 'grid gap-4 lg:grid-cols-[1fr_20rem] lg:items-start'}>
          {mod?.wide && OptionsPanel ? (
            <div className="card min-w-0 p-3 sm:p-4">
              <OptionsPanel options={mergedOptions} onChange={(next) => setOptions(next)} items={items} locale={locale} />
            </div>
          ) : null}
          <div className="flex min-w-0 flex-col gap-3">
            <div className="flex items-center justify-between text-sm text-fg-muted">
              <span>
                {interpolate(t.fileCount, { count: items.length })} · {interpolate(t.totalSize, { size: formatBytes(items.reduce((a, i) => a + i.size, 0)) })}
              </span>
              <Button variant="ghost" size="sm" icon="trash" onClick={clear} disabled={running}>
                {t.clearAll}
              </Button>
            </div>
            {running ? <Progress value={overall} label={interpolate(t.progress, { percent: overall })} showValue size="md" /> : null}
            <FileQueue items={items} t={t} onRemove={remove} onCancel={cancel} onRetry={(id) => retry(id)} orderable={ordered && !running} onReorder={reorder} />
            <DownloadBar done={done} t={t} zipName={`pixelfit-${slug}.zip`} />
          </div>

          <aside className="card flex flex-col gap-4 p-4" aria-label={dict.tool.settings}>
            <h2 className="flex items-center gap-2 text-sm font-semibold">
              <Icon name="settings" size={16} /> {dict.tool.settings}
            </h2>
            {OptionsPanel && !mod?.wide ? (
              <OptionsPanel options={mergedOptions} onChange={(next) => setOptions(next)} items={items} locale={locale} />
            ) : null}
            <Input
              label={t.namePattern}
              value={shared.namePattern}
              onChange={(e) => setShared({ namePattern: e.target.value })}
              help={t.namePatternHelp}
              spellCheck={false}
              autoCapitalize="off"
              data-testid="name-pattern"
            />
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-fg-subtle">{t.settingsSaved}</span>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  resetShared();
                  resetOptions();
                }}
              >
                {t.resetSettings}
              </Button>
            </div>
          </aside>
        </div>
      ) : (
        <p className="text-center text-sm text-fg-subtle">{t.emptyQueue}</p>
      )}

      {/* Action bar: sticky bottom on mobile, inline on desktop */}
      {items.length > 0 ? (
        <div className="safe-bottom fixed inset-x-0 bottom-0 z-40 border-t border-border bg-surface/95 p-3 backdrop-blur md:static md:border-0 md:bg-transparent md:p-0 md:backdrop-blur-0">
          <div className="container-page flex gap-2 md:px-0">
            {running ? (
              <Button variant="danger" icon="x" block onClick={cancelAll} data-testid="cancel-all">
                {t.cancel}
              </Button>
            ) : (
              <>
                {failed.length ? (
                  <Button variant="outline" icon="refresh" onClick={() => retry()} data-testid="retry-all">
                    {t.retryAll}
                  </Button>
                ) : null}
                <Button
                  icon="sparkles"
                  size="lg"
                  block
                  disabled={!mod || queued.length === 0}
                  onClick={start}
                  data-testid="process"
                >
                  {queued.length === 1 ? t.processOne : interpolate(t.processAll, { count: queued.length })}
                </Button>
              </>
            )}
          </div>
        </div>
      ) : null}
    </section>
  );
}
