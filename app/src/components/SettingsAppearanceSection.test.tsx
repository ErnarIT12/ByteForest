import { isValidElement, type ReactElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resetSettingsStore, useSettingsStore } from '../hooks/useSettings';
import { treemapColor } from '../metals';
import { AppearanceSectionView, type AppearanceSectionViewProps } from './SettingsAppearanceSection';
import { SettingsRow, SettingsSection, SettingsSegmented } from './SettingsControls';

vi.mock('../api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api')>();
  return {
    ...actual,
    setSettings: vi.fn().mockResolvedValue(undefined),
  };
});

const defaultProps: AppearanceSectionViewProps = {
  effectiveTheme: 'dark',
  themePref: 'dark',
  accent: 'silver',
  background: 'graphite',
  mapPalette: 'metals',
  density: 'comfortable',
  uiScale: 100,
  reduceMotion: 'system',
  isDefault: true,
  onUpdate: () => {},
  onReset: () => {},
};

/** Depth-first search of a React element tree, expanding composite components. */
function findElement(
  node: ReactNode,
  test: (el: ReactElement<Record<string, unknown>>) => boolean,
): ReactElement<Record<string, unknown>> | null {
  if (!isValidElement<Record<string, unknown>>(node)) return null;
  if (test(node)) return node;
  if (typeof node.type === 'function') {
    const rendered = (node.type as (props: Record<string, unknown>) => ReactNode)(node.props);
    return findElement(rendered, test);
  }
  const children = node.props.children as ReactNode;
  for (const child of Array.isArray(children) ? children : [children]) {
    const hit = findElement(child as ReactNode, test);
    if (hit) return hit;
  }
  return null;
}

describe('SettingsAppearanceSection', () => {
  beforeEach(() => {
    resetSettingsStore();
  });

  it('renders the live preview card and all appearance controls with defaults pressed', () => {
    const html = renderToStaticMarkup(<AppearanceSectionView {...defaultProps} />);

    // Live preview card: mini sidebar row, button, selected row, and 3 treemap blocks.
    expect(html).toContain('aria-label="Live preview"');
    expect(html).toContain('preview-sidebar-row');
    expect(html).toContain('preview-btn');
    expect(html).toContain('preview-selected-row');
    expect(html).toContain('Projects');
    expect(html).toContain('Media');
    expect(html).toContain('Archives');
    expect(html).toContain(treemapColor('dark', 0, 1, 'file', 'metals'));

    // Default active states.
    expect(html).toMatch(/data-value="dark"[^>]*aria-pressed="true"/);
    expect(html).toMatch(/data-value="silver"[^>]*aria-pressed="true"/);
    expect(html).toMatch(/data-value="graphite"[^>]*aria-pressed="true"/);
    expect(html).toMatch(/data-value="metals"[^>]*aria-pressed="true"/);
    expect(html).toMatch(/data-value="comfortable"[^>]*aria-pressed="true"/);
    expect(html).toMatch(/data-value="100"[^>]*aria-pressed="true"/);
    expect(html).toMatch(/data-value="system"[^>]*aria-pressed="true"/);

    // Accessibility label on High contrast map palette.
    expect(html).toContain('colorblind-safe accessibility palette');

    // Reset button is disabled while all appearance settings are default.
    expect(html).toMatch(/class="settings-reset"[^>]*disabled=""/);
  });

  it('updates preview palette, light-theme background labels, and enables Reset when customized', () => {
    const html = renderToStaticMarkup(
      <AppearanceSectionView
        {...defaultProps}
        effectiveTheme="light"
        themePref="light"
        accent="copper"
        background="carbon"
        mapPalette="high_contrast"
        density="compact"
        uiScale={125}
        reduceMotion="on"
        isDefault={false}
      />,
    );

    // Light-theme background names: Silver, Cool, Warm.
    expect(html).toContain('>Cool<');
    expect(html).toContain('>Warm<');
    expect(html).not.toContain('>Carbon<');

    // Preview treemap blocks reflect the High contrast light palette.
    expect(html).toContain(treemapColor('light', 0, 1, 'file', 'high_contrast'));
    expect(html).toContain(treemapColor('light', 1, 1, 'file', 'high_contrast'));
    expect(html).toContain(treemapColor('light', 2, 1, 'file', 'high_contrast'));

    // Customized states are pressed and Reset is enabled.
    expect(html).toMatch(/data-value="copper"[^>]*aria-pressed="true"/);
    expect(html).toMatch(/data-value="high_contrast"[^>]*aria-pressed="true"/);
    expect(html).toMatch(/data-value="compact"[^>]*aria-pressed="true"/);
    expect(html).toMatch(/data-value="125"[^>]*aria-pressed="true"/);
    expect(html).not.toMatch(/class="settings-reset"[^>]*disabled=""/);
  });

  it('reports control selections and section resets when clicked', () => {
    const onUpdate = vi.fn();
    const onReset = vi.fn();
    const tree = AppearanceSectionView({ ...defaultProps, isDefault: false, onUpdate, onReset });

    // Confirm section primitives render and wire button clicks cleanly.
    expect(SettingsSection).toBeTypeOf('function');
    expect(SettingsRow).toBeTypeOf('function');
    expect(SettingsSegmented).toBeTypeOf('function');

    const copperBtn = findElement(tree, (el) => el.type === 'button' && el.props['data-value'] === 'copper');
    expect(copperBtn).not.toBeNull();
    (copperBtn?.props.onClick as () => void)();
    expect(onUpdate).toHaveBeenCalledWith({ accent: 'copper' });

    const scaleBtn = findElement(tree, (el) => el.type === 'button' && el.props['data-value'] === '125');
    expect(scaleBtn).not.toBeNull();
    (scaleBtn?.props.onClick as () => void)();
    expect(onUpdate).toHaveBeenCalledWith({ ui_scale: 125 });

    const resetBtn = findElement(tree, (el) => el.type === 'button' && el.props.className === 'settings-reset');
    expect(resetBtn).not.toBeNull();
    (resetBtn?.props.onClick as () => void)();
    expect(onReset).toHaveBeenCalledTimes(1);
  });

  it('resets only appearance settings back to defaults through the settings store', async () => {
    resetSettingsStore({
      accent: 'brass',
      background: 'neutral',
      density: 'compact',
      overview_refresh_secs: 5,
    });

    await useSettingsStore.getState().resetSection('appearance');
    const s = useSettingsStore.getState().settings;
    expect(s.accent).toBe('silver');
    expect(s.background).toBe('graphite');
    expect(s.density).toBe('comfortable');
    expect(s.overview_refresh_secs).toBe(5);
  });
});
