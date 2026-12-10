/**
 * The state of one `preprocess()` call and how it writes the intermediate
 * HTML: text is copied, Fluid code is swapped for placeholders that
 * `restore()` turns back.
 */
import { type ArrayFormat, type ArraySpacing, toArrayFormat } from './arrays.js';
import { createViewHelperRules, type ViewHelperRules } from './elements.js';
import { lineIndent } from './shorthand.js';
import type { Fragment, Segment, SourceRange } from './types.js';

export interface PreprocessOptions {
  /**
   * Additional (e.g. custom) ViewHelpers formatted as blocks. `*` matches any
   * part of a name, e.g. `my:*` or `v:variable.*`.
   */
  blockViewHelpers?: readonly string[] | undefined;
  /**
   * ViewHelpers formatted inline even though they are block by default. Wins
   * over `blockViewHelpers`.
   */
  inlineViewHelpers?: readonly string[] | undefined;
  /** Additional ViewHelpers whose element is kept exactly as written, like `<f:comment>`. */
  verbatimViewHelpers?: readonly string[] | undefined;
  /** ViewHelpers formatted even though they are verbatim by default. Wins over `verbatimViewHelpers`. */
  formattedViewHelpers?: readonly string[] | undefined;
  /** Additional ViewHelpers whose inline content is JavaScript, like `f:asset.script`. */
  scriptViewHelpers?: readonly string[] | undefined;
  /** Additional ViewHelpers whose inline content is CSS, like `f:asset.css`. */
  styleViewHelpers?: readonly string[] | undefined;
  /**
   * Multi-line expressions get placeholders wider than this, so a tag
   * containing one always breaks its attributes.
   */
  printWidth?: number | undefined;
  /** Spaces inside the braces of single-line Fluid arrays (`{ a: 1, b: 2 }` or `{a: 1, b: 2}`). */
  arraySpacing?: ArraySpacing | undefined;
  /** Also format arrays in quoted strings of ViewHelper arguments (`'{a: 1}'`). */
  arraySpacingInStrings?: boolean | undefined;
}

/**
 * Picks a letters-only marker that does not occur in the template, so
 * placeholders can never collide with template content.
 */
function createNonce(source: string): string {
  for (let n = 0; ; n++) {
    let suffix = '';
    for (let rest = n; rest > 0; rest = Math.floor(rest / 26)) {
      suffix += String.fromCharCode(97 + (rest % 26));
    }
    const nonce = `qz${suffix}`;
    if (!source.includes(nonce)) return nonce;
  }
}

/**
 * Creates a Prettier directive comment such as `display: block`. Tabs make it
 * distinguishable from user-written comments, while Prettier still recognizes
 * it (directives are matched after trimming whitespace).
 */
function createHint(source: string, directive: string): string {
  let tabs = '\t';
  while (source.includes(`<!--${tabs}${directive}${tabs}-->`)) {
    tabs += '\t';
  }

  return `<!--${tabs}${directive}${tabs}-->`;
}

/** The state of one `preprocess()` call. */
export interface Context {
  source: string;
  isBlockViewHelper: ViewHelperRules['isBlock'];
  isVerbatimViewHelper: ViewHelperRules['isVerbatim'];
  assetElement: ViewHelperRules['assetElement'];
  printWidth: number;
  arrayFormat: ArrayFormat | undefined;
  nonce: string;
  displayHint: string;
  ignoreHint: string;
  /** Hints for directives written in `<f:comment>`, by directive. */
  directiveHints: Map<string, string>;
  /** Placeholders by code, so equal code (e.g. `<h{n}>…</h{n}>`) stays equal. */
  placeholders: Map<string, { placeholder: string; fragment: Fragment }>;
  /** Replacement for `ns:` in tag names, by namespace. */
  tagPrefixes: Map<string, string>;
  fragments: Fragment[];
  output: string[];
  outputLength: number;
  segments: Segment[];
  pos: number;
  /** Start of the source range not yet copied to `output`. */
  pending: number;
  rawTextBody: SourceRange | undefined;
  /** End of a ViewHelper element whose content is known to be well-nested. */
  checkedUntil: number;
  /** End of the element or tag that Prettier prints as written, after a `prettier-ignore` comment. */
  ignoredUntil: number;
  /** Whether the template ends in code kept as written that lacks its end, e.g. an unclosed `<f:comment>`. */
  openEnd: boolean;
  /** Closing asset tags to rename, by source position. */
  assetCloses: Map<number, string>;
  /** HTML offsets of renamed asset tags and their original names. */
  assetTags: Map<number, string>;
  /** ViewHelper argument values with escaped quotes: start → end. */
  escapedValues: Map<number, number>;
  /** End of the current ViewHelper tag, whose attributes are arguments. */
  argumentsEnd: number;
  /** Range of the current HTML or ViewHelper tag, from `<` to after `>`. */
  tag: SourceRange;
  /** The values of the current tag that Prettier formats as CSS or JavaScript. */
  codeValues: SourceRange[];
}

export function createContext(
  source: string,
  {
    blockViewHelpers,
    inlineViewHelpers,
    verbatimViewHelpers,
    formattedViewHelpers,
    scriptViewHelpers,
    styleViewHelpers,
    printWidth = 80,
    arraySpacing = 'preserve',
    arraySpacingInStrings = false,
  }: PreprocessOptions,
): Context {
  const viewHelpers = createViewHelperRules({
    block: blockViewHelpers,
    inline: inlineViewHelpers,
    verbatim: verbatimViewHelpers,
    formatted: formattedViewHelpers,
    script: scriptViewHelpers,
    style: styleViewHelpers,
  });

  return {
    source,
    isBlockViewHelper: viewHelpers.isBlock,
    isVerbatimViewHelper: viewHelpers.isVerbatim,
    assetElement: viewHelpers.assetElement,
    printWidth,
    arrayFormat: toArrayFormat(arraySpacing, arraySpacingInStrings),
    nonce: createNonce(source),
    displayHint: createHint(source, 'display: block'),
    ignoreHint: createHint(source, 'prettier-ignore'),
    directiveHints: new Map(),
    placeholders: new Map(),
    tagPrefixes: new Map(),
    fragments: [],
    output: [],
    outputLength: 0,
    segments: [],
    pos: 0,
    pending: 0,
    rawTextBody: undefined,
    checkedUntil: 0,
    ignoredUntil: 0,
    openEnd: false,
    assetCloses: new Map(),
    assetTags: new Map(),
    escapedValues: new Map(),
    argumentsEnd: -1,
    tag: { start: -1, end: -1 },
    codeValues: [],
  };
}

export function flush(context: Context, until: number): void {
  const text = context.source.slice(context.pending, until);
  context.output.push(text);
  context.outputLength += text.length;
  context.pending = until;
}

/**
 * Emits `text` in place of the source range from the current position to `end`.
 *
 * @returns Where `text` starts in the HTML.
 */
export function emit(context: Context, text: string, end: number): number {
  flush(context, context.pos);
  const htmlStart = context.outputLength;
  context.segments.push({
    htmlStart,
    htmlEnd: context.outputLength + text.length,
    sourceStart: context.pos,
    sourceEnd: end,
  });
  context.output.push(text);
  context.outputLength += text.length;
  context.pos = context.pending = end;

  return htmlStart;
}

/**
 * @param transform Formats the code; the placeholder gets the width of the
 *   result.
 * @param fixed Whether the lines of the code keep their indentation.
 */
export function replace(
  context: Context,
  end: number,
  comment: Fragment['comment'],
  transform?: (code: string) => string,
  fixed = false,
): true {
  const original = context.source.slice(context.pos, end);
  const code = transform ? transform(original) : original;
  const ignored = context.pos < context.ignoredUntil;
  // Ignored code gets a placeholder of its own, as it is restored differently.
  const shared = !comment && !ignored;
  const existing = shared ? context.placeholders.get(code) : undefined;
  if (existing) {
    existing.fragment.count++;
    emit(context, existing.placeholder, end);

    return true;
  }
  const fragment: Fragment = {
    source: code,
    comment,
    indent: lineIndent(context.source, context.pos).length,
    count: 1,
    ignored,
    fixed,
  };
  const id = context.fragments.push(fragment) - 1;
  const core = `${context.nonce}${id}`;
  // Pad to the code's width so Prettier's line fitting stays realistic.
  // Multi-line code must not share a line with other attributes, so it is
  // made wider than the print width.
  const width = comment ? 0 : code.includes('\n') ? context.printWidth + 1 : code.length;
  const padding = '_'.repeat(Math.max(0, width - core.length - context.nonce.length));
  const placeholder = `${core}${padding}${context.nonce}`;
  if (shared) context.placeholders.set(code, { placeholder, fragment });

  emit(context, comment ? `<!--${placeholder}-->` : placeholder, end);

  return true;
}

export function directiveHint(context: Context, directive: string): string {
  let hint = context.directiveHints.get(directive);
  if (!hint) {
    hint = createHint(context.source, directive);
    context.directiveHints.set(directive, hint);
  }

  return hint;
}
