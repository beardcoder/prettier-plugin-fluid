/**
 * Recognizes HTML and ViewHelper tags in template text: where a tag and its
 * element end, its attribute values and the root element of a template.
 * Offsets are as in `shorthand.ts`.
 */
import { hasTextContent, isVoidElement, type ViewHelperRules } from './elements.js';
import { DECLARATION, escapeRegExp, matchShorthand, matchSticky, skipQuoted } from './shorthand.js';
import type { SourceRange } from './types.js';

/** An HTML or ViewHelper tag `scanTag()` recognized. */
export type TagScan =
  | {
      kind: 'tag';
      start: number;
      /** After the tag's `>`. */
      end: number;
      closing: boolean;
      /** As written; may contain Fluid expressions: `h{level}`. */
      name: string;
      selfClosing: boolean;
    }
  /** A tag without `>`, e.g. at the end of the text. */
  | { kind: 'unterminatedTag'; start: number; closing: boolean; name: string };

/** Markup `scanDeclaration()` recognized; `end` is the text's length if unterminated. */
export interface Declaration {
  kind: 'comment' | 'cdata' | 'declaration';
  start: number;
  end: number;
  terminated: boolean;
}

export const VIEWHELPER_TAG = /<(\/?)([a-zA-Z0-9.]+):([a-zA-Z0-9.]+)/y;
// Tag names may contain Fluid expressions: <h{level}>.
const ANY_TAG = /<(\/?)([a-zA-Z][^\s/>]*)/y;

/**
 * The HTML or ViewHelper tag starting at `index`, or undefined if there is
 * none. Comments and declarations (`<!…>`) are no tags, see `scanDeclaration()`.
 */
export function scanTag(text: string, index: number): TagScan | undefined {
  const match = matchSticky(ANY_TAG, text, index);
  if (!match) return undefined;
  const [, slash, name] = match;
  const closing = slash === '/';
  const end = findTagEnd(text, index);

  return end === -1
    ? { kind: 'unterminatedTag', start: index, closing, name }
    : {
        kind: 'tag',
        start: index,
        end,
        closing,
        name,
        selfClosing: text[end - 2] === '/',
      };
}

/** The comment, CDATA section or other `<!…>` declaration (e.g. a DOCTYPE) at `index`. */
export function scanDeclaration(text: string, index: number): Declaration | undefined {
  const [kind, terminator] = text.startsWith('<!--', index)
    ? (['comment', '-->'] as const)
    : text.startsWith('<![CDATA[', index)
      ? (['cdata', ']]>'] as const)
      : text.startsWith('<!', index)
        ? (['declaration', '>'] as const)
        : [];
  if (!kind) return undefined;
  const close = text.indexOf(terminator, index);

  return close === -1
    ? { kind, start: index, end: text.length, terminated: false }
    : { kind, start: index, end: close + terminator.length, terminated: true };
}

/**
 * The end of the ViewHelper tag at `index`, if there is one. Fluid allows
 * ViewHelper tags inside other tags (in an attribute value or between
 * attributes), where their quotes and `>` do not end the outer tag.
 *
 * @returns Index after the tag's `>`, or -1.
 */
function findNestedTagEnd(text: string, index: number): number {
  return text[index] === '<' && matchSticky(VIEWHELPER_TAG, text, index) ? findTagEnd(text, index) : -1;
}

/**
 * Like `skipQuoted()`, for an attribute value that may contain ViewHelper tags.
 *
 * @param index Position of the opening quote.
 * @returns Index after the closing quote, or -1.
 */
function skipAttributeValue(text: string, index: number): number {
  const quote = text[index];
  for (let i = index + 1; i < text.length; i++) {
    const nested = findNestedTagEnd(text, i);
    if (nested !== -1) {
      i = nested - 1;
    } else if (text[i] === '\\') {
      i++;
    } else if (text[i] === quote) {
      return i + 1;
    }
  }

  return -1;
}

// A tag is scanned again by every tag around it and, if it is unterminated,
// up to the end of the text each time; so the results are kept per text.
let tagEnds: { text: string; ends: Map<number, number> } = { text: '', ends: new Map() };

/**
 * @param index Position of the `<`.
 * @returns Index after the tag's `>`, or -1.
 */
export function findTagEnd(text: string, index: number): number {
  if (tagEnds.text !== text) tagEnds = { text, ends: new Map() };
  const { ends } = tagEnds;
  let end = ends.get(index);
  if (end === undefined) {
    end = scanTagEnd(text, index);
    ends.set(index, end);
  }

  return end;
}

function scanTagEnd(text: string, index: number): number {
  for (let i = index + 1; i < text.length; i++) {
    const nested = findNestedTagEnd(text, i);
    if (nested !== -1) {
      i = nested - 1;
    } else if (text[i] === '"' || text[i] === "'") {
      i = skipAttributeValue(text, i);
      if (i === -1) return -1;
      i--;
    } else if (text[i] === '\\' && (text[i + 1] === '"' || text[i + 1] === "'")) {
      // The quotes of a ViewHelper tag in an argument: source="<f:image src=\"a.png\" />"
      i++;
    } else if (text[i] === '>') {
      return i + 1;
    }
  }

  return -1;
}

/**
 * Finds the end of the ViewHelper element whose opening tag starts at `start`.
 *
 * @param name e.g. `f:if`
 * @returns Undefined for self-closing or unclosed elements.
 */
export function findViewHelperElement(
  text: string,
  start: number,
  name: string,
): { body: SourceRange; end: number } | undefined {
  const tags = new RegExp(`<(/?)${escapeRegExp(name)}(?=[\\s/>])`, 'g');
  tags.lastIndex = start;
  let depth = 0;
  let bodyStart = -1;
  for (let match; (match = tags.exec(text));) {
    const tagEnd = findTagEnd(text, match.index);
    if (tagEnd === -1) return undefined;
    if (match[1]) {
      depth--;
      if (depth === 0) return { body: { start: bodyStart, end: match.index }, end: tagEnd };
    } else if (text[tagEnd - 2] !== '/') {
      depth++;
      if (bodyStart === -1) {
        bodyStart = tagEnd;
      }
    } else if (depth === 0) {
      return undefined;
    }
    tags.lastIndex = tagEnd;
  }

  return undefined;
}

/**
 * Fluid allows backslash-escaped quotes in ViewHelper arguments, also
 * outside of `{…}`: `textWrap="<span class=\"icon\">|</span>"`. An HTML
 * parser would end the value at `\"`. Finds such values between `start` and
 * `end` (a tag's attributes); ranges are without the quotes.
 */
export function findEscapedValues(text: string, start: number, end: number): SourceRange[] {
  const values: SourceRange[] = [];
  for (let i = start; i < end; i++) {
    const char = text[i];
    if (char !== '"' && char !== "'") continue;
    const valueEnd = skipQuoted(text, i);
    if (valueEnd === -1) break;
    if (text.slice(i + 1, valueEnd - 1).includes(`\\${char}`)) {
      values.push({ start: i + 1, end: valueEnd - 1 });
    }
    i = valueEnd - 1;
  }

  return values;
}

/**
 * The values of `style` and `on…` attributes between `start` and `end` (a
 * tag's attributes), which Prettier formats as CSS and JavaScript; ranges are
 * without the quotes.
 */
export function findCodeValues(text: string, start: number, end: number): SourceRange[] {
  const values: SourceRange[] = [];
  for (const match of text.slice(start, end).matchAll(/\s(?:style|on[a-z]+)\s*=\s*(?=["'])/gi)) {
    const quote = start + match.index + match[0].length;
    const valueEnd = skipQuoted(text, quote);
    if (valueEnd > quote + 2) values.push({ start: quote + 1, end: valueEnd - 1 });
  }

  return values;
}

/**
 * Whether `text` is a well-nested sequence of HTML/ViewHelper elements, e.g.
 * not just the opening `<div>` of a conditional wrapper. Deliberately strict:
 * implied end tags (`<li>a<li>b`) also count as unbalanced.
 */
export function isBalancedHtml(text: string, assetElement: ViewHelperRules['assetElement']): boolean {
  const stack: string[] = [];
  let i = 0;
  while (i < text.length) {
    const char = text[i];
    if (char === '{') {
      const end = matchShorthand(text, i);
      i = end === -1 ? i + 1 : end;
      continue;
    }
    if (char !== '<') {
      i++;
      continue;
    }
    // Comments and CDATA sections are skipped; other declarations are text.
    const declaration = scanDeclaration(text, i);
    if (declaration && declaration.kind !== 'declaration') {
      if (!declaration.terminated) return false;
      i = declaration.end;
      continue;
    }
    const tag = scanTag(text, i);
    if (!tag) {
      i++;
      continue;
    }
    if (tag.kind === 'unterminatedTag') return false;
    const name = tag.name.includes(':') ? tag.name : tag.name.toLowerCase();
    i = tag.end;
    if (tag.closing) {
      if (stack.pop() !== name) return false;
    } else if (!tag.selfClosing && !isVoidElement(name)) {
      if (hasTextContent(name) || assetElement(name)) {
        // Skip content that is no markup.
        const close = text.indexOf(`</${tag.name}`, i);
        if (close === -1) return false;
        i = close;
      }
      stack.push(name);
    }
  }

  return stack.length === 0;
}

/**
 * The value of an attribute of an opening tag, or undefined.
 *
 * @param tag From `<` to `>`.
 * @param name Lowercase.
 */
function getAttribute(tag: string, name: string): string | undefined {
  const attribute = /\s*([^\s"'>/=]+)\s*(=\s*)?/y;
  let i = /^<[^\s/>]*/.exec(tag)?.[0].length ?? 0;
  while (i < tag.length) {
    const match = matchSticky(attribute, tag, i);
    if (!match) {
      i++;
      continue;
    }
    i += match[0].length;
    let value = '';
    if (match[2]) {
      if (tag[i] === '"' || tag[i] === "'") {
        const end = skipQuoted(tag, i);
        if (end === -1) return undefined;
        value = tag.slice(i + 1, end - 1);
        i = end;
      } else {
        // `[^\s>]*` always matches.
        value = matchSticky(/[^\s>]*/y, tag, i)?.[0] ?? '';
        i += value.length;
      }
    }
    if (match[1].toLowerCase() === name) return value;
  }

  return undefined;
}

/** A root tag wrapping the whole template, see `findRootElement()`. */
export interface RootElement {
  /** DOCTYPE, comments and declarations before the tag, trimmed. */
  prefix: string;
  name: string;
  openStart: number;
  openEnd: number;
  closeStart: number;
}

/**
 * Finds a root tag that only declares the Fluid namespaces, i.e. `<fluid …>`
 * or any tag with `data-namespace-typo3-fluid="true"`, wrapping the template.
 * A DOCTYPE, comments (e.g. `<!-- @format -->`) and namespace declarations
 * before it are allowed.
 */
export function findRootElement(text: string): RootElement | undefined {
  const open = new RegExp(
    String.raw`^((?:\s*(?:<!--[\s\S]*?-->|<!doctype\b[^>]*>|${DECLARATION}))*)\s*<([a-zA-Z][\w-]*)(?=[\s/>])`,
    'i',
  ).exec(text);
  if (!open) return undefined;
  const [match, prefix, name] = open;
  // An ignore directive applies to the root tag, so it is no root to format on its own.
  if (prefix.includes('prettier-ignore')) return undefined;
  const openStart = match.length - name.length - 1;
  const openEnd = findTagEnd(text, openStart);
  if (openEnd === -1 || text[openEnd - 2] === '/') return undefined;
  const tag = text.slice(openStart, openEnd);
  if (name.toLowerCase() !== 'fluid' && getAttribute(tag, 'data-namespace-typo3-fluid')?.toLowerCase() !== 'true')
    return undefined;
  const close = new RegExp(`</${name}\\s*>\\s*$`, 'i').exec(text);
  if (!close || close.index < openEnd) return undefined;

  return {
    prefix: prefix.trim(),
    name,
    openStart,
    openEnd,
    closeStart: close.index,
  };
}
