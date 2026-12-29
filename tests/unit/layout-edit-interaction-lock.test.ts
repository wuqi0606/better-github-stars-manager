import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(path, 'utf8');

describe('layout edit interaction lock invariants', () => {
  it('keeps the workspace interactive while the column settings panel is open', () => {
    const source = read('src/ui/ManagerWorkspace.tsx');

    expect(source).toMatch(/const\s+interactionLocked\s*=\s*false;/);
    expect(source).toContain('layoutEditing={editingLayout}');
    expect(source.match(/<StarsTable[\s\S]*?\/>/)?.[0] ?? '').toContain('interactionLocked={interactionLocked}');
    expect(source.match(/<FilterSidebar[\s\S]*?\/>/)?.[0] ?? '').toContain('interactionLocked={interactionLocked}');
    expect(source).toMatch(/<StarsContextBar[\s\S]*?interactionLocked=\{interactionLocked\}[\s\S]*?\/>/);
    expect(source.match(/<Toolbar[\s\S]*?\/>/)?.[0] ?? '').toContain('onClearLocalData={extension?.toolbar?.onClearLocalData ?? extension?.onClearLocalData}');
    expect(source.match(/<RepoDetailPanel[\s\S]*?\/>/)?.[0] ?? '').toContain('interactionLocked={interactionLocked}');
  });

  it('edits columns through the standard config panel instead of inline drag chrome', () => {
    const source = read('src/ui/ManagerWorkspace.tsx');
    const toolbar = read('src/ui/components/Toolbar.tsx');

    expect(source).toMatch(/<ColumnConfigPanel[\s\S]*?layout=\{draftLayout\}[\s\S]*?onMoveColumn=\{moveDraftColumn\}[\s\S]*?\/>/);
    expect(source).not.toContain('LayoutColumnMenu');
    expect(source).not.toContain('LayoutEditChrome');
    expect(source).not.toContain('LayoutDragGhost');
    expect(toolbar).toMatch(/<Popover[\s\S]*?open=\{layoutEditing\}[\s\S]*?<PopoverContent[\s\S]*?\{layoutEditChrome\}[\s\S]*?<\/PopoverContent>/);
  });

  it('replays the helper-text flash motion on every update', () => {
    // jsdom cannot run CSS animations, so the animation contract is asserted as
    // CSS structure plus the remount key that replays it per update. Helper text
    // content and dismiss behavior are covered by manager-panel-unstar and
    // manager-sidebar-tag-message tests.
    const source = read('src/ui/ManagerWorkspace.tsx');
    const motion = read('src/ui/styles/motion.css');

    expect(source).toContain('key={helperInfoKey(displayedInfo, unstarFeedback)}');
    expect(source).toContain('gsm-helper-text-update');
    expect(motion).toContain('.gsm-helper-text-update');
    expect(motion).toContain('gsm-flash-col var(--gsm-duration-flash) var(--gsm-ease-linearized) var(--gsm-delay-flash);');
  });

  it('keeps the active-filter context bar at a fixed height while filters change', () => {
    const source = read('src/ui/ManagerWorkspace.tsx');

    expect(source).toMatch(/<StarsContextBar[\s\S]*?hasActiveFilter=\{hasActiveFilter\}[\s\S]*?\/>/);
    expect(read('src/ui/components/StarsContextBar.tsx')).toContain('data-testid="bulk-unstar-toolbar"');
    expect(source.replace(/\s+/g, '')).not.toContain('gsm-active-filter-row');
  });

  it('animates browse/edit mode as one table-shell transition without grid-track motion', () => {
    // The transition phase lifecycle is covered behaviorally by
    // layout-editor-config-sync.test.tsx; this keeps the CSS contract that the
    // shell animates opacity/transform only — never grid-template-columns or a
    // blanket `transition: all` — plus the attribute the selectors key on.
    const table = read('src/ui/components/StarsTable.tsx');
    const motion = read('src/ui/styles/motion.css');
    const transitionGridRule = motion.match(
      /\.gsm-layout-table-shell\[data-layout-mode-transition='entering'\] \.gsm-layout-grid\s*\{([^}]*)\}/,
    )?.[1] ?? '';
    const layoutGridRule = motion.match(/\.gsm-layout-grid\s*\{([^}]*)\}/)?.[1] ?? '';

    expect(table).toContain('data-layout-mode-transition={layoutModeTransitionPhase}');
    expect(motion).toContain(".gsm-layout-table-shell[data-layout-mode-transition='pre-enter']");
    expect(motion).toContain('@keyframes gsm-layout-mode-table-enter');
    expect(motion).toContain('animation: gsm-layout-mode-table-enter var(--gsm-table-opacity-duration) var(--gsm-ease-enter) both;');
    expect(transitionGridRule).not.toContain('grid-template-columns');
    expect(transitionGridRule).not.toMatch(/transition:\s*all/);
    expect(layoutGridRule).not.toContain('grid-template-columns');
    expect(layoutGridRule).not.toMatch(/transition:\s*all/);
  });

  it('disables row-grid transitions while column resizing is active', () => {
    // Perf invariant: live column resize must not animate row grids. jsdom cannot
    // prove which properties a browser transitions, so the body-scoped rule is
    // asserted structurally: the row-grid selector must sit in the rule whose
    // declaration overrides transition-property to none.
    const motion = read('src/ui/styles/motion.css');
    const rowGridResizeRule = motion.match(
      /body\.gsm-resizing-column\s*\[data-layout-row-grid\][\s\S]*?\{([^}]*)\}/,
    )?.[1] ?? '';

    expect(motion).toContain('body.gsm-resizing-column [data-layout-row-grid]');
    expect(rowGridResizeRule).toContain('transition-property: none !important;');
  });

  it('locks the filter sidebar and row actions without teaching them a provider', () => {
    // ActiveFilterChips and FloatingLocaleToggle locked rendering is covered by
    // layout-edit-interaction-render.test.tsx; FilterSidebar and StarRow have no
    // behavioral suite rendering them locked, so their wiring is asserted here.
    expect(read('src/ui/components/FilterSidebar.tsx')).toContain('getLockedRegionProps(interactionLocked)');
    expect(read('src/ui/components/StarRow.tsx')).toContain('busy={favoriteBusy || interactionLocked}');
  });
});
