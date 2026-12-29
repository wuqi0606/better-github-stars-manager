import type { FilterState } from '@/ui/filter-store';
import { X } from 'lucide-react';
import { Badge } from '@/ui/shadcn/badge';
import { cn } from '@/lib/utils';
import { useI18n } from '@/i18n';
import { getLockedRegionProps } from '@/ui/interaction-lock';

export function ActiveFilterChips({
  f,
  count,
  interactionLocked = false,
  compact = false,
}: {
  f: FilterState;
  count: number;
  interactionLocked?: boolean;
  /** Single-line variant for the fixed-height Stars context bar. */
  compact?: boolean;
}) {
  const { m } = useI18n();
  const active: { label: string; clear: () => void; kind: 'lang' | 'tag' | 'special' }[] = [];
  for (const lang of f.languages) {
    active.push({ label: lang, clear: () => f.toggleLanguage(lang), kind: 'lang' });
  }
  for (const tag of f.tags) {
    active.push({ label: tag, clear: () => f.toggleTag(tag), kind: 'tag' });
  }
  if (f.onlyFavorite) active.push({ label: m.activeFilters.onlyFavorite, clear: () => f.setOnlyFavorite(false), kind: 'special' });
  if (f.onlyUntagged) active.push({ label: m.activeFilters.onlyUntagged, clear: () => f.setOnlyUntagged(false), kind: 'special' });
  if (f.onlyArchived) active.push({ label: m.activeFilters.onlyArchived, clear: () => f.setOnlyArchived(false), kind: 'special' });
  if (f.onlyOwned) active.push({ label: m.activeFilters.onlyOwned, clear: () => f.setOnlyOwned(false), kind: 'special' });

  if (compact) {
    return (
      <div
        className={cn('no-scrollbar flex min-w-0 items-center gap-1.5 overflow-x-auto whitespace-nowrap', {
          'opacity-55': interactionLocked,
        })}
        {...getLockedRegionProps(interactionLocked)}
      >
        {active.map((a, i) => (
          <button
            key={`${a.label}-${i}`}
            type="button"
            disabled={interactionLocked}
            onClick={a.clear}
            title={m.activeFilters.clearOne}
            className={cn(
              'inline-flex h-6 shrink-0 items-center gap-1 rounded-full pl-2 pr-1 text-xs font-medium transition-colors disabled:pointer-events-none',
              {
                'bg-muted text-foreground hover:bg-muted/80': a.kind === 'lang',
                'bg-warning/10 text-warning hover:bg-warning/15': a.kind === 'special',
                'bg-primary/10 text-foreground ring-1 ring-inset ring-primary/15 hover:bg-primary/15': a.kind === 'tag',
              },
            )}
          >
            {a.label}
            <span className="grid size-4 place-items-center rounded-full text-muted-foreground hover:bg-primary/15 hover:text-foreground">
              <X className="size-3" aria-hidden="true" />
            </span>
          </button>
        ))}
        <button
          type="button"
          disabled={interactionLocked}
          onClick={() => f.resetFilters()}
          className="ml-1 shrink-0 rounded px-1.5 py-1 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-60"
          title={m.activeFilters.clearAll}
        >
          {m.activeFilters.clearAll}
        </button>
      </div>
    );
  }

  return (
    <div
      className={cn('flex flex-wrap items-center gap-1 bg-muted/30 px-3 py-1', {
        'opacity-55': interactionLocked,
      })}
      {...getLockedRegionProps(interactionLocked)}
    >
      <span className="gsm-muted-count mr-1">{m.activeFilters.summary(count)}</span>
      {active.map((a, i) => (
        <button key={`${a.label}-${i}`} disabled={interactionLocked} onClick={a.clear} title={m.activeFilters.clearOne}>
          <Badge
            variant={a.kind === 'tag' ? 'default' : 'secondary'}
            className={cn(
              'cursor-pointer gap-1 hover:opacity-80',
              { 'border-warning/40 bg-warning/10 text-warning': a.kind === 'special' },
            )}
          >
            {a.label}
            <X className="size-3 opacity-60" />
          </Badge>
        </button>
      ))}
      <button
        disabled={interactionLocked}
        onClick={() => f.resetFilters()}
        className="gsm-helper-text ml-1 underline hover:text-foreground disabled:no-underline disabled:opacity-70"
        title={m.activeFilters.clearAll}
      >
        {m.activeFilters.clearAll}
      </button>
    </div>
  );
}
