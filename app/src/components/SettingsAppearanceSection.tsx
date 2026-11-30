import type {
  AccentPreference,
  BackgroundPreference,
  Density,
  MapPalette,
  ReduceMotion,
  Settings,
  ThemePreference,
  UiScale,
} from '../api';
import { useEffectiveTheme, useSettingsStore } from '../hooks/useSettings';
import { labelColors, treemapColor, type Theme } from '../metals';
import { UI_SCALE_CHOICES, isSectionDefault } from '../settingsModel';
import { strings } from '../strings';
import { accentSwatch, backgroundSwatch } from '../themeModel';
import { Folder, Icon } from './Icon';
import { SettingsRow, SettingsSection, SettingsSegmented } from './SettingsControls';

export type AppearancePatch = Partial<
  Pick<
    Settings,
    'theme' | 'accent' | 'background' | 'map_palette' | 'density' | 'ui_scale' | 'reduce_motion'
  >
>;

export interface AppearanceSectionViewProps {
  effectiveTheme: Theme;
  themePref: ThemePreference;
  accent: AccentPreference;
  background: BackgroundPreference;
  mapPalette: MapPalette;
  density: Density;
  uiScale: UiScale;
  reduceMotion: ReduceMotion;
  isDefault: boolean;
  onUpdate: (patch: AppearancePatch) => void;
  onReset: () => void;
}

/** Compact live preview card reflecting the active theme, accent, background, palette, density, and scale. */
export function AppearancePreview({ theme, palette }: { theme: Theme; palette: MapPalette }) {
  return (
    <div className="settings-preview-wrap">
      <div className="settings-preview" aria-label={strings.settingsPreviewLabel}>
        <div className="preview-sidebar" aria-hidden="true">
          <div className="preview-sidebar-row">
            <Icon icon={Folder} />
            <span>{strings.settingsPreviewSidebarItem}</span>
          </div>
        </div>
        <div className="preview-main">
          <div className="preview-bar">
            <div className="preview-selected-row">
              <span className="preview-selected-lead">
                <span className="preview-selected-dot" aria-hidden="true" />
                {strings.settingsPreviewSelectedRow}
              </span>
              <span className="preview-selected-size">{strings.settingsPreviewSelectedSize}</span>
            </div>
            <span className="preview-btn" aria-hidden="true">{strings.settingsPreviewButton}</span>
          </div>
          <div className="preview-treemap">
            {strings.settingsPreviewBlocks.map((block, slot) => {
              const fill = treemapColor(theme, slot, 1, 'file', palette);
              const { main, sub } = labelColors(fill);
              return (
                <div
                  key={block.name}
                  className={slot === 0 ? 'preview-block selected' : 'preview-block'}
                  style={{ background: fill }}
                >
                  <span className="preview-block-name" style={{ color: main }}>{block.name}</span>
                  <span className="preview-block-size" style={{ color: sub }}>{block.size}</span>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

/** Pure presentation of the Appearance settings section. */
export function AppearanceSectionView({
  effectiveTheme,
  themePref,
  accent,
  background,
  mapPalette,
  density,
  uiScale,
  reduceMotion,
  isDefault,
  onUpdate,
  onReset,
}: AppearanceSectionViewProps) {
  const bgLabels =
    effectiveTheme === 'dark' ? strings.settingsBackgroundDark : strings.settingsBackgroundLight;

  return (
    <SettingsSection
      id="appearance"
      title={strings.settingsSectionAppearance}
      isDefault={isDefault}
      onReset={onReset}
    >
      <AppearancePreview theme={effectiveTheme} palette={mapPalette} />

      <SettingsRow label={strings.settingsThemeLabel} description={strings.settingsThemeDesc}>
        <SettingsSegmented<ThemePreference>
          label={strings.settingsThemeLabel}
          value={themePref}
          options={[
            { value: 'dark', label: strings.settingsThemeDark },
            { value: 'light', label: strings.settingsThemeLight },
            { value: 'system', label: strings.settingsThemeSystem },
          ]}
          onChange={(value) => onUpdate({ theme: value })}
        />
      </SettingsRow>

      <SettingsRow label={strings.settingsAccentLabel} description={strings.settingsAccentDesc}>
        <SettingsSegmented<AccentPreference>
          label={strings.settingsAccentLabel}
          value={accent}
          options={[
            { value: 'silver', label: strings.settingsAccentSilver, swatch: accentSwatch(effectiveTheme, 'silver') },
            { value: 'copper', label: strings.settingsAccentCopper, swatch: accentSwatch(effectiveTheme, 'copper') },
            { value: 'brass', label: strings.settingsAccentBrass, swatch: accentSwatch(effectiveTheme, 'brass') },
          ]}
          onChange={(value) => onUpdate({ accent: value })}
        />
      </SettingsRow>

      <SettingsRow label={strings.settingsBackgroundLabel} description={strings.settingsBackgroundDesc}>
        <SettingsSegmented<BackgroundPreference>
          label={strings.settingsBackgroundLabel}
          value={background}
          options={[
            { value: 'graphite', label: bgLabels.graphite, swatch: backgroundSwatch(effectiveTheme, 'graphite') },
            { value: 'carbon', label: bgLabels.carbon, swatch: backgroundSwatch(effectiveTheme, 'carbon') },
            { value: 'neutral', label: bgLabels.neutral, swatch: backgroundSwatch(effectiveTheme, 'neutral') },
          ]}
          onChange={(value) => onUpdate({ background: value })}
        />
      </SettingsRow>

      <SettingsRow label={strings.settingsMapPaletteLabel} description={strings.settingsMapPaletteDesc}>
        <SettingsSegmented<MapPalette>
          label={strings.settingsMapPaletteLabel}
          value={mapPalette}
          options={[
            { value: 'metals', label: strings.settingsMapPaletteMetals },
            { value: 'monochrome', label: strings.settingsMapPaletteMonochrome },
            {
              value: 'high_contrast',
              label: strings.settingsMapPaletteHighContrast,
              ariaLabel: strings.settingsMapPaletteHighContrastAria,
            },
          ]}
          onChange={(value) => onUpdate({ map_palette: value })}
        />
      </SettingsRow>

      <SettingsRow label={strings.settingsDensityLabel} description={strings.settingsDensityDesc}>
        <SettingsSegmented<Density>
          label={strings.settingsDensityLabel}
          value={density}
          options={[
            { value: 'comfortable', label: strings.settingsDensityComfortable },
            { value: 'compact', label: strings.settingsDensityCompact },
          ]}
          onChange={(value) => onUpdate({ density: value })}
        />
      </SettingsRow>

      <SettingsRow label={strings.settingsUiScaleLabel} description={strings.settingsUiScaleDesc}>
        <SettingsSegmented<UiScale>
          label={strings.settingsUiScaleLabel}
          value={uiScale}
          options={UI_SCALE_CHOICES.map((scale) => ({
            value: scale,
            label: strings.settingsUiScaleChoice(scale),
            mono: true,
          }))}
          onChange={(value) => onUpdate({ ui_scale: value })}
        />
      </SettingsRow>

      <SettingsRow label={strings.settingsReduceMotionLabel} description={strings.settingsReduceMotionDesc}>
        <SettingsSegmented<ReduceMotion>
          label={strings.settingsReduceMotionLabel}
          value={reduceMotion}
          options={[
            { value: 'system', label: strings.settingsMotionSystem },
            { value: 'on', label: strings.settingsMotionOn },
            { value: 'off', label: strings.settingsMotionOff },
          ]}
          onChange={(value) => onUpdate({ reduce_motion: value })}
        />
      </SettingsRow>
    </SettingsSection>
  );
}

/** Appearance section connected to granular selectors on the settings store. */
export function SettingsAppearanceSection() {
  const effectiveTheme = useEffectiveTheme();
  const themePref = useSettingsStore((s) => s.settings.theme);
  const accent = useSettingsStore((s) => s.settings.accent);
  const background = useSettingsStore((s) => s.settings.background);
  const mapPalette = useSettingsStore((s) => s.settings.map_palette);
  const density = useSettingsStore((s) => s.settings.density);
  const uiScale = useSettingsStore((s) => s.settings.ui_scale);
  const reduceMotion = useSettingsStore((s) => s.settings.reduce_motion);
  const isDefault = useSettingsStore((s) => isSectionDefault(s.settings, 'appearance'));

  return (
    <AppearanceSectionView
      effectiveTheme={effectiveTheme}
      themePref={themePref}
      accent={accent}
      background={background}
      mapPalette={mapPalette}
      density={density}
      uiScale={uiScale}
      reduceMotion={reduceMotion}
      isDefault={isDefault}
      onUpdate={(patch) => void useSettingsStore.getState().update(patch)}
      onReset={() => void useSettingsStore.getState().resetSection('appearance')}
    />
  );
}
