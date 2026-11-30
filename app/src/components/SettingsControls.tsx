import type { ReactNode } from 'react';
import { strings } from '../strings';

export interface SegmentedOption<T extends string | number> {
  value: T;
  label: string;
  ariaLabel?: string;
  swatch?: string;
  mono?: boolean;
}

/** Framed settings card with a header and an optional quiet "Reset to defaults" button. */
export function SettingsSection({
  id,
  title,
  isDefault,
  onReset,
  children,
}: {
  id: string;
  title: string;
  isDefault?: boolean;
  onReset?: () => void;
  children: ReactNode;
}) {
  const headingId = `settings-heading-${id}`;
  return (
    <section id={`settings-${id}`} className="settings-section" aria-labelledby={headingId}>
      <header className="settings-section-head">
        <h2 id={headingId} tabIndex={-1}>{title}</h2>
        {onReset && (
          <button
            type="button"
            className="settings-reset"
            disabled={isDefault}
            aria-label={strings.settingsResetSectionAria(title)}
            onClick={onReset}
          >
            {strings.settingsResetSection}
          </button>
        )}
      </header>
      <div className="settings-rows">{children}</div>
    </section>
  );
}

/** Standard setting row: primary label, single-line secondary description, right-aligned control. */
export function SettingsRow({
  label,
  description,
  labelId,
  descId,
  children,
}: {
  label: string;
  description: string;
  labelId?: string;
  descId?: string;
  children: ReactNode;
}) {
  return (
    <div className="settings-row">
      <div className="settings-row-copy">
        <span id={labelId} className="settings-row-label">{label}</span>
        <p id={descId} className="settings-row-desc">{description}</p>
      </div>
      <div className="settings-row-control">{children}</div>
    </div>
  );
}

/** Redesigned flat pill switch (`role="switch"`). */
export function SettingsSwitch({
  checked,
  disabled,
  ariaLabel,
  ariaLabelledBy,
  ariaDescribedBy,
  onChange,
}: {
  checked: boolean;
  disabled?: boolean;
  ariaLabel?: string;
  ariaLabelledBy?: string;
  ariaDescribedBy?: string;
  onChange: (checked: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      className="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      aria-labelledby={ariaLabelledBy}
      aria-describedby={ariaDescribedBy}
      disabled={disabled}
      onClick={() => onChange(!checked)}
    >
      <span className="switch-thumb" aria-hidden="true" />
    </button>
  );
}

/** Segmented button group matching the redesign's `.segmented` primitive. */
export function SettingsSegmented<T extends string | number>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly SegmentedOption<T>[];
  onChange: (value: T) => void;
}) {
  return (
    <div className="segmented" role="radiogroup" aria-label={label}>
      {options.map((opt, index) => (
        <button
          key={String(opt.value)}
          type="button"
          className={opt.mono ? 'settings-mono' : undefined}
          data-value={String(opt.value)}
          role="radio"
          aria-checked={value === opt.value}
          tabIndex={value === opt.value ? 0 : -1}
          onKeyDown={(event) => {
            const last = options.length - 1;
            let next: number;
            switch (event.key) {
              case 'ArrowRight': case 'ArrowDown': next = (index + 1) % options.length; break;
              case 'ArrowLeft': case 'ArrowUp': next = (index + last) % options.length; break;
              case 'Home': next = 0; break;
              case 'End': next = last; break;
              default: return;
            }
            event.preventDefault();
            event.currentTarget.parentElement?.querySelectorAll('button')[next]?.focus();
            onChange(options[next].value);
          }}
          aria-label={opt.ariaLabel}
          title={opt.ariaLabel}
          onClick={() => onChange(opt.value)}
        >
          {opt.swatch && (
            <span
              className="settings-swatch"
              aria-hidden="true"
              style={{ background: opt.swatch }}
            />
          )}
          {opt.label}
        </button>
      ))}
    </div>
  );
}
