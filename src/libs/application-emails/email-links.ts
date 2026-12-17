/**
 * Links in the team's email wording (feedback 2026-12-17: "can we add a link in the application
 * email?"). A pasted web address becomes a link, and `[words](https://…)` shows the words instead.
 * Only http(s) addresses count; everything else stays plain text.
 */

export type TextPiece =
  | { kind: 'text'; text: string }
  | { kind: 'link'; label: string; url: string };

const MAX_LABEL_LENGTH = 200;
const LINK = new RegExp(
  String.raw`\[([^\]\r\n]{1,${MAX_LABEL_LENGTH}})\]\((https?:\/\/[^\s()<>"]+)\)|https?:\/\/[^\s<>"]+`,
  'gi'
);
/** Punctuation that ends a sentence rather than the address ("see https://x.org."). */
const TRAILING_PUNCTUATION = /[.,;:!?'")\]]+$/;

function isWebAddress(value: string): boolean {
  try {
    const { protocol } = new URL(value);
    return protocol === 'https:' || protocol === 'http:';
  } catch {
    return false;
  }
}

function pushText(pieces: TextPiece[], text: string): void {
  if (!text) return;
  const last = pieces[pieces.length - 1];
  if (last?.kind === 'text') pieces[pieces.length - 1] = { kind: 'text', text: last.text + text };
  else pieces.push({ kind: 'text', text });
}

/** Splits the team's text into plain pieces and links, in order. */
export function splitLinks(text: string): TextPiece[] {
  const pieces: TextPiece[] = [];
  let index = 0;
  for (const match of text.matchAll(LINK)) {
    const start = match.index ?? 0;
    pushText(pieces, text.slice(index, start));
    const [whole, label, namedUrl] = match;
    if (namedUrl !== undefined) {
      if (isWebAddress(namedUrl)) pieces.push({ kind: 'link', label, url: namedUrl });
      else pushText(pieces, whole);
    } else {
      const url = whole.replace(TRAILING_PUNCTUATION, '');
      if (isWebAddress(url)) pieces.push({ kind: 'link', label: url, url });
      else pushText(pieces, url);
      pushText(pieces, whole.slice(url.length));
    }
    index = start + whole.length;
  }
  pushText(pieces, text.slice(index));
  return pieces;
}
