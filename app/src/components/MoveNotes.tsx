import { Fragment } from 'react';
import type { DiscardItem, DiscardSummary, Unseen } from '../api';
import { formatInt } from '../format';
import { strings } from '../strings';
import { FileName } from './FileName';
import { CircleAlert, Icon, TriangleAlert } from './Icon';

/** Files named one by one; the others are counted. */
const NAMED = 3;

/** Something to know before a move, with the names of the first items it is about. */
function MoveNote({ text, items = [], total = items.length, danger = false }: {
  text: string;
  items?: readonly { id: number; name: string }[];
  total?: number;
  danger?: boolean;
}) {
  const named = items.slice(0, NAMED);
  return (
    <p className={danger ? 'move-note danger' : 'move-note'}>
      <Icon icon={danger ? CircleAlert : TriangleAlert} />
      <span>
        {text}{' '}
        {named.map((item, i) => (
          <Fragment key={item.id}>
            {i > 0 && ', '}
            <FileName text={item.name} />
          </Fragment>
        ))}
        {total > named.length && ` ${strings.andMore(formatInt(total - named.length))}`}
      </span>
    </p>
  );
}

/** Warns about the files of which no copy would stay. */
export function LastCopiesNote({ summary }: { summary: DiscardSummary }) {
  const total = summary.last_copies_total;
  if (total === 0) return null;
  return (
    <MoveNote danger text={strings.noCopyLeft(formatInt(total), total === 1)}
      items={summary.last_copies} total={total} />
  );
}

/** What moving one item affects although its size does not tell. */
export function UnseenNote({ item, isDir }: { item: Unseen; isDir: boolean }) {
  return (
    <>
      {item.incomplete && <MoveNote text={strings.holdsMore} />}
      {item.in_cloud && <MoveNote text={isDir ? strings.partlyInCloud : strings.onlyInCloud} />}
    </>
  );
}

/** The same for every item of a list. */
export function UnseenNotes({ items }: { items: readonly DiscardItem[] }) {
  const incomplete = items.filter((item) => item.incomplete);
  const inCloud = items.filter((item) => item.in_cloud);
  return (
    <>
      {incomplete.length > 0 && <MoveNote items={incomplete}
        text={strings.manyHoldMore(formatInt(incomplete.length), incomplete.length === 1)} />}
      {inCloud.length > 0 && <MoveNote items={inCloud}
        text={strings.manyInCloud(formatInt(inCloud.length), inCloud.length === 1)} />}
    </>
  );
}
