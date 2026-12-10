/**
 * Recognizes Fluid and HTML syntax in template text: quoted strings with
 * backslash escapes, shorthand syntax (`{…}`), tags, comments and the other
 * source ranges the formatter keeps as written.
 *
 * Unlike a compiler's lexer, nothing is skipped or normalized: results are
 * offsets into the scanned text, which callers slice to get the original code,
 * whitespace and comments included. Offsets are zero-based UTF-16 indices and
 * ranges end exclusively, like `String#slice`.
 *
 * Nothing here depends on Prettier, placeholders or formatting options. Sticky
 * regexes are only used through `matchSticky()`, which sets `lastIndex` right
 * before matching; global regexes are created per call. So no scan can affect
 * another one, also not a nested one.
 */
import { matchShorthand, matchSticky } from './shorthand.js';
import { findTagEnd, VIEWHELPER_TAG } from './tags.js';
import type { SourceRange } from './types.js';

/** A construct `scanToken()` recognized, starting at `start`. */
export type Token =
  /** Fluid shorthand syntax or a ternary expression: `{item.title}`. */
  | { kind: 'shorthand'; start: number; end: number }
  /**
   * From `<!-- prettier-ignore-start -->` to `<!-- prettier-ignore-end -->`
   * (or the end of the text), also in `<f:comment>`.
   */
  | { kind: 'ignoreRange'; start: number; end: number; terminated: boolean }
  /** `<!-- … -->` or `<![CDATA[ … ]]>`, up to the end of the text if unterminated. */
  | { kind: 'comment' | 'cdata'; start: number; end: number; terminated: boolean }
  /**
   * A (nested) `<f:comment>` element, up to the end of the text if unclosed.
   * `directive` is the Prettier directive it only consists of, e.g.
   * `prettier-ignore` or `display: block`.
   */
  | {
      kind: 'fluidComment';
      start: number;
      end: number;
      terminated: boolean;
      directive: string | undefined;
    }
  /** The start of a ViewHelper tag: `<f:if` or `</f:if`, without attributes. */
  | {
      kind: 'viewHelperTag';
      start: number;
      end: number;
      closing: boolean;
      namespace: string;
      name: string;
    }
  /**
   * The opening tag of a `<script>`/`<style>`/`<title>` element (`start` to
   * `end`) and its body, up to the closing tag or the end of the text.
   */
  | {
      kind: 'rawTextElement';
      start: number;
      end: number;
      body: SourceRange;
    };

const VIEWHELPER_NAME = '[a-zA-Z0-9.]*:[a-zA-Z0-9.]+';

/**
 * `<!-- prettier-ignore-start -->`, also wrapped in `<f:comment>` so it does
 * not end up in the rendered HTML.
 */
function ignoreRangeMarker(kind: 'start' | 'end', flags: string): RegExp {
  const comment = `<!--\\s*prettier-ignore-${kind}\\s*-->`;

  return new RegExp(`${comment}|<f:comment\\s*>\\s*${comment}\\s*</f:comment\\s*>`, flags);
}

const TOKEN = {
  htmlComment: /<!--[\s\S]*?(?:-->|$)/y,
  cdata: /<!\[CDATA\[[\s\S]*?(?:\]\]>|$)/y,
  fluidComment: /<f:comment\s*(\/?)>/y,
  viewHelperTag: VIEWHELPER_TAG,
  rawTextOpen: /<(script|style|title)\b/iy,
  ignoreStart: ignoreRangeMarker('start', 'y'),
};

const DIRECTIVE = String.raw`<!--\s*(?:prettier-ignore(?!-(?:start|end)\b)|display:)[\s\S]*?-->`;
function directiveBefore(directive: string): RegExp {
  return new RegExp(String.raw`(?:${directive}|<f:comment\s*>\s*${directive}\s*</f:comment\s*>)\s*$`);
}

const DIRECTIVE_COMMENT = directiveBefore(DIRECTIVE);
// Prettier matches `prettier-ignore` exactly; `-attribute` keeps the content.
const IGNORE_COMMENT = directiveBefore(String.raw`<!--\s*prettier-ignore\s*-->`);
const IGNORE_ATTRIBUTE_COMMENT = directiveBefore(String.raw`<!--\s*prettier-ignore-attribute\b[\s\S]*?-->`);

/**
 * A directive such as `<!-- display: block -->` in `<f:comment>`, so it does
 * not end up in the rendered HTML.
 */
const FLUID_DIRECTIVE_COMMENT =
  /^<f:comment\s*>\s*<!--\s*(prettier-ignore(?:-attribute(?:\s[\s\S]*?)?)?|display:\s*[\w-]+)\s*-->\s*<\/f:comment\s*>$/;

const VIEWHELPER_TAG_ANYWHERE = new RegExp(`</?${VIEWHELPER_NAME}`);

/**
 * Whether a script/style body contains Fluid code. Such bodies are not valid
 * JS/CSS, and formatting them could alter Fluid syntax (e.g. swap quotes).
 */
export function containsFluid(text: string): boolean {
  if (VIEWHELPER_TAG_ANYWHERE.test(text)) return true;
  for (let i = text.indexOf('{'); i !== -1; i = text.indexOf('{', i + 1)) {
    if (matchShorthand(text, i) !== -1) return true;
  }

  return false;
}

/**
 * The Fluid or HTML construct starting at `index` that the preprocessor
 * handles, or undefined. Checked in this order, as the first match wins.
 */
export function scanToken(text: string, index: number): Token | undefined {
  if (text[index] === '{') {
    const end = matchShorthand(text, index);

    return end === -1 ? undefined : { kind: 'shorthand', start: index, end };
  }
  if (text[index] !== '<') return undefined;

  return (
    scanIgnoreRange(text, index) ??
    scanMatch('comment', TOKEN.htmlComment, text, index) ??
    scanMatch('cdata', TOKEN.cdata, text, index) ??
    scanFluidComment(text, index) ??
    scanViewHelperTag(text, index) ??
    scanRawTextElement(text, index)
  );
}

function scanMatch(kind: 'comment' | 'cdata', regex: RegExp, text: string, index: number): Token | undefined {
  const match = matchSticky(regex, text, index);

  if (!match) return undefined;
  const end = index + match[0].length;

  return { kind, start: index, end, terminated: text.startsWith(kind === 'cdata' ? ']]>' : '-->', end - 3) };
}

/**
 * Prettier's `html` parser has no range ignore, so everything from
 * `prettier-ignore-start` to `prettier-ignore-end` (or the end of the
 * template) is kept as written.
 */
function scanIgnoreRange(text: string, index: number): Token | undefined {
  const start = matchSticky(TOKEN.ignoreStart, text, index);
  if (!start) return undefined;
  const endMarker = ignoreRangeMarker('end', 'g');
  endMarker.lastIndex = index + start[0].length;
  const terminated = endMarker.exec(text) !== null;

  return { kind: 'ignoreRange', start: index, end: terminated ? endMarker.lastIndex : text.length, terminated };
}

function scanFluidComment(text: string, index: number): Token | undefined {
  const open = matchSticky(TOKEN.fluidComment, text, index);
  if (!open) return undefined;
  if (open[1]) {
    return {
      kind: 'fluidComment',
      start: index,
      end: index + open[0].length,
      terminated: true,
      directive: undefined,
    };
  }
  // Fluid comments nest; find the matching closing tag.
  const tags = /<(\/?)f:comment\s*(\/?)>/g;
  tags.lastIndex = index + open[0].length;
  let depth = 1;
  for (let match; depth > 0 && (match = tags.exec(text));) {
    if (!match[2]) {
      depth += match[1] ? -1 : 1;
    }
  }
  const end = depth === 0 ? tags.lastIndex : text.length;
  const directive = FLUID_DIRECTIVE_COMMENT.exec(text.slice(index, end))?.[1];

  return { kind: 'fluidComment', start: index, end, terminated: depth === 0, directive };
}

function scanViewHelperTag(text: string, index: number): Token | undefined {
  const match = matchSticky(TOKEN.viewHelperTag, text, index);
  if (!match) return undefined;
  const [tag, slash, namespace, name] = match;

  return {
    kind: 'viewHelperTag',
    start: index,
    end: index + tag.length,
    closing: slash === '/',
    namespace,
    name,
  };
}

function scanRawTextElement(text: string, index: number): Token | undefined {
  const open = matchSticky(TOKEN.rawTextOpen, text, index);
  const tagEnd = open ? findTagEnd(text, index) : -1;
  if (!open || tagEnd === -1) return undefined;
  const close = new RegExp(`</${open[1]}`, 'ig');
  close.lastIndex = tagEnd;
  const bodyEnd = close.exec(text)?.index ?? text.length;

  return {
    kind: 'rawTextElement',
    start: index,
    end: tagEnd,
    body: { start: tagEnd, end: bodyEnd },
  };
}

/**
 * Whether `<!-- prettier-ignore -->`, `<!-- display: x -->` or the like (also
 * in `<f:comment>`) directly precedes `index`; such directives must stay
 * adjacent to their tag.
 */
export function followsDirective(text: string, index: number): boolean {
  return DIRECTIVE_COMMENT.test(text.slice(Math.max(0, index - 500), index));
}

/** Whether exactly `<!-- prettier-ignore -->` (also in `<f:comment>`) precedes `index`. */
export function followsIgnoreDirective(text: string, index: number): boolean {
  return IGNORE_COMMENT.test(text.slice(Math.max(0, index - 500), index));
}

/** Whether `<!-- prettier-ignore-attribute … -->` (also in `<f:comment>`) precedes `index`. */
export function followsIgnoreAttributeDirective(text: string, index: number): boolean {
  return IGNORE_ATTRIBUTE_COMMENT.test(text.slice(Math.max(0, index - 500), index));
}
