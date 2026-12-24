import type { ComponentProps } from 'react';

/**
 * A button for what must not happen twice by accident: the second click of a double click and
 * the repeats of a held key do nothing.
 */
export function OnceButton({ onPress, ...props }: Omit<ComponentProps<'button'>, 'type' | 'onClick' | 'onKeyDown'> & {
  onPress(): void;
}) {
  return (
    <button
      {...props}
      type="button"
      onKeyDown={(event) => event.repeat && event.preventDefault()}
      onClick={(event) => event.detail <= 1 && onPress()}
    />
  );
}
