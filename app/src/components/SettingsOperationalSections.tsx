import { useId, useRef, useState } from 'react';
import { openAppFolder, type OverviewRefreshSecs } from '../api';
import { useSettingsStore } from '../hooks/useSettings';
import {
  DEFAULT_AUTO_SNAPSHOT_KEEP,
  MAX_AUTO_SNAPSHOT_KEEP,
  OVERVIEW_REFRESH_CHOICES,
  isSectionDefault,
} from '../settingsModel';
import { useAppStore } from '../store';
import { strings } from '../strings';
import { FolderOpen, Icon } from './Icon';
import { SettingsRow, SettingsSection, SettingsSegmented, SettingsSwitch } from './SettingsControls';

/** Snapshots section: automatic snapshot retention (Off / Keep 1-50) and local folder button. */
export function SettingsSnapshotsSection() {
  const loaded = useSettingsStore((s) => s.loaded);
  const keep = useSettingsStore((s) => s.settings.auto_snapshot_keep);
  const isDefault = useSettingsStore((s) => isSectionDefault(s.settings, 'snapshots'));
  const lastNonZero = useRef(keep > 0 ? keep : DEFAULT_AUTO_SNAPSHOT_KEEP);
  const [draft, setDraft] = useState<{ base: number; text: string } | null>(null);
  const [folderError, setFolderError] = useState<string | null>(null);

  const enabled = keep > 0;
  const inputValue = draft && draft.base === keep ? draft.text : String(keep);

  const setKeep = (value: number) => {
    const clamped = Math.max(0, Math.min(MAX_AUTO_SNAPSHOT_KEEP, Math.round(value)));
    if (clamped > 0) lastNonZero.current = clamped;
    setDraft(null);
    void useSettingsStore.getState().update({ auto_snapshot_keep: clamped });
  };

  const openSnapshots = () => {
    setFolderError(null);
    void openAppFolder('snapshots').catch((error: unknown) =>
      setFolderError(strings.settingsOpenFolderFailed(String(error))),
    );
  };

  return (
    <SettingsSection
      id="snapshots"
      title={strings.settingsSectionSnapshots}
      isDefault={isDefault}
      onReset={() => {
        setDraft(null);
        void useSettingsStore.getState().resetSection('snapshots');
      }}
    >
      <SettingsRow
        label={strings.settingsAutoSnapshotsLabel}
        description={strings.settingsAutoSnapshotsDesc}
      >
        <SettingsSegmented<'off' | 'keep'>
          label={strings.settingsAutoSnapshotsLabel}
          value={enabled ? 'keep' : 'off'}
          options={[
            { value: 'off', label: strings.autoSnapshotsOff },
            { value: 'keep', label: strings.settingsAutoSnapshotsKeep },
          ]}
          onChange={(mode) => {
            if (mode === 'off') {
              if (keep > 0) lastNonZero.current = keep;
              setKeep(0);
            } else {
              setKeep(lastNonZero.current > 0 ? lastNonZero.current : DEFAULT_AUTO_SNAPSHOT_KEEP);
            }
          }}
        />
        {enabled && (
          <input
            type="number"
            className="number-input"
            min={0}
            max={MAX_AUTO_SNAPSHOT_KEEP}
            step={1}
            disabled={!loaded}
            value={inputValue}
            aria-label={strings.settingsAutoSnapshotsCountLabel}
            onChange={(e) => {
              const raw = e.target.value;
              setDraft({ base: keep, text: raw });
              if (raw.trim() === '') return;
              const parsed = Number.parseInt(raw, 10);
              if (!Number.isNaN(parsed)) setKeep(parsed);
            }}
            onBlur={() => {
              if (!draft) return;
              const parsed = Number.parseInt(draft.text, 10);
              if (Number.isNaN(parsed)) setDraft(null);
              else setKeep(parsed);
            }}
          />
        )}
      </SettingsRow>

      <SettingsRow
        label={strings.settingsSnapshotsFolderLabel}
        description={strings.settingsSnapshotsFolderDesc}
      >
        <button type="button" className="btn" onClick={openSnapshots}>
          <Icon icon={FolderOpen} />
          {strings.settingsOpenFolder}
        </button>
      </SettingsRow>

      {folderError && (
        <div className="settings-row">
          <p className="setting-error" role="alert">{folderError}</p>
        </div>
      )}
    </SettingsSection>
  );
}

/** Overview section: live refresh interval and pause-when-hidden toggle. */
export function SettingsOverviewSection() {
  const loaded = useSettingsStore((s) => s.loaded);
  const refreshSecs = useSettingsStore((s) => s.settings.overview_refresh_secs);
  const pauseHidden = useSettingsStore((s) => s.settings.overview_pause_hidden);
  const isDefault = useSettingsStore((s) => isSectionDefault(s.settings, 'overview'));
  const baseId = useId();

  return (
    <SettingsSection
      id="overview"
      title={strings.settingsSectionOverview}
      isDefault={isDefault}
      onReset={() => void useSettingsStore.getState().resetSection('overview')}
    >
      <SettingsRow
        label={strings.settingsOverviewRefreshLabel}
        description={strings.settingsOverviewRefreshDesc}
      >
        <SettingsSegmented<OverviewRefreshSecs>
          label={strings.settingsOverviewRefreshLabel}
          value={refreshSecs}
          options={OVERVIEW_REFRESH_CHOICES.map((secs) => ({
            value: secs,
            label: strings.settingsOverviewRefreshChoice(secs),
            mono: true,
          }))}
          onChange={(value) =>
            void useSettingsStore.getState().update({ overview_refresh_secs: value })
          }
        />
      </SettingsRow>

      <SettingsRow
        label={strings.settingsOverviewPauseLabel}
        description={strings.settingsOverviewPauseDesc}
        labelId={`${baseId}-pause-label`}
        descId={`${baseId}-pause-desc`}
      >
        <SettingsSwitch
          checked={pauseHidden}
          disabled={!loaded}
          ariaLabelledBy={`${baseId}-pause-label`}
          ariaDescribedBy={`${baseId}-pause-desc`}
          onChange={(checked) =>
            void useSettingsStore.getState().update({ overview_pause_hidden: checked })
          }
        />
      </SettingsRow>
    </SettingsSection>
  );
}

/** Cleanup section: confirmation prompt before moving files to Recycle Bin / Trash. */
export function SettingsCleanupSection() {
  const isMac = useAppStore((s) => s.isMac);
  const loaded = useSettingsStore((s) => s.loaded);
  const confirmTrash = useSettingsStore((s) => s.settings.confirm_before_trash);
  const isDefault = useSettingsStore((s) => isSectionDefault(s.settings, 'cleanup'));
  const baseId = useId();
  const bin = strings.trashBinName(isMac);

  return (
    <SettingsSection
      id="cleanup"
      title={strings.settingsSectionCleanup}
      isDefault={isDefault}
      onReset={() => void useSettingsStore.getState().resetSection('cleanup')}
    >
      <SettingsRow
        label={strings.settingsConfirmTrashLabel(bin)}
        description={strings.settingsConfirmTrashDesc(bin)}
        labelId={`${baseId}-trash-label`}
        descId={`${baseId}-trash-desc`}
      >
        <SettingsSwitch
          checked={confirmTrash}
          disabled={!loaded}
          ariaLabelledBy={`${baseId}-trash-label`}
          ariaDescribedBy={`${baseId}-trash-desc`}
          onChange={(checked) =>
            void useSettingsStore.getState().update({ confirm_before_trash: checked })
          }
        />
      </SettingsRow>
    </SettingsSection>
  );
}
