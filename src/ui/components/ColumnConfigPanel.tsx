import { useState, type DragEvent, type KeyboardEvent } from 'react';
import { Check, Columns3, GripVertical, Lock, RotateCcw } from 'lucide-react';
import { useI18n } from '@/i18n';
import { cn } from '@/lib/utils';
import { Button } from '@/ui/shadcn/button';
import { COLUMN_DEFS, COLUMN_IDS, visibleColumnIds, type ColumnId, type ColumnLayout } from '@/ui/column-layout';

type ColumnConfigPanelProps = {
  layout: ColumnLayout;
  onToggleColumn: (id: ColumnId, visible: boolean) => void;
  onMoveColumn: (id: ColumnId, targetIndex: number) => void;
  onSetRepositoryOwnerVisible: (visible: boolean) => void;
  onSetRepositoryAvatarVisible: (visible: boolean) => void;
  onReset: () => void;
  onSave: () => void;
  onCancel: () => void;
};

function CheckMark({ checked }: { checked: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'grid size-4 shrink-0 place-items-center rounded-[4px] border transition-colors',
        checked
          ? 'border-primary bg-primary text-primary-foreground'
          : 'border-input bg-background',
      )}
    >
      {checked && <Check className="size-3" strokeWidth={3} />}
    </span>
  );
}

/** Standard column setup panel: check to show, drag handle to reorder. */
export function ColumnConfigPanel({
  layout,
  onToggleColumn,
  onMoveColumn,
  onSetRepositoryOwnerVisible,
  onSetRepositoryAvatarVisible,
  onReset,
  onSave,
  onCancel,
}: ColumnConfigPanelProps) {
  const { m } = useI18n();
  const [draggingId, setDraggingId] = useState<ColumnId | null>(null);
  const [dragOverId, setDragOverId] = useState<ColumnId | null>(null);

  const visible = visibleColumnIds(layout);
  const lockedStart = visible.findIndex((id) => COLUMN_DEFS[id].locked);
  const draggableVisible = lockedStart < 0 ? visible : visible.slice(0, lockedStart);
  const repositoryVisible = !layout.hidden.includes('repository');

  const moveByKeyboard = (event: KeyboardEvent<HTMLButtonElement>, id: ColumnId) => {
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
    event.preventDefault();
    const index = visible.indexOf(id);
    const target = index + (event.key === 'ArrowDown' ? 1 : -1);
    if (index < 0 || target < 0 || target >= draggableVisible.length) return;
    onMoveColumn(id, target);
  };

  const handleDragStart = (event: DragEvent<HTMLButtonElement>, id: ColumnId) => {
    setDraggingId(id);
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', id);
  };

  const handleDragOver = (event: DragEvent<HTMLDivElement>, id: ColumnId) => {
    if (!draggingId || draggingId === id || !draggableVisible.includes(id)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    setDragOverId(id);
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>, id: ColumnId) => {
    event.preventDefault();
    const snapshot = (draggingId ?? event.dataTransfer.getData('text/plain')) as ColumnId;
    setDraggingId(null);
    setDragOverId(null);
    if (!snapshot || snapshot === id || !draggableVisible.includes(snapshot) || !draggableVisible.includes(id)) return;
    onMoveColumn(snapshot, visible.indexOf(id));
  };

  return (
    <div className="text-popover-foreground" data-column-config-panel>
      <div className="px-3 pb-2 pt-3">
        <div className="flex items-center gap-1.5 text-sm font-semibold">
          <Columns3 className="size-4 text-muted-foreground" aria-hidden="true" />
          <span>{m.toolbar.columnsConfigTitle}</span>
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-muted-foreground">
          <span>{m.toolbar.columnsConfigHint}</span>
          <span aria-hidden="true">·</span>
          <span className="tabular-nums">{m.toolbar.columnsShownSummary(visible.length, COLUMN_IDS.length)}</span>
        </div>
      </div>

      <div className="max-h-[24rem] overflow-y-auto px-1.5 pb-1.5">
        <div className="flex flex-col gap-0.5">
          {layout.order.map((id) => {
            const def = COLUMN_DEFS[id];
            const label = def.label(m);
            const shown = visible.includes(id);
            const locked = Boolean(def.locked);
            const canDrag = shown && !locked;
            const isDragging = draggingId === id;
            const isDropTarget = Boolean(draggingId && draggingId !== id && dragOverId === id && draggableVisible.includes(id));
            return (
              <div
                key={id}
                data-column-config-row={id}
                onDragOver={(event) => handleDragOver(event, id)}
                onDragLeave={() => setDragOverId((current) => (current === id ? null : current))}
                onDrop={(event) => handleDrop(event, id)}
                className={cn(
                  'flex items-center gap-1 rounded-md transition-colors',
                  shown ? 'text-foreground' : 'text-muted-foreground/70',
                  isDragging && 'opacity-45',
                  isDropTarget && 'bg-primary/10 ring-1 ring-inset ring-primary/30',
                )}
              >
                <button
                  type="button"
                  draggable={canDrag}
                  disabled={!canDrag}
                  onDragStart={(event) => handleDragStart(event, id)}
                  onDragEnd={() => {
                    setDraggingId(null);
                    setDragOverId(null);
                  }}
                  onKeyDown={(event) => moveByKeyboard(event, id)}
                  aria-label={m.toolbar.columnsConfigReorder(label)}
                  title={canDrag ? m.toolbar.columnsConfigReorder(label) : undefined}
                  className={cn(
                    'grid size-7 shrink-0 place-items-center rounded text-muted-foreground/60 transition-colors',
                    canDrag
                      ? 'cursor-grab hover:bg-muted hover:text-foreground active:cursor-grabbing'
                      : 'cursor-default opacity-45',
                  )}
                >
                  {locked ? <Lock className="size-3.5" aria-hidden="true" /> : <GripVertical className="size-4" aria-hidden="true" />}
                </button>
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={shown}
                  disabled={locked}
                  onClick={() => onToggleColumn(id, !shown)}
                  className={cn(
                    'flex min-w-0 flex-1 items-center gap-2 rounded-md px-1.5 py-1.5 text-left text-[13px] transition-colors',
                    !locked && 'hover:bg-muted/60',
                    locked && 'cursor-default',
                  )}
                >
                  <CheckMark checked={shown} />
                  <span className="truncate">{label}</span>
                </button>
                {locked && (
                  <span className="mr-1.5 shrink-0 rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
                    {m.toolbar.lockedColumn}
                  </span>
                )}
              </div>
            );
          })}
        </div>
      </div>

      <div className="border-t border-border/70 px-3 pb-2 pt-2">
        <div className="pb-1 text-[11px] font-medium text-muted-foreground">
          {m.toolbar.columnsConfigRepositoryOptions}
        </div>
        <div className="flex flex-col gap-0.5">
          {[
            {
              key: 'owner',
              label: m.toolbar.showRepositoryOwner,
              checked: layout.showRepositoryOwner !== false,
              toggle: onSetRepositoryOwnerVisible,
            },
            {
              key: 'avatar',
              label: m.toolbar.showRepositoryAvatar,
              checked: layout.showRepositoryAvatar !== false,
              toggle: onSetRepositoryAvatarVisible,
            },
          ].map((option) => (
            <button
              key={option.key}
              type="button"
              role="checkbox"
              aria-checked={option.checked}
              disabled={!repositoryVisible}
              onClick={() => option.toggle(!option.checked)}
              className={cn(
                'flex h-7 w-full items-center gap-2 rounded-md px-1 text-left text-[13px] transition-colors',
                repositoryVisible ? 'text-foreground hover:bg-muted/60' : 'cursor-default text-muted-foreground/55',
              )}
            >
              <CheckMark checked={option.checked && repositoryVisible} />
              <span className="truncate">{option.label}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="flex items-center justify-between gap-2 border-t border-border/70 bg-muted/20 px-2.5 py-2.5">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={onReset}
          className="h-8 gap-1.5 px-2 text-xs text-muted-foreground"
        >
          <RotateCcw className="size-3.5" aria-hidden="true" />
          {m.toolbar.resetLayout}
        </Button>
        <div className="flex items-center gap-1.5">
          <Button type="button" variant="outline" size="sm" onClick={onCancel} className="h-8 px-3 text-xs">
            {m.common.cancel}
          </Button>
          <Button type="button" size="sm" onClick={onSave} className="h-8 px-3 text-xs">
            <Check className="size-3.5" aria-hidden="true" />
            {m.common.save}
          </Button>
        </div>
      </div>
    </div>
  );
}