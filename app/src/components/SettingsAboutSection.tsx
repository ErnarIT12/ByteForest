import { useState } from 'react';
import pkg from '../../package.json';
import { openAppFolder, type AppFolder } from '../api';
import { chordText } from '../keys';
import { requestQuit } from '../quit';
import { shortcut } from '../shortcuts';
import { useAppStore } from '../store';
import { strings } from '../strings';
import { FolderOpen, Icon, LogOut } from './Icon';
import { SettingsRow, SettingsSection } from './SettingsControls';

const DATA_FOLDERS: readonly { folder: AppFolder; label: string }[] = [
  { folder: 'settings', label: strings.settingsFolderSettings },
  { folder: 'logs', label: strings.settingsFolderLogs },
  { folder: 'snapshots', label: strings.settingsFolderSnapshots },
];

/** About section: version, license, local data folder launchers, and Quit ByteForest. */
export function SettingsAboutSection() {
  const isMac = useAppStore((s) => s.isMac);
  const [folderError, setFolderError] = useState<string | null>(null);

  const openFolder = (folder: AppFolder) => {
    setFolderError(null);
    void openAppFolder(folder).catch((error: unknown) =>
      setFolderError(strings.settingsOpenFolderFailed(String(error))),
    );
  };

  return (
    <SettingsSection id="about" title={strings.settingsSectionAbout}>
      <SettingsRow
        label={strings.settingsVersionLabel}
        description={strings.settingsVersionDesc}
      >
        <span className="settings-value-mono">{pkg.version}</span>
      </SettingsRow>

      <SettingsRow
        label={strings.settingsLicenseLabel}
        description={strings.settingsLicenseDesc}
      >
        <span className="settings-value-mono">{pkg.license}</span>
      </SettingsRow>

      <SettingsRow
        label={strings.settingsDataFoldersLabel}
        description={strings.settingsDataFoldersDesc}
      >
        <div className="settings-folder-links">
          {DATA_FOLDERS.map(({ folder, label }) => (
            <button
              key={folder}
              type="button"
              className="btn"
              onClick={() => openFolder(folder)}
            >
              <Icon icon={FolderOpen} />
              {label}
            </button>
          ))}
        </div>
      </SettingsRow>

      {folderError && (
        <div className="settings-row">
          <p className="setting-error" role="alert">{folderError}</p>
        </div>
      )}

      <SettingsRow label={strings.quitApp} description={strings.settingsQuitDesc}>
        <button type="button" className="quit-row" onClick={requestQuit}>
          <Icon icon={LogOut} />
          <span>{strings.quitApp}</span>
          <kbd>{chordText(shortcut('quit')[isMac ? 'mac' : 'windows'][0], isMac)}</kbd>
        </button>
      </SettingsRow>
    </SettingsSection>
  );
}
