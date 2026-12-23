import { Fragment } from 'react';
import type { DiscardSummary } from '../api';
import { formatInt } from '../format';
import { strings } from '../strings';
import { CircleAlert, Icon } from './Icon';

/** Files named one by one; the others are counted. */
const NAMED = 3;

/** Warns about the files of which no copy would stay. */
export function LastCopiesNote({ summary }: { summary: DiscardSummary }) {
  const total = summary.last_copies_total;
  if (total === 0) return null;
  const named = summary.last_copies.slice(0, NAMED);
  return (
    <p className="last-copies">
      <Icon icon={CircleAlert} />
      <span>
        {strings.noCopyLeft(formatInt(total), total === 1)}{' '}
        {named.map((file, i) => (
          <Fragment key={file.id}>
            {i > 0 && ', '}
            <bdi>{file.name}</bdi>
          </Fragment>
        ))}
        {total > named.length && ` ${strings.andMore(formatInt(total - named.length))}`}
      </span>
    </p>
  );
}
