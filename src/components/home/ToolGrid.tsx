import { useDeferredValue, useId, useMemo, useState } from 'react';
import type { ToolBadge, ToolCategory, ToolStatus } from '@/tools/types';
import { Badge } from '../ui/Badge';
import { Icon } from '../ui/Icon';

export interface GridTool {
  slug: string;
  href: string;
  name: string;
  tagline: string;
  icon: string;
  category: ToolCategory;
  status: ToolStatus;
  badges: ToolBadge[];
  search: string;
}

export interface ToolGridProps {
  tools: GridTool[];
  categories: { id: ToolCategory; label: string; anchor: string }[];
  labels: { searchLabel: string; searchPlaceholder: string; noResults: string; comingSoon: string; beta: string; ai: string };
}

function ToolCard({ tool, labels }: { tool: GridTool; labels: ToolGridProps['labels'] }) {
  return (
    <li>
      <a
        href={tool.href}
        className="card group flex h-full flex-col gap-3 p-4 transition-shadow hover:shadow-pop focus-visible:shadow-pop"
        data-testid="tool-card"
        data-slug={tool.slug}
      >
        <div className="flex items-start justify-between gap-2">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary-soft text-primary transition-colors group-hover:bg-primary group-hover:text-primary-fg">
            <Icon name={tool.icon} size={22} />
          </span>
          <span className="flex flex-wrap justify-end gap-1">
            {tool.badges.includes('ai') ? <Badge tone="ai">{labels.ai}</Badge> : null}
            {tool.badges.includes('beta') ? <Badge tone="warning">{labels.beta}</Badge> : null}
            {tool.status === 'soon' ? <Badge>{labels.comingSoon}</Badge> : null}
          </span>
        </div>
        <div>
          <h3 className="text-base font-semibold">{tool.name}</h3>
          <p className="mt-1 line-clamp-2 text-sm text-fg-muted">{tool.tagline}</p>
        </div>
      </a>
    </li>
  );
}

export default function ToolGrid({ tools, categories, labels }: ToolGridProps) {
  const [query, setQuery] = useState('');
  const deferred = useDeferredValue(query);
  const inputId = useId();

  const filtered = useMemo(() => {
    const q = deferred.trim().toLowerCase();
    if (!q) return tools;
    const terms = q.split(/\s+/);
    return tools.filter((t) => terms.every((term) => t.search.includes(term)));
  }, [tools, deferred]);

  const searching = deferred.trim().length > 0;

  return (
    <div className="flex flex-col gap-8">
      <div className="relative">
        <label htmlFor={inputId} className="sr-only">
          {labels.searchLabel}
        </label>
        <Icon name="search" size={20} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-fg-subtle" />
        <input
          id={inputId}
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={labels.searchPlaceholder}
          autoComplete="off"
          className="h-12 w-full rounded-2xl border border-border-strong bg-surface pl-12 pr-4 text-base shadow-card placeholder:text-fg-subtle focus:border-primary"
          data-testid="tool-search"
        />
      </div>

      {searching ? (
        filtered.length ? (
          <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3" aria-live="polite" data-testid="search-results">
            {filtered.map((t) => (
              <ToolCard key={t.slug} tool={t} labels={labels} />
            ))}
          </ul>
        ) : (
          <p className="text-center text-fg-muted" role="status">
            {labels.noResults}
          </p>
        )
      ) : (
        categories.map((c) => {
          const list = tools.filter((t) => t.category === c.id);
          if (!list.length) return null;
          return (
            <section key={c.id} id={c.anchor} aria-labelledby={`${c.anchor}-h`} className="scroll-mt-20">
              <h2 id={`${c.anchor}-h`} className="mb-3 text-xl font-bold">
                {c.label}
              </h2>
              <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {list.map((t) => (
                  <ToolCard key={t.slug} tool={t} labels={labels} />
                ))}
              </ul>
            </section>
          );
        })
      )}
    </div>
  );
}
