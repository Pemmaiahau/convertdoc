import { useEffect, useState } from 'react';
import { getThemeMode, setThemeMode, type ThemeMode } from '@/lib/theme';
import { Icon } from '../ui/Icon';

const ORDER: ThemeMode[] = ['light', 'dark', 'system'];
const ICON: Record<ThemeMode, string> = { light: 'sun', dark: 'moon', system: 'monitor' };

export default function ThemeToggle({ labels }: { labels: Record<'theme' | ThemeMode, string> }) {
  const [mode, setMode] = useState<ThemeMode>('system');
  useEffect(() => setMode(getThemeMode()), []);

  const next = ORDER[(ORDER.indexOf(mode) + 1) % ORDER.length]!;
  return (
    <button
      type="button"
      className="touch-target inline-flex items-center justify-center rounded-xl text-fg-muted hover:bg-surface-2 hover:text-fg"
      aria-label={`${labels.theme}: ${labels[mode]}`}
      title={`${labels.theme}: ${labels[mode]}`}
      data-testid="theme-toggle"
      data-mode={mode}
      onClick={() => {
        setThemeMode(next);
        setMode(next);
      }}
    >
      <Icon name={ICON[mode]} size={20} />
    </button>
  );
}
