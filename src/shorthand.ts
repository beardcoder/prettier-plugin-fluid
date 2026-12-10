/**
 * Recognizes Fluid shorthand syntax (`{…}`) and quoted strings with backslash
 * escapes in template text.
 *
 * Results are offsets into the scanned text: zero-based UTF-16 indices, with
 * ranges ending exclusively, like `String#slice`. Sticky regexes are only used
 * through `matchSticky()`, which sets `lastIndex` right before matching, so no
 * scan can affect another one, also not a nested one.
 */

// Characters Fluid accepts in shorthand syntax, see
// Patterns::$SPLIT_PATTERN_SHORTHANDSYNTAX in typo3/fluid, plus `!` and `?`
// for negation and the ternary operator.
const SHORTHAND_CHAR = /[a-zA-Z0-9|\->_:=,.()*+^/%!?\s]/;

// TernaryExpressionNode::$detectionExpression of typo3/fluid: the condition
// may contain characters shorthand syntax does not, e.g. `{(a && b) ? 1 : 2}`.
const TERNARY = /\{[!\w.()|&'"=<>%\s{}:,]+\s?\?\s?[\w.\s'"]*\s?:\s?[\w.\s'"]+\}/y;

// `{namespace x=Vendor\Package\ViewHelpers}`, `{escaping off}`, `{parsing off}`:
// NamespaceDetectionTemplateProcessor, EscapingModifierTemplateProcessor and
// PassthroughSourceModifierTemplateProcessor of typo3/fluid.
export const DECLARATION = String.raw`\{(?:namespace\s[^{}]*|(?:escaping|escapingEnabled|parsing)\s*=?\s*(?:on|off|true|false)\s*)\}`;
const DECLARATION_ONLY = new RegExp(`^${DECLARATION}$`);

export function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** @param regex A sticky regex. */
export function matchSticky(regex: RegExp, text: string, index: number): RegExpExecArray | null {
  regex.lastIndex = index;

  return regex.exec(text);
}

/**
 * @param index Position of the opening quote.
 * @returns Index after the closing quote, or -1.
 */
export function skipQuoted(text: string, index: number): number {
  const quote = text[index];
  for (let i = index + 1; i < text.length; i++) {
    if (text[i] === '\\') {
      i++;
    } else if (text[i] === quote) {
      return i + 1;
    }
  }

  return -1;
}

/**
 * Matches Fluid shorthand syntax the way Fluid's recursive `(?R)` pattern
 * does: nested braces and quoted strings (with backslash escapes, which may
 * contain further shorthand syntax) at any depth. Also matches ternary
 * expressions, which Fluid detects separately.
 *
 * @param index Position of the opening `{`.
 * @returns Index after the closing `}`, or -1 if this is no Fluid syntax.
 */
export function matchShorthand(text: string, index: number): number {
  let end = matchBraces(text, index);
  if (end === -1) end = matchBraces(text, index, index + 1, new Set());
  if (end !== -1) return end;

  return matchSticky(TERNARY, text, index) ? TERNARY.lastIndex : -1;
}

/**
 * Whether the shorthand syntax `code` has a string that ends in a backslash
 * (`search: '\'`), which `skipQuoted()` reads as an escaped quote.
 */
export function hasBackslashString(code: string): boolean {
  return matchBraces(code, 0) === -1 && matchBraces(code, 0, 1, new Set()) !== -1;
}

/**
 * @param index Position of the opening `{`.
 * @param from Where to go on matching.
 * @param failed If given, strings may end in a backslash; collects the strings without a match.
 * @returns Index after the closing `}`, or -1.
 */
function matchBraces(text: string, index: number, from = index + 1, failed?: Set<number>): number {
  let i = from;
  while (i < text.length) {
    const char = text[i];
    if (char === '}') return i > index + 1 ? i + 1 : -1;
    if (char === '{') {
      i = matchShorthand(text, i);
    } else if (char === '"' || char === "'") {
      if (failed) return matchString(text, index, i, failed);
      i = skipQuoted(text, i);
    } else if (char === '\\') {
      // Escaped quotes inside ViewHelper arguments: condition="{a == \"b\"}"
      i += 2;
    } else if (SHORTHAND_CHAR.test(char)) {
      i++;
    } else {
      return -1;
    }
    if (i === -1) return -1;
  }

  return -1;
}

/**
 * Matches the rest of the shorthand syntax starting at `index` from the
 * string at `start` on. Fluid's pattern for strings backtracks, so `\'` is an
 * escaped quote or, if that gives no match, a backslash at the end of the
 * string: `{f:replace(search: '\', replace: '/')}`.
 *
 * @returns Index after the closing `}`, or -1.
 */
function matchString(text: string, index: number, start: number, failed: Set<number>): number {
  if (failed.has(start)) return -1;
  const quote = text[start];
  const ends: number[] = [];
  for (let i = start + 1; i < text.length; i++) {
    if (text[i] === '\\') {
      i++;
      if (text[i] === quote) ends.push(i + 1);
    } else if (text[i] === quote) {
      ends.push(i + 1);
      break;
    }
  }
  // Like the greedy pattern, the longest string first.
  for (let end = ends.pop(); end !== undefined; end = ends.pop()) {
    const result = matchBraces(text, index, end, failed);
    if (result !== -1) return result;
  }
  failed.add(start);

  return -1;
}

/** Whether `code` is a namespace declaration or a parser modifier, which output nothing. */
export function isDeclaration(code: string): boolean {
  return DECLARATION_ONLY.test(code);
}

/** Leading whitespace of the line containing `offset`. */
export function lineIndent(text: string, offset: number): string {
  const lineStart = text.lastIndexOf('\n', offset - 1) + 1;

  return /^[ \t]*/.exec(text.slice(lineStart, offset))?.[0] ?? '';
}

/**
 * For each line of a Fluid expression: whether it starts inside a quoted
 * string.
 */
export function linesStartingInString(source: string): boolean[] {
  // Where its strings end is only known for the expression as a whole, so no line may move.
  if (source[0] === '{' && hasBackslashString(source)) return source.split('\n').map(() => true);
  const result = [false];
  let quote: string | undefined;
  for (let i = 0; i < source.length; i++) {
    const char = source[i];
    if (char === '\\') {
      i++;
    } else if (char === '\n') {
      result.push(quote !== undefined);
    } else if (quote === undefined && (char === '"' || char === "'")) {
      quote = char;
    } else if (char === quote) {
      quote = undefined;
    }
  }

  return result;
}
