import { useEffect, useState } from 'react';
import type { Locale } from '@/i18n';
import { getDictionary, interpolate } from '@/i18n';
import { cacheAllTools, isStandalone, offlineStatus, onInstallAvailable, promptInstall, swSupported } from '@/lib/pwa';
import { Button } from '../ui/Button';
import { Progress } from '../ui/Progress';
import { Alert } from '../ui/Alert';

/** Install button + "make all tools available offline" with live status. */
export default function AppControls({ locale, compact = false }: { locale: Locale; compact?: boolean }) {
  const t = getDictionary(locale).pwa;
  const [installable, setInstallable] = useState(false);
  const [standalone, setStandalone] = useState(false);
  const [status, setStatus] = useState<{ cached: number; total: number } | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string>();
  const [updateReady, setUpdateReady] = useState(false);

  useEffect(() => {
    setStandalone(isStandalone());
    const off = onInstallAvailable(setInstallable);
    offlineStatus().then((s) => s && setStatus(s));
    const onUpdate = () => setUpdateReady(true);
    window.addEventListener('pf-sw-update', onUpdate);
    if (document.documentElement.getAttribute('data-pf-update') === 'ready') setUpdateReady(true);
    return () => {
      off();
      window.removeEventListener('pf-sw-update', onUpdate);
    };
  }, []);

  const downloadAll = async () => {
    setError(undefined);
    setProgress(0);
    try {
      await cacheAllTools((done, total) => setProgress(Math.round((done / total) * 100)));
      const s = await offlineStatus();
      if (s) setStatus(s);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setProgress(null);
    }
  };

  if (compact) {
    if (!installable) return null;
    return (
      <Button size="sm" variant="outline" icon="download" onClick={() => promptInstall()} data-testid="install-app">
        {t.install}
      </Button>
    );
  }

  const complete = status && status.total > 0 && status.cached >= status.total;
  return (
    <div className="card flex flex-col gap-3 p-4" data-testid="app-controls">
      {updateReady ? (
        <Alert tone="info">
          {t.updateReady}{' '}
          <button type="button" className="font-semibold underline" onClick={() => window.location.reload()}>
            {t.reload}
          </button>
        </Alert>
      ) : null}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="font-semibold">{t.installTitle}</p>
          <p className="text-sm text-fg-muted">{standalone ? t.installed : installable ? t.installHelp : t.installManual}</p>
        </div>
        {installable ? (
          <Button icon="download" onClick={() => promptInstall()} data-testid="install-app">
            {t.install}
          </Button>
        ) : null}
      </div>
      <hr className="border-border" />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="font-semibold">{t.offlineTitle}</p>
          <p className="text-sm text-fg-muted" data-testid="offline-status">
            {!swSupported() ? t.offlineUnsupported : status ? (complete ? t.offlineComplete : interpolate(t.offlineStatus, { cached: status.cached, total: status.total })) : t.offlineChecking}
          </p>
        </div>
        {swSupported() && !complete ? (
          <Button variant="outline" icon="offline" onClick={downloadAll} loading={progress != null} data-testid="cache-all">
            {t.downloadAll}
          </Button>
        ) : null}
      </div>
      {progress != null ? <Progress value={progress} label={t.downloadAll} showValue /> : null}
      {error ? <Alert tone="danger">{error}</Alert> : null}
    </div>
  );
}
