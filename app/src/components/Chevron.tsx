import { ChevronRight, Icon } from './Icon';

/** Points to what is closed and down to what is open. */
export function Chevron({ open }: { open: boolean }) {
  return <Icon icon={ChevronRight} className={`chevron${open ? ' open' : ''}`} />;
}
