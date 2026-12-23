import { spellControls } from '../names';

/** A file name or path that cannot turn the text around it nor hide how it ends. */
export function FileName({ text }: { text: string }) {
  return <bdi>{spellControls(text)}</bdi>;
}
