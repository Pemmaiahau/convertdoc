import { useEffect, useState } from 'react';
import type { Locale } from '@/i18n';
import { getDictionary, interpolate, localePath } from '@/i18n';
import { peekSharedFiles, stashSharedFiles } from '@/lib/pwa';
import { sniffFile } from '@/lib/files/sniff';
import { formatBytes } from '@/lib/format';
import { Button } from '../ui/Button';
import { Icon } from '../ui/Icon';

export interface ShareTool {
  slug: string;
  name: string;
  icon: string;
  category: 'image' | 'pdf' | 'office';
}

/** Landing page for files shared from the OS share sheet (Android) or another tool. */
export default function ShareReceiver({ tools, locale }: { tools: ShareTool[]; locale: Locale }) {
  const dict = getDictionary(locale);
  const [files, setFiles] = useState<File[]>([]);
  const [kind, setKind] = useState<'image' | 'pdf' | 'mixed' | 'none'>('none');
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    (async () => {
      const f = await peekSharedFiles();
      setFiles(f);
      const types = await Promise.all(f.map((x) => sniffFile(x)));
      const images = types.filter((t) => t.startsWith('image/')).length;
      const pdfs = types.filter((t) => t === 'application/pdf').length;
      setKind(f.length === 0 ? 'none' : images === f.length ? 'image' : pdfs === f.length ? 'pdf' : 'mixed');
      setLoaded(true);
    })().catch(() => setLoaded(true));
  }, []);

  const candidates = tools.filter((t) => {
    if (kind === 'image') return t.category === 'image' || t.slug === 'merge-pdf' || t.slug === 'ocr';
    if (kind === 'pdf') return t.category === 'pdf' || t.slug === 'pdf-to-word' || t.slug === 'ocr';
    if (kind === 'mixed') return t.slug === 'merge-pdf';
    return false;
  });

  const open = async (slug: string) => {
    await stashSharedFiles(files);
    window.location.href = `${localePath(locale, `/${slug}`)}?shared=1`;
  };

  if (!loaded) return <p className="text-fg-subtle">…</p>;
  if (!files.length) {
    return (
      <div className="card p-6 text-center">
        <p className="text-fg-muted">{dict.share.empty}</p>
        <a href={localePath(locale, '/')} className="mt-4 inline-flex h-11 items-center rounded-xl bg-primary px-4 font-medium text-primary-fg">
          {dict.nav.allTools}
        </a>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-6" data-testid="share-receiver">
      <ul className="card divide-y divide-border">
        {files.map((f, i) => (
          <li key={i} className="flex items-center gap-3 px-4 py-2 text-sm">
            <Icon name={f.type === 'application/pdf' ? 'pdf' : 'image'} size={18} className="text-fg-subtle" />
            <span className="min-w-0 flex-1 truncate">{f.name}</span>
            <span className="text-fg-subtle">{formatBytes(f.size)}</span>
          </li>
        ))}
      </ul>
      <h2 className="text-lg font-semibold">{interpolate(dict.share.choose, { count: files.length })}</h2>
      <ul className="grid gap-2 sm:grid-cols-2">
        {candidates.map((t) => (
          <li key={t.slug}>
            <Button variant="outline" block icon={t.icon} onClick={() => open(t.slug)} className="justify-start" data-testid="share-tool" data-slug={t.slug}>
              {t.name}
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}
