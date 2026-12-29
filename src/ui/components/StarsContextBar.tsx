import type { FilterState } from '@/ui/filter-store';
import { ActiveFilterChips } from '@/ui/components/ActiveFilterChips';
import { Spinner } from '@/ui/shadcn/spinner';
import { useI18n } from '@/i18n';
import { cn } from '@/lib/utils';
import { getLockedRegionProps } from '@/ui/interaction-lock';

/**
 * Fixed-height third row for Stars: current filter scope and result count.
 */
export function StarsContextBar({
  f,
  count,
  total,
  loading = false,
  hasActiveFilter,
  interactionLocked = false,
}: {
  f: FilterState;
  count: number;
  total: number;
  loading?: boolean;
  hasActiveFilter: boolean;
  interactionLocked?: boolean;
}) {
  const { m } = useI18n();
  const showFilterState = hasActiveFilter || f.query.trim().length > 0;

  return (
    <div className="relative border-b border-border/70 bg-card" data-testid="bulk-unstar-toolbar">
      <div
        className={cn('flex h-11 w-full min-w-0 items-center gap-2 px-3 text-xs', {
          'opacity-55': interactionLocked,
        })}
        {...getLockedRegionProps(interactionLocked)}
      >
        {showFilterState ? (
          <>
            <div className="min-w-0 flex-1">
              <ActiveFilterChips f={f} count={count} interactionLocked={interactionLocked} compact />
            </div>
            <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
              {m.toolbar.filteredCountLabel} <strong className="font-semibold text-foreground">{count}</strong> / {total}
            </span>
          </>
        ) : (
          <>
            <span className="shrink-0 text-[13px] font-semibold tracking-[-0.01em] text-foreground">
              {m.toolbar.allRepositories}
            </span>
            <span className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-muted px-1.5 text-[11px] font-medium tabular-nums text-muted-foreground">
              {loading && total === 0 ? <Spinner className="size-3" /> : total}
            </span>
            <div className="min-w-0 flex-1" />
          </>
        )}
      </div>
    </div>
  );
}