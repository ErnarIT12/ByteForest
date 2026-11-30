import { useId, useState } from 'react';
import { useSettingsStore } from '../hooks/useSettings';
import { addExclusion, isSectionDefault, removeExclusion } from '../settingsModel';
import { useAppStore } from '../store';
import { strings } from '../strings';
import { Icon, X } from './Icon';
import { SettingsRow, SettingsSection, SettingsSwitch } from './SettingsControls';

/** Scanning section: Windows auto-elevation, default hidden files in duplicates, and exclusions list. */
export function SettingsScanningSection() {
  const isMac = useAppStore((s) => s.isMac);
  const loaded = useSettingsStore((s) => s.loaded);
  const alwaysElevated = useSettingsStore((s) => s.settings.always_elevated);
  const includeHidden = useSettingsStore((s) => s.settings.include_hidden_by_default);
  const exclusions = useSettingsStore((s) => s.settings.exclusions);
  const isDefault = useSettingsStore((s) => isSectionDefault(s.settings, 'scanning', isMac));

  const [draft, setDraft] = useState('');
  const [draftError, setDraftError] = useState<string | null>(null);
  const [visibleCount, setVisibleCount] = useState(50);
  const baseId = useId();

  const addDraft = () => {
    const result = addExclusion(exclusions, draft);
    if (!result.ok) {
      if (result.reason === 'tooLong') setDraftError(strings.exclusionTooLong);
      else if (result.reason === 'tooMany') setDraftError(strings.exclusionTooMany);
      return;
    }
    setDraftError(null);
    setDraft('');
    if (result.list.length !== exclusions.length) {
      void useSettingsStore.getState().update({ exclusions: result.list });
    }
  };

  return (
    <SettingsSection
      id="scanning"
      title={strings.settingsSectionScanning}
      isDefault={isDefault}
      onReset={() => void useSettingsStore.getState().resetSection('scanning', isMac)}
    >
      {!isMac && (
        <SettingsRow
          label={strings.alwaysElevated}
          description={strings.settingsAlwaysElevatedDesc}
          labelId={`${baseId}-elevated-label`}
          descId={`${baseId}-elevated-desc`}
        >
          <SettingsSwitch
            checked={alwaysElevated}
            disabled={!loaded}
            ariaLabelledBy={`${baseId}-elevated-label`}
            ariaDescribedBy={`${baseId}-elevated-desc`}
            onChange={(checked) => void useSettingsStore.getState().update({ always_elevated: checked })}
          />
        </SettingsRow>
      )}

      <SettingsRow
        label={strings.settingsIncludeHiddenLabel}
        description={strings.settingsIncludeHiddenDesc}
        labelId={`${baseId}-hidden-label`}
        descId={`${baseId}-hidden-desc`}
      >
        <SettingsSwitch
          checked={includeHidden}
          disabled={!loaded}
          ariaLabelledBy={`${baseId}-hidden-label`}
          ariaDescribedBy={`${baseId}-hidden-desc`}
          onChange={(checked) =>
            void useSettingsStore.getState().update({ include_hidden_by_default: checked })
          }
        />
      </SettingsRow>

      <div className="settings-exclusions">
        <div className="settings-exclusions-head">
          <span className="settings-row-label" id={`${baseId}-excl-label`}>
            {strings.exclusionsTitle}
          </span>
          <p className="settings-row-desc" id={`${baseId}-excl-desc`}>
            {strings.settingsExclusionsDesc}
          </p>
        </div>

        {exclusions.length === 0 ? (
          <p className="settings-exclusion-empty">{strings.settingsExclusionsEmpty}</p>
        ) : (
          <ul className="settings-exclusion-list" aria-labelledby={`${baseId}-excl-label`}>
            {exclusions.slice(0, visibleCount).map((pattern) => (
              <li key={pattern}>
                <code title={pattern}>{pattern}</code>
                <button
                  type="button"
                  className="icon-btn"
                  aria-label={strings.exclusionRemove(pattern)}
                  title={strings.exclusionRemove(pattern)}
                  onClick={() =>
                    void useSettingsStore
                      .getState()
                      .update({ exclusions: removeExclusion(exclusions, pattern) })
                  }
                >
                  <Icon icon={X} />
                </button>
              </li>
            ))}
          </ul>
        )}

        {exclusions.length > visibleCount && (
          <button type="button" className="btn" onClick={() => setVisibleCount(visibleCount + 50)}>
            {strings.settingsShowMoreExclusions}
          </button>
        )}

        <form
          className="settings-exclusion-add"
          onSubmit={(e) => {
            e.preventDefault();
            addDraft();
          }}
        >
          <input
            type="text"
            value={draft}
            disabled={!loaded}
            maxLength={400}
            placeholder={strings.exclusionPlaceholder}
            aria-label={strings.exclusionInputLabel}
            aria-describedby={`${baseId}-excl-desc`}
            spellCheck={false}
            onChange={(e) => {
              setDraft(e.target.value);
              setDraftError(null);
            }}
          />
          <button type="submit" className="btn" disabled={!loaded || draft.trim() === ''}>
            {strings.exclusionAdd}
          </button>
        </form>

        {draftError && (
          <p className="setting-error" role="alert">
            {draftError}
          </p>
        )}
      </div>
    </SettingsSection>
  );
}
