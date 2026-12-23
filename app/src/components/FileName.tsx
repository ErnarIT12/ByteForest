import { spellControls, splitPath } from '../names';

/** A file name or path that cannot turn the text around it nor hide how it ends. */
export function FileName({ text }: { text: string }) {
  return <bdi>{spellControls(text)}</bdi>;
}

/** Folders of a path. When they are cut, a character, "…" and the separator behind them stay. */
function Folders({ text, className }: { text: string; className: string }) {
  if (!text) return null;
  return (
    <span className={className} style={{ minWidth: `${Math.min(3, text.length)}ch` }}>
      <span><FileName text={text.slice(0, -1)} /></span>
      {text.slice(-1)}
    </span>
  );
}

/** A path in one line. Where room is short its beginning is cut first and its name last. */
export function PathText({ path }: { path: string }) {
  const { head, parent, name } = splitPath(path);
  return (
    <span className="path-text">
      <Folders className="path-head" text={head} />
      <Folders className="path-parent" text={parent} />
      <span className="path-name"><FileName text={name} /></span>
    </span>
  );
}
