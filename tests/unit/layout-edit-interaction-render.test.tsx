import { createRef } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { ActiveFilterChips } from '@/ui/components/ActiveFilterChips';
import { ExtensionManagerRuntime } from '@/runtime/extension-manager-runtime';
import { ManagerRuntimeProvider } from '@/ui/manager-runtime-context';
import { FloatingLocaleToggle } from '@/ui/components/FloatingLocaleToggle';
import { AgentMascotIcon } from '@/ui/components/AgentMascot';
import { LayoutEditChrome } from '@/ui/components/LayoutEditChrome';
import { RepoDetailPanel } from '@/ui/components/RepoDetailPanel';
import { Toolbar } from '@/ui/components/Toolbar';
import { TooltipProvider } from '@/ui/shadcn/tooltip';
import { DEFAULT_COLUMN_LAYOUT } from '@/ui/column-layout';
import { getLockedAnchorProps, getLockedRegionProps, shouldIgnorePanelShortcut } from '@/ui/interaction-lock';
import { REPO_URL } from '@/lib/links';
import type { FilterState } from '@/ui/filter-store';
import { fakeStar, fakeTag } from './test-utils';

const runtime = new ExtensionManagerRuntime();

function fakeFilterState(): FilterState {
  return {
    query: 'react',
    languages: ['TypeScript'],
    tags: ['ui'],
    tagMode: 'any',
    showTombstone: false,
    onlyFavorite: true,
    onlyUntagged: false,
    onlyArchived: false,
    onlyOwned: false,
    sortKey: 'starred_at',
    sortDir: 'desc',
    libraryViewHydrated: true,
    setQuery: vi.fn(),
    toggleLanguage: vi.fn(),
    toggleTag: vi.fn(),
    clearTags: vi.fn(),
    setTagMode: vi.fn(),
    setShowTombstone: vi.fn(),
    setOnlyFavorite: vi.fn(),
    setOnlyUntagged: vi.fn(),
    setOnlyArchived: vi.fn(),
    setOnlyOwned: vi.fn(),
    setSort: vi.fn(),
    applyLibraryViewPrefs: vi.fn(),
    resetFilters: vi.fn(),
  };
}

function renderToolbarViewTabs({
  layoutMode,
  customPreviewing,
  layoutConfigReady = true,
  layoutEditReady = true,
  agentActive,
  watchUnreadCount = 7,
  radarUnseenCount = 0,
  account,
}: {
  layoutMode?: 'default' | 'custom';
  customPreviewing?: boolean;
  layoutConfigReady?: boolean;
  layoutEditReady?: boolean;
  agentActive?: boolean;
  watchUnreadCount?: number;
  radarUnseenCount?: number;
  account?: { username: string | null; avatarUrl: string | null; displayName: string | null; gistId: string | null; gistUrl?: string | null };
}) {
  return renderToStaticMarkup(
    <TooltipProvider>
      <Toolbar
        account={account ?? null}
        f={fakeFilterState()}
        status={null}
        loading={false}
        listPhase="idle"
        total={1}
        grandTotal={1}
        busy={false}
        pendingAction={null}
        successAction={null}
        onSync={vi.fn()}
        onAutoAssignTags={vi.fn()}
        onOpenAgent={agentActive === undefined ? undefined : vi.fn()}
        agentActive={agentActive}
        agentIcon={agentActive === undefined ? undefined : <AgentMascotIcon running={agentActive} />}
        onToggleTheme={vi.fn()}
        theme="light"
        searchRef={{ current: null }}
        layoutMode={layoutMode}
        layoutEditing={false}
        layoutConfigReady={layoutConfigReady}
        layoutEditReady={layoutEditReady}
        customPreviewing={customPreviewing}
        hiddenColumnCount={0}
        onLayoutModeChange={vi.fn()}
        onStartLayoutEdit={vi.fn()}
        onPreviewCustomChange={vi.fn()}
        surface="stars"
        onSurfaceChange={vi.fn()}
        watchUnreadCount={watchUnreadCount}
        radarUnseenCount={radarUnseenCount}
      />
    </TooltipProvider>,
  );
}

function findSurfaceTabMarkup(markup: string, id: string): string {
  const tab = markup.match(new RegExp(`<button[^>]*id="${id}"[^>]*>[\\s\\S]*?</button>`))?.[0];
  if (!tab) throw new Error(`Expected surface tab ${id} to render`);
  return tab;
}

describe('layout edit interaction lock render behavior', () => {
  it('renders Stars, Watch, and Following surface tabs with the selected underline', () => {
    const markup = renderToolbarViewTabs({ layoutMode: 'default', customPreviewing: false });

    expect(markup).toContain('role="tablist"');
    expect(markup).toContain('id="gsm-stars-surface-tab"');
    expect(markup).toContain('aria-controls="gsm-watch-surface-panel"');
    expect(markup).toContain('aria-controls="gsm-radar-surface-panel"');
    expect(markup).toContain('aria-selected="true"');
    expect(markup).toContain('>Following</button>');
    expect(markup).toContain('gsm-surface-indicator');
  });

  it('suppresses the Watch unread badge when the count is zero', () => {
    const markup = renderToolbarViewTabs({
      layoutMode: 'default',
      customPreviewing: false,
      watchUnreadCount: 0,
    });
    const watchTab = findSurfaceTabMarkup(markup, 'gsm-watch-surface-tab');

    expect(watchTab).toContain('aria-label="Watch"');
    expect(watchTab).not.toContain('aria-hidden="true"');
  });

  it('renders a normal Watch unread count with exact accessible semantics', () => {
    const markup = renderToolbarViewTabs({
      layoutMode: 'default',
      customPreviewing: false,
      watchUnreadCount: 6,
    });
    const watchTab = findSurfaceTabMarkup(markup, 'gsm-watch-surface-tab');

    expect(watchTab).toContain('aria-label="Watch, 6 unread threads"');
    expect(watchTab).toContain('aria-hidden="true"');
    expect(watchTab).toContain('>6</span>');
  });

  it('caps only the displayed Watch unread count at 99+', () => {
    const markup = renderToolbarViewTabs({
      layoutMode: 'default',
      customPreviewing: false,
      watchUnreadCount: 128,
    });
    const watchTab = findSurfaceTabMarkup(markup, 'gsm-watch-surface-tab');

    expect(watchTab).toContain('aria-label="Watch, 128 unread threads"');
    expect(watchTab).toContain('>99+</span>');
    expect(watchTab).not.toContain('>128</span>');
  });

  it('renders the Radar unseen count with exact accessible semantics and a 99+ visual cap', () => {
    const empty = findSurfaceTabMarkup(renderToolbarViewTabs({
      layoutMode: 'default',
      customPreviewing: false,
      radarUnseenCount: 0,
    }), 'gsm-radar-surface-tab');
    expect(empty).toContain('aria-label="Following"');
    expect(empty).not.toContain('data-radar-unseen-badge');

    const normal = findSurfaceTabMarkup(renderToolbarViewTabs({
      layoutMode: 'default',
      customPreviewing: false,
      radarUnseenCount: 6,
    }), 'gsm-radar-surface-tab');
    expect(normal).toContain('aria-label="Following, 6 unseen activities"');
    expect(normal).toContain('data-radar-unseen-badge');
    expect(normal).toContain('>6</span>');

    const capped = findSurfaceTabMarkup(renderToolbarViewTabs({
      layoutMode: 'default',
      customPreviewing: false,
      radarUnseenCount: 128,
    }), 'gsm-radar-surface-tab');
    expect(capped).toContain('aria-label="Following, 128 unseen activities"');
    expect(capped).toContain('>99+</span>');
    expect(capped).not.toContain('>128</span>');
  });

  it('removes the product brand link from the first toolbar row', () => {
    const markup = renderToolbarViewTabs({ layoutMode: 'default', customPreviewing: false });
    const projectLinks = [...markup.matchAll(/<a\b[\s\S]*?<\/a>/g)]
      .map((match) => match[0])
      .filter((link) => link.includes(`href="${REPO_URL}"`));

    expect(projectLinks).toHaveLength(0);
    expect(markup).not.toContain('data-product-brand-mark');
    expect(markup).not.toContain('Open the project repository');
    expect(markup).not.toContain('Stars Manager');
  });

  it('switches the Agent toolbar icon from the static mascot to the working GIF', () => {
    const idle = renderToolbarViewTabs({
      layoutMode: 'default',
      customPreviewing: false,
      agentActive: false,
    });
    const running = renderToolbarViewTabs({
      layoutMode: 'default',
      customPreviewing: false,
      agentActive: true,
    });

    expect(idle).toContain('data-testid="agent-mascot-icon"');
    expect(idle).toContain('data-state="idle"');
    expect(idle).toContain('index-agent-static');
    expect(idle).not.toContain('index-agent-working');
    expect(idle).not.toContain('aria-label="Loading"');
    expect(running).toContain('data-testid="agent-mascot-icon"');
    expect(running).toContain('data-state="working"');
    expect(running).toContain('index-agent-working');
    expect(running).toContain('media="(prefers-reduced-motion: reduce)"');
    expect(running).not.toContain('aria-label="Loading"');
  });

  it('styles the Sync caret with the shared outline button variant', () => {
    const markup = renderToolbarViewTabs({ layoutMode: 'default', customPreviewing: false });
    const buttons = [...markup.matchAll(/<button[\s\S]*?<\/button>/g)].map((match) => match[0]);
    const syncCaret = buttons.find((button) => button.includes('data-coach-target="full-sync"'));

    expect(syncCaret).toBeDefined();
    expect(syncCaret).toContain('border-input');
    expect(syncCaret).toContain('hover:bg-accent');
    expect(syncCaret).not.toContain('border-primary');
    expect(syncCaret).not.toContain('hover:bg-primary');
  });

  it('uses the shared default button hover border for the Sync primary action', () => {
    const markup = renderToolbarViewTabs({ layoutMode: 'default', customPreviewing: false });
    const buttons = [...markup.matchAll(/<button[\s\S]*?<\/button>/g)].map((match) => match[0]);
    const syncButton = buttons.find((button) => button.includes('data-coach-target="sync"'));

    expect(syncButton).toBeDefined();
    expect(syncButton).toContain('border-transparent');
    expect(syncButton).toContain('border-r-0');
    expect(syncButton).toContain('hover:border-border');
    expect(syncButton).not.toContain('hover:border-primary');
  });
  it('keeps a fixed first row and moves search/sort/sync into the second tools row with hidden action labels', () => {
    const markup = renderToolbarViewTabs({
      layoutMode: 'default',
      customPreviewing: false,
      agentActive: false,
      account: {
        username: 'octocat',
        avatarUrl: 'https://avatars.githubusercontent.com/u/583231?v=4',
        displayName: 'The Octocat',
        gistId: '0123456789abcdef',
        gistUrl: 'https://gist.github.com/octocat/0123456789abcdef',
      },
    });
    const toolbarRow = markup.match(/<div[^>]*data-toolbar-row="true"[^>]*>/)?.[0];
    const leftZone = markup.match(/<div[^>]*data-toolbar-left="true"[^>]*>/)?.[0];
    const rightZone = markup.match(/<div[^>]*data-toolbar-right="true"[^>]*>/)?.[0];
    const toolsRow = markup.match(/<div[^>]*data-toolbar-tools="true"[^>]*>/)?.[0];
    const toolsRowMarkup = markup.slice(markup.indexOf('data-toolbar-tools="true"'));
    const firstRowMarkup = markup.slice(markup.indexOf('data-toolbar-row="true"'), markup.indexOf('data-toolbar-tools="true"'));
    const accountTrigger = markup.match(/<div[^>]*data-toolbar-account="true"[^>]*>/)?.[0];
    const hiddenActionLabels = [
      'Sync',
      'Auto Tags',
      'Cubby',
      'Gist',
    ].map((label) => markup.match(new RegExp(`<span[^>]*max-\\[1280px\\]:hidden[^>]*>${label}</span>`))?.[0]);

    expect(toolbarRow).toContain('w-full');
    expect(toolbarRow).toContain('min-w-0');
    expect(toolbarRow).not.toContain('min-w-max');
    expect(toolbarRow).not.toContain('flex-wrap');
    expect(leftZone).toContain('min-w-0');
    expect(leftZone).toContain('flex-[1_1_auto]');
    expect(rightZone).toContain('shrink-0');
    expect(rightZone).toContain('whitespace-nowrap');
    expect(firstRowMarkup).not.toContain('data-toolbar-search');
    expect(firstRowMarkup).not.toContain('data-toolbar-tools-main');
    expect(firstRowMarkup).toContain('aria-label="Language"');
    expect(toolsRow).toContain('flex-wrap');
    expect(toolsRow).toContain('min-h-[56px]');
    expect(toolsRowMarkup).toContain('data-toolbar-search="true"');
    expect(toolsRowMarkup).toContain('min-w-[180px]');
    expect(toolsRowMarkup).toContain('max-w-[28rem]');
    expect(toolsRowMarkup).toContain('flex-[1_1_24rem]');
    expect(toolsRowMarkup).toContain('w-[clamp(5rem,10vw,8.75rem)]');
    expect(toolsRowMarkup).toContain('data-toolbar-tools-end="true"');
    expect(hiddenActionLabels.every(Boolean)).toBe(true);
    expect(accountTrigger).toContain('size-8');
    expect(accountTrigger).toContain('rounded-full');
    expect(markup).toContain('hidden max-w-[100px]');
    expect(markup).toContain('min-[1025px]:inline');
  });

  it('renders locked helper attributes and suppresses anchor activation', () => {
    expect(getLockedRegionProps(true)).toEqual({ 'aria-disabled': true, inert: '' });
    expect(getLockedRegionProps(false)).toEqual({});

    const event = {
      preventDefault: vi.fn(),
      stopPropagation: vi.fn(),
    };
    getLockedAnchorProps(true).onClick?.(event as never);

    expect(getLockedAnchorProps(true)).toMatchObject({ 'aria-disabled': true, tabIndex: -1 });
    expect(event.preventDefault).toHaveBeenCalledTimes(1);
    expect(event.stopPropagation).toHaveBeenCalledTimes(1);
    expect(getLockedAnchorProps(false)).toEqual({});
  });

  it('guards panel keyboard shortcuts in locked and text-editing states', () => {
    expect(shouldIgnorePanelShortcut(true, { tagName: 'DIV' } as never)).toBe(true);
    expect(shouldIgnorePanelShortcut(false, { tagName: 'INPUT' } as never)).toBe(true);
    expect(shouldIgnorePanelShortcut(false, { tagName: 'TEXTAREA' } as never)).toBe(true);
    expect(shouldIgnorePanelShortcut(false, { tagName: 'DIV' } as never)).toBe(false);
  });

  it('keeps toolbar controls enabled while the column config panel is open', () => {
    const markup = renderToStaticMarkup(
      <TooltipProvider>
        <Toolbar
          account={{
            username: 'octocat',
            avatarUrl: null,
            displayName: null,
            gistId: '0123456789abcdef',
            gistUrl: 'https://gist.github.com/octocat/0123456789abcdef',
          }}
          f={fakeFilterState()}
          status={null}
          loading={false}
          listPhase="idle"
          total={1}
          grandTotal={1}
          busy={false}
          pendingAction={null}
          successAction={null}
          onSync={vi.fn()}
          onAutoAssignTags={vi.fn()}
          onToggleTheme={vi.fn()}
          theme="light"
          searchRef={{ current: null }}
          layoutMode="default"
          layoutEditing
          layoutConfigReady
          layoutEditReady
          customPreviewing={false}
          hiddenColumnCount={0}
          onLayoutModeChange={vi.fn()}
          onStartLayoutEdit={vi.fn()}
          onPreviewCustomChange={vi.fn()}
          layoutEditChrome={<span data-layout-edit-live="true">live editor</span>}
        />
      </TooltipProvider>,
    );

    expect(markup).not.toContain('disabled=""');
    expect(markup).not.toContain('pointer-events-none opacity-50');

    const buttons = [...markup.matchAll(/<button[\s\S]*?<\/button>/g)].map((match) => match[0]);
    const editButton = buttons.find((button) => button.includes('data-layout-edit-trigger=""'));
    expect(editButton).toBeDefined();
    expect(editButton).not.toContain('disabled=""');
    expect(editButton).toContain('aria-haspopup="dialog"');
    expect(editButton).toContain('aria-expanded="true"');
    expect(editButton).toContain('aria-pressed="true"');
  });

  it('renders a single column settings trigger without a status dot', () => {
    const markup = renderToolbarViewTabs({});

    expect(markup).toContain('data-layout-edit-trigger=""');
    expect(markup).not.toContain('size-1.5 rounded-full bg-primary');
    expect(markup).not.toContain('Default');
    expect(markup).not.toContain('Custom');
  });

  it('disables only the column settings trigger before layout edit config is ready', () => {
    const markup = renderToolbarViewTabs({
      layoutEditReady: false,
    });

    const buttons = [...markup.matchAll(/<button[\s\S]*?<\/button>/g)].map((match) => match[0]);
    const editButton = buttons.find((button) => button.includes('data-layout-edit-trigger=""'));
    expect(editButton).toBeDefined();
    expect(editButton).toContain('disabled=""');
    expect(buttons.filter((button) => button.includes('disabled=""'))).toHaveLength(1);
  });

  it('renders sibling regions as inert while layout edit chrome remains enabled', () => {
    const chips = renderToStaticMarkup(
      <ActiveFilterChips f={fakeFilterState()} count={1} interactionLocked />,
    );
    const locale = renderToStaticMarkup(<FloatingLocaleToggle drawerOpen={false} interactionLocked />);
    const chrome = renderToStaticMarkup(
      <LayoutEditChrome
        editing
        draftLayout={{ ...DEFAULT_COLUMN_LAYOUT, hidden: ['language'] }}
        resizeColumnLabel="Repository"
        layoutResize={null}
        tableWidth={864}
        panelWidth={720}
        overflowPx={144}
        hiddenTrayColumns={['language']}
        trayOpen
        trayDropReady={false}
        dropReadyLabel={null}
        editColumnsButtonRef={createRef<HTMLButtonElement>()}
        hideDropZoneRef={createRef<HTMLDivElement>()}
        onToggleColumnMenu={vi.fn()}
        onFitWidths={vi.fn()}
        onResetWidths={vi.fn()}
        onReset={vi.fn()}
        onSave={vi.fn()}
        onCancel={vi.fn()}
        onBeginTrayDrag={vi.fn()}
        onRestoreHiddenColumn={vi.fn()}
      />,
    );

    expect(chips).toContain('inert=""');
    expect(chips).toContain('aria-disabled="true"');
    expect(locale).toContain('inert=""');
    expect(locale).toContain('aria-disabled="true"');
    expect(chrome).not.toContain('aria-disabled="true"');
    expect(chrome).toContain('Columns');
    expect(chrome).toContain('Save');
    expect(chrome).toContain('Live drag: frozen peers');
    expect(chrome).toContain('Table 864px / Panel 720px / Overflow +144px');
  });

  it('renders the detail drawer visible but inert and makes its repo link unfocusable', () => {
    const markup = renderToStaticMarkup(
      <ManagerRuntimeProvider runtime={runtime}>
        <RepoDetailPanel
          star={fakeStar()}
          tag={fakeTag()}
          selectedTags={['ui']}
          onToggleTag={vi.fn()}
          onDataChanged={vi.fn()}
          onClose={vi.fn()}
          onPrev={vi.fn()}
          onNext={vi.fn()}
          hasPrev
          hasNext
          interactionLocked
        />
      </ManagerRuntimeProvider>,
    );

    expect(markup).toContain('owner/repo');
    expect(markup).toContain('inert=""');
    expect(markup).toContain('aria-disabled="true"');
    expect(markup).toContain('tabindex="-1"');
    expect(markup).toContain('disabled=""');
  });
});
