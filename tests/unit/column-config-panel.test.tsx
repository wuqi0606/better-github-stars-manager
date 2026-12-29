// @vitest-environment jsdom
import { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
import { I18nProvider } from '@/i18n';
import { DEFAULT_COLUMN_LAYOUT, moveColumn, type ColumnLayout } from '@/ui/column-layout';
import { ColumnConfigPanel } from '@/ui/components/ColumnConfigPanel';

const mounted: Array<{ root: ReturnType<typeof createRoot>; container: HTMLElement }> = [];

afterEach(() => {
  for (const { root, container } of mounted.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
});

function mountPanel(initialLayout: ColumnLayout = DEFAULT_COLUMN_LAYOUT) {
  const onMoveColumn = vi.fn();
  const onToggleColumn = vi.fn();
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  mounted.push({ root, container });

  function Harness() {
    const [layout, setLayout] = useState(initialLayout);
    return (
      <I18nProvider>
        <ColumnConfigPanel
          layout={layout}
          onToggleColumn={(id, visible) => {
            onToggleColumn(id, visible);
            setLayout((current) => ({
              ...current,
              hidden: visible
                ? current.hidden.filter((columnId) => columnId !== id)
                : [...current.hidden.filter((columnId) => columnId !== id), id],
            }));
          }}
          onMoveColumn={(id, targetIndex) => {
            onMoveColumn(id, targetIndex);
            setLayout((current) => moveColumn(current, id, targetIndex));
          }}
          onSetRepositoryOwnerVisible={vi.fn()}
          onSetRepositoryAvatarVisible={vi.fn()}
          onReset={vi.fn()}
          onSave={vi.fn()}
          onCancel={vi.fn()}
        />
      </I18nProvider>
    );
  }

  act(() => root.render(<Harness />));
  return { container, onMoveColumn, onToggleColumn };
}

describe('ColumnConfigPanel', () => {
  it('lists visible, locked, and hidden columns with standard controls', () => {
    const { container } = mountPanel();
    const rows = [...container.querySelectorAll<HTMLElement>('[data-column-config-row]')];
    expect(rows).toHaveLength(10);
    expect(rows[0].getAttribute('data-column-config-row')).toBe('repository');
    expect(container.textContent).toContain('Column settings');
    expect(container.textContent).toContain('Show repository owner');
    expect(container.textContent).toContain('Show repository avatar');
    expect(rows.find((row) => row.getAttribute('data-column-config-row') === 'starAction')?.textContent).toContain('Locked');
  });

  it('toggles a column through its checkbox row', () => {
    const { container, onToggleColumn } = mountPanel();
    const toggle = container.querySelector<HTMLButtonElement>('[data-column-config-row="description"] button[role="checkbox"]');
    expect(toggle?.getAttribute('aria-checked')).toBe('true');
    act(() => toggle?.click());
    expect(onToggleColumn).toHaveBeenCalledWith('description', false);
    expect(toggle?.getAttribute('aria-checked')).toBe('false');
    act(() => toggle?.click());
    expect(onToggleColumn).toHaveBeenLastCalledWith('description', true);
  });

  it('moves a column with arrow keys on its drag handle', () => {
    const { container, onMoveColumn } = mountPanel();
    const handle = container.querySelector<HTMLButtonElement>('[data-column-config-row="description"] button[aria-label^="Drag to reorder"]');
    expect(handle).toBeTruthy();
    act(() => {
      handle?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true }));
    });
    expect(onMoveColumn).toHaveBeenCalledWith('description', 0);

    const ids = [...container.querySelectorAll<HTMLElement>('[data-column-config-row]')]
      .map((row) => row.getAttribute('data-column-config-row'));
    expect(ids.slice(0, 2)).toEqual(['description', 'repository']);
  });

  it('disables dragging for locked columns', () => {
    const { container } = mountPanel();
    const handle = container.querySelector<HTMLButtonElement>('[data-column-config-row="notes"] button[aria-label^="Drag to reorder"]');
    expect(handle?.disabled).toBe(true);
  });
});