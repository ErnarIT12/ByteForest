import { spellControls, splitPath } from '../names';

/** A file name or path that cannot turn the text around it nor hide how it ends. */
export function FileName({ text }: { text: string }) {
  return <bdi>{spellControls(text)}</bdi>;
}

/** A path in one line. Where room is short its beginning is cut first and its name last. */
export function PathText({ path }: { path: string }) {
  const { head, parent, name } = splitPath(path);
  return (
    <span className="path-text">
      {head && <span className="path-head"><FileName text={head} /></span>}
      {parent && <span className="path-parent"><FileName text={parent} /></span>}
      <span className="path-name"><FileName text={name} /></span>
    </span>
  );
}
