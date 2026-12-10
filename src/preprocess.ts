/**
 * Turns a Fluid template into plain HTML that Prettier's own `html` parser
 * (and every plugin wrapping it) can format safely; `restore()` turns it back:
 *
 * - Fluid shorthand syntax (`{item.title -> f:format.crop(maxCharacters: 20)}`),
 *   including arbitrarily nested inline syntax, is swapped for opaque
 *   placeholders of the same width, so it is never re-wrapped or re-quoted.
 * - `<f:comment>` elements become HTML comments, so their (possibly broken)
 *   content is kept verbatim; only its lines move with the new indentation.
 * - Structural ViewHelpers (`<f:if>`, `<f:for>`, ...) get a
 *   `<!-- display: block -->` hint; Prettier would treat unknown namespaced
 *   tags as inline elements otherwise.
 *
 * The syntax is recognized by `shorthand.ts`, `tags.ts` and `lexer.ts`; this
 * module decides what to protect, and `context.ts` writes the placeholders
 * and the intermediate HTML.
 */
import { formatArrays } from './arrays.js';
import { type Context, createContext, directiveHint, emit, flush, type PreprocessOptions, replace } from './context.js';
import { assetElementTags } from './elements.js';
import {
  containsFluid,
  followsDirective,
  followsIgnoreAttributeDirective,
  followsIgnoreDirective,
  scanToken,
  type Token,
} from './lexer.js';
import { escapeRegExp, hasBackslashString, isDeclaration, matchSticky } from './shorthand.js';
import {
  findCodeValues,
  findEscapedValues,
  findTagEnd,
  findViewHelperElement,
  isBalancedHtml,
  scanTag,
} from './tags.js';
import type { RestoreState, SourceRange } from './types.js';

type ViewHelperTag = Extract<Token, { kind: 'viewHelperTag' }>;

// Prettier decodes these in attribute values and picks the quotes anew, which
// turns text into Fluid syntax: `{&quot;a&quot;: 1}` would become `{"a": 1}`.
const QUOTE_ENTITY = /&(?:quot|apos);/y;

/** @param source Fluid template. */
export function preprocess(source: string, options: PreprocessOptions = {}): { html: string; state: RestoreState } {
  const context = createContext(source, options);
  while (context.pos < source.length) {
    const escapedValueEnd = context.escapedValues.get(context.pos);
    if (escapedValueEnd !== undefined) {
      context.escapedValues.delete(context.pos);
      replace(context, escapedValueEnd, false, codeValueFormat(context));
      continue;
    }
    if (context.pos === context.rawTextBody?.start) {
      // Script/style bodies go untouched to Prettier's embedded formatters.
      context.pos = context.rawTextBody.end;
      context.rawTextBody = undefined;
      continue;
    }
    enterTag(context);
    if (quoteEntity(context)) continue;
    const token = scanToken(source, context.pos);
    if (!token || !handle(context, token)) context.pos++;
  }
  flush(context, source.length);

  const state: RestoreState = {
    source,
    nonce: context.nonce,
    namespaces: [...context.tagPrefixes]
      .filter(([namespace, prefix]) => prefix === `${namespace}-`)
      .map(([namespace]) => namespace),
    hints: [context.displayHint, context.ignoreHint, ...context.directiveHints.values()],
    fragments: context.fragments,
    segments: context.segments,
    rawTextTags: { count: 0, assets: new Map() },
    openEnd: context.openEnd,
  };
  const html = context.output.join('');
  for (const match of html.matchAll(assetElementTags())) {
    const name = context.assetTags.get(match.index);
    if (name) state.rawTextTags.assets.set(state.rawTextTags.count, name);
    state.rawTextTags.count++;
  }

  return { html, state };
}

/**
 * Whether the current position is inside a tag: in an attribute value or
 * between attributes.
 */
function isInsideTag({ pos, tag }: Context): boolean {
  return pos > tag.start && pos < tag.end;
}

/** Remembers the range of the tag starting at the current position. */
function enterTag(context: Context): void {
  if (context.source[context.pos] === '<' && !isInsideTag(context)) {
    const tag = scanTag(context.source, context.pos);
    if (tag?.kind === 'tag' && !tag.closing) {
      context.tag = tag;
      context.codeValues = findCodeValues(context.source, tag.start, tag.end);
      context.ignoredUntil = Math.max(context.ignoredUntil, findIgnoredEnd(context.source, tag));
    }
  }
}

/**
 * The end of what Prettier prints as written from `tag` on: its element after
 * `prettier-ignore`, the tag itself after `prettier-ignore-attribute`.
 */
function findIgnoredEnd(source: string, tag: SourceRange & { name: string }): number {
  if (followsIgnoreDirective(source, tag.start)) {
    return findViewHelperElement(source, tag.start, tag.name)?.end ?? tag.end;
  }

  return followsIgnoreAttributeDirective(source, tag.start) ? tag.end : -1;
}

/**
 * Protects `&quot;` and `&apos;` in attribute values. Not in CSS and
 * JavaScript, where Prettier writes them itself and a placeholder would be
 * formatted as code.
 */
function quoteEntity(context: Context): boolean {
  const { pos } = context;
  if (context.source[pos] !== '&' || !isInsideTag(context)) return false;
  if (context.codeValues.some(({ start, end }) => pos >= start && pos < end)) return false;
  const entity = matchSticky(QUOTE_ENTITY, context.source, context.pos);

  return entity !== null && replace(context, context.pos + entity[0].length, false);
}

/**
 * Keeps the code of `token` as written. Without its end, it runs up to the
 * end of the template.
 */
function keep(context: Context, token: SourceRange & { terminated: boolean }, kind: 'verbatim' | 'fluidComment'): true {
  context.openEnd = !token.terminated;

  return replace(context, token.end, kind);
}

/**
 * Protects or rewrites the construct at the current position.
 *
 * @returns Whether the position moved past it; otherwise the scan goes on
 *   with the next character, e.g. with the attributes of a tag.
 */
function handle(context: Context, token: Token): boolean {
  switch (token.kind) {
    case 'shorthand': {
      // A comment is a block for Prettier, so declarations stay on their own lines.
      if (!isInsideTag(context) && isDeclaration(context.source.slice(token.start, token.end))) {
        return replace(context, token.end, 'verbatim');
      }
      const format = context.arrayFormat;
      const inArguments = context.pos < context.argumentsEnd;

      return replace(
        context,
        token.end,
        false,
        // The array formatter reads a string ending in a backslash as an escaped quote.
        format && ((code) => (hasBackslashString(code) ? code : formatArrays(code, format, inArguments))),
      );
    }
    case 'ignoreRange':
    // Prettier would re-wrap a CDATA section like text.
    case 'cdata':
      return keep(context, token, 'verbatim');
    case 'comment':
      // Prettier formats the markup in a conditional comment, which Fluid still parses.
      if (context.source.startsWith('<!--[if', token.start)) return keep(context, token, 'verbatim');
      // Fluid and Prettier both keep it as-is.
      context.pos = token.end;

      return true;
    case 'fluidComment':
      keep(context, token, followsIgnoreDirective(context.source, context.pos) ? 'verbatim' : 'fluidComment');
      if (token.directive) {
        // Prettier only sees the placeholder, so the directive is repeated
        // as a hint that applies to the next node. The line break keeps the
        // hint (removed when restoring) from gluing the next node to the comment.
        emit(context, `\n${directiveHint(context, token.directive)}`, context.pos);
      }

      return true;
    case 'viewHelperTag':
      return viewHelperTag(context, token);
  }
  // `<script>` in an attribute value is text.
  if (isInsideTag(context)) return false;
  rawTextElement(context, token.body);

  // Attributes are scanned by the main loop.
  return false;
}

function viewHelperTag(context: Context, tag: ViewHelperTag): boolean {
  const name = `${tag.namespace}:${tag.name}`;
  if (isInsideTag(context)) return viewHelperInsideTag(context, tag, name);
  if (asset(context, tag, name)) return true;
  if (!tag.closing && context.isVerbatimViewHelper(name)) {
    const element = findViewHelperElement(context.source, context.pos, name);
    if (element) return replace(context, element.end, 'verbatim');
  }
  if (!tag.closing && context.pos >= context.checkedUntil) {
    const element = findViewHelperElement(context.source, context.pos, name);
    if (element) {
      const body = context.source.slice(element.body.start, element.body.end);
      // A conditional wrapper like `<f:if …><div></f:if>` cannot be
      // formatted as HTML; keep the whole element as written.
      if (!isBalancedHtml(body, context.assetElement)) return replace(context, element.end, 'verbatim');
      context.checkedUntil = element.end;
    }
  }
  if (!tag.closing && context.isBlockViewHelper(name) && !followsDirective(context.source, context.pos)) {
    emit(context, context.displayHint, context.pos);
  }
  // `<f:if` becomes the custom element `<f-if`. With a namespaced name,
  // the HTML parser would put every child into the `f` namespace, where
  // e.g. `<input>` is no void element and `<p>` has no implied end tag.
  if (!tag.closing) startArguments(context);
  const slash = tag.closing ? '/' : '';
  const renamed = `<${slash}${tagPrefix(context, tag.namespace)}${tag.name}`;
  emit(context, renamed, context.pos + tag.end - tag.start);

  return true;
}

/**
 * A ViewHelper in an attribute value or between attributes is no element for
 * the HTML parser. It is kept as written: the whole element if it ends inside
 * the outer tag, otherwise only its tag.
 */
function viewHelperInsideTag(context: Context, tag: ViewHelperTag, name: string): boolean {
  const element = tag.closing ? undefined : findViewHelperElement(context.source, context.pos, name);
  const end = element && element.end <= context.tag.end ? element.end : findTagEnd(context.source, context.pos);

  // Its content is text, e.g. of a URL: indentation would become part of it.
  return end !== -1 && replace(context, end, false, undefined, true);
}

function rawTextElement(context: Context, body: SourceRange): void {
  context.rawTextBody = body;
  // Keep script/style bodies with Fluid code exactly as written. Prettier
  // only looks at the previous comment, so this hint takes the place of
  // `display: …` and `prettier-ignore-attribute`, which keep applying to
  // the hint and change nothing a full ignore does not keep anyway.
  if (
    containsFluid(context.source.slice(body.start, body.end)) &&
    !followsIgnoreDirective(context.source, context.pos)
  ) {
    emit(context, context.ignoreHint, context.pos);
  }
}

/**
 * Turns asset ViewHelpers (`<f:asset.css>`, `<f:asset.script>` and the
 * configured ones) with inline content into `<style>`/`<script>`, so Prettier formats the content as CSS/JavaScript.
 */
function asset(context: Context, tag: ViewHelperTag, name: string): boolean {
  const end = context.pos + tag.end - tag.start;
  if (tag.closing) {
    const htmlName = context.assetCloses.get(context.pos);
    if (!htmlName) return false;
    context.assetTags.set(emit(context, `</${htmlName}`, end), `/${name}`);

    return true;
  }
  const htmlName = context.assetElement(name);
  const element = htmlName && findViewHelperElement(context.source, context.pos, name);
  if (!htmlName || !element) return false;
  const body = context.source.slice(element.body.start, element.body.end);
  // Not valid CSS/JavaScript; keep it exactly as written.
  if (containsFluid(body) || body.includes('<![CDATA[')) return replace(context, element.end, 'verbatim');
  startArguments(context);
  context.assetTags.set(emit(context, `<${htmlName}`, end), name);
  context.assetCloses.set(element.body.end, htmlName);
  context.rawTextBody = element.body;

  return true;
}

/**
 * Formats the arrays in a `style` or `on…` argument at the current position:
 * every argument whose name starts with "on" counts as one.
 */
function codeValueFormat(context: Context): ((code: string) => string) | undefined {
  const format = context.arrayFormat;
  const isCode = context.codeValues.some(({ start }) => start === context.pos);

  return format && isCode ? (code) => formatArrays(code, format, true) : undefined;
}

/**
 * The attributes of the ViewHelper tag at the current position are
 * arguments. Values with backslash-escaped quotes are protected as a whole,
 * as are those Prettier would format as CSS or JavaScript.
 */
function startArguments(context: Context): void {
  context.argumentsEnd = findTagEnd(context.source, context.pos);
  // `enterTag()` found the CSS/JavaScript values of this tag.
  const values = [...findEscapedValues(context.source, context.pos, context.argumentsEnd), ...context.codeValues];
  for (const { start, end } of values) {
    context.escapedValues.set(start, end);
  }
}

/**
 * `f-` keeps the width of `f:`, so Prettier breaks lines where it would with
 * the original tag. Templates that already contain `<f-…>` tags get
 * `f-<nonce>-` instead, so the renamed tags stay distinguishable.
 */
function tagPrefix(context: Context, namespace: string): string {
  let prefix = context.tagPrefixes.get(namespace);
  if (!prefix) {
    const taken = new RegExp(`</?${escapeRegExp(namespace)}-`, 'i');
    prefix = taken.test(context.source) ? `${namespace}-${context.nonce}-` : `${namespace}-`;
    context.tagPrefixes.set(namespace, prefix);
  }

  return prefix;
}
