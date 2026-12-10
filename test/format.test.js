import { describe, expect, test } from 'bun:test';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { stripVTControlCharacters } from 'node:util';

import * as prettier from 'prettier';

import fluid from '../src/index.ts';
import { preprocess } from '../src/preprocess.ts';
import { restore } from '../src/restore.ts';

const ALL_PLUGINS = [fluid, 'prettier-plugin-organize-attributes', 'prettier-plugin-tailwindcss'];

/** @param {string} version */
const parseVersion = (version) => version.split(/[.-]/, 3).map(Number);

/**
 * @param {string} version
 * @param {string} minimum
 */
function isAtLeast(version, minimum) {
  const a = parseVersion(version);
  const b = parseVersion(minimum);
  for (let i = 0; i < 3; i++) {
    if (a[i] !== b[i]) {
      return a[i] > b[i];
    }
  }

  return true;
}

/**
 * prettier-plugin-tailwindcss 0.8 declares `prettier: ^3.0`, but fails with a
 * TypeError on Prettier 3.0.0 to 3.6.2 even for plain HTML (checked with
 * 0.8.1). CI also runs the suite against the oldest supported Prettier. Any
 * other failure is a real error and must fail the tests.
 *
 * @param {string} prettierVersion
 * @param {string} tailwindVersion
 * @returns {string | false} Why the Tailwind tests are skipped.
 */
function tailwindIncompatibility(prettierVersion, tailwindVersion) {
  const known = tailwindVersion.startsWith('0.8.') && !isAtLeast(prettierVersion, '3.7.0');

  return known && `prettier-plugin-tailwindcss ${tailwindVersion} needs Prettier 3.7, not ${prettierVersion}`;
}

const tailwindPackage = new URL('../package.json', import.meta.resolve('prettier-plugin-tailwindcss'));
const skipTailwind = tailwindIncompatibility(
  prettier.version,
  JSON.parse(await readFile(tailwindPackage, 'utf8')).version,
);

const format = (source, options = {}) => prettier.format(source, { parser: 'fluid', plugins: [fluid], ...options });

async function assertFormat(source, expected, options) {
  const output = await format(source, options);
  expect(output).toBe(expected);
  expect(await format(output, options), 'formatting must be idempotent').toBe(output);
}

/** The error `promise` rejects with; fails the test if it resolves. */
const rejection = (promise) =>
  promise.then(
    () => expect.unreachable('expected an error'),
    (error) => error,
  );

describe('layout', () => {
  test('structural ViewHelpers are blocks', async () => {
    await assertFormat(
      `<f:if condition="{a}"><f:then><p>yes</p></f:then><f:else><p>no</p></f:else></f:if>`,
      `<f:if condition="{a}">\n  <f:then><p>yes</p></f:then>\n  <f:else><p>no</p></f:else>\n</f:if>\n`,
    );
  });

  test('EXT:form ViewHelpers that render children are blocks', async () => {
    await assertFormat(
      `<f:section name="Main">\n<formvh:renderAllFormValues renderable="{form.formDefinition}" as="formValue">{f:render(section: 'FieldValue', arguments: '{_all}')}</formvh:renderAllFormValues>\n</f:section>`,
      `<f:section name="Main">\n  <formvh:renderAllFormValues renderable="{form.formDefinition}" as="formValue">\n    {f:render(section: 'FieldValue', arguments: '{_all}')}\n  </formvh:renderAllFormValues>\n</f:section>\n`,
    );
  });

  test('prettier-ignore still applies to ViewHelpers', async () => {
    await assertFormat(
      `<div>\n<!-- prettier-ignore -->\n<f:if condition="{a}"><b>keep   this</b></f:if>\n</div>`,
      `<div>\n  <!-- prettier-ignore -->\n  <f:if condition="{a}"><b>keep   this</b></f:if>\n</div>\n`,
    );
  });

  test('prettier-ignore inside f:comment applies to the next node', async () => {
    await assertFormat(
      `<div>\n<f:comment><!-- prettier-ignore --></f:comment>\n<div   class="a"  >keep   this</div>\n<p>  x  </p>\n</div>`,
      `<div>\n  <f:comment><!-- prettier-ignore --></f:comment>\n  <div   class="a"  >keep   this</div>\n  <p>x</p>\n</div>\n`,
    );
    await assertFormat(
      `<div>\n<f:comment> <!-- prettier-ignore --> </f:comment>\n<f:if condition="{a}"><b>keep   this</b></f:if>\n</div>`,
      `<div>\n  <f:comment> <!-- prettier-ignore --> </f:comment>\n  <f:if condition="{a}"><b>keep   this</b></f:if>\n</div>\n`,
    );
  });

  test('directives inside f:comment apply to the next node', async () => {
    await assertFormat(
      `<div>\n<f:comment><!-- prettier-ignore-attribute --></f:comment>\n<div   class="a   b"  id="x"></div>\n<f:comment><!-- display: block --></f:comment>\n<my:thing>aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb</my:thing>\n<f:comment><!-- display: inline --></f:comment>\n<f:if condition="{a}">x</f:if>\n</div>`,
      `<div>\n  <f:comment><!-- prettier-ignore-attribute --></f:comment>\n  <div class="a   b" id="x"></div>\n  <f:comment><!-- display: block --></f:comment>\n  <my:thing>\n    aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa\n    bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb\n  </my:thing>\n  <f:comment><!-- display: inline --></f:comment>\n  <f:if condition="{a}">x</f:if>\n</div>\n`,
    );
  });

  test('f:variable content is kept as written', async () => {
    await assertFormat(
      `<div>\n<f:variable name="classes">btn btn-primary btn-large some-other-class another-class yet-another-class</f:variable>\n<f:variable   name="x" value="{y}"/>\n</div>`,
      `<div>\n  <f:variable name="classes">btn btn-primary btn-large some-other-class another-class yet-another-class</f:variable>\n  <f:variable name="x" value="{y}" />\n</div>\n`,
    );
  });

  test('prettier-ignore-start/end keeps the range as written', async () => {
    await assertFormat(
      `<div>\n<!-- prettier-ignore-start -->\n<div   class="a"  >keep   this</div>\n<f:if condition="{a}"><p>  y  </p></f:if>\n<!-- prettier-ignore-end -->\n<p>  x  </p>\n</div>`,
      `<div>\n  <!-- prettier-ignore-start -->\n<div   class="a"  >keep   this</div>\n<f:if condition="{a}"><p>  y  </p></f:if>\n<!-- prettier-ignore-end -->\n  <p>x</p>\n</div>\n`,
    );
  });

  test('code kept as written at the end of a template without a final line break', async () => {
    // Formatting adds the line break; the result must not depend on it.
    await assertFormat(
      `<div>\n<p>a</p>\n<f:comment>x</f:comment>`,
      `<div>\n  <p>a</p>\n  <f:comment>x</f:comment>\n</div>\n`,
    );
    await assertFormat(
      `<div>\n<p>a</p>\n<!-- prettier-ignore-start -->\n</div>\n<!-- prettier-ignore-end -->`,
      `<div>\n  <p>a</p>\n  <!-- prettier-ignore-start -->\n</div>\n<!-- prettier-ignore-end -->\n</div>\n`,
    );
  });

  test('a blank line after a directive in f:comment stays empty', async () => {
    await assertFormat(
      `<div>\n<f:comment><!-- prettier-ignore --></f:comment>\n\n<p>   x</p>\n</div>\n`,
      `<div>\n  <f:comment><!-- prettier-ignore --></f:comment>\n\n  <p>   x</p>\n</div>\n`,
    );
  });

  test('prettier-ignore-start/end also works inside f:comment', async () => {
    await assertFormat(
      `<div>\n<f:comment><!-- prettier-ignore-start --></f:comment>\n<b   class="{a -> f:format.raw()}">keep   this</b>\n<f:comment><!-- prettier-ignore-end --></f:comment>\n<f:if condition="{a}"><p>  x  </p></f:if>\n</div>`,
      `<div>\n  <f:comment><!-- prettier-ignore-start --></f:comment>\n<b   class="{a -> f:format.raw()}">keep   this</b>\n<f:comment><!-- prettier-ignore-end --></f:comment>\n  <f:if condition="{a}"><p>x</p></f:if>\n</div>\n`,
    );
  });

  test('prettier-ignore-start without end ignores the rest', async () => {
    await assertFormat(
      `<p>  a  </p>\n<!-- prettier-ignore-start -->\n<p>  b  </p>\n`,
      `<p>a</p>\n<!-- prettier-ignore-start -->\n<p>  b  </p>\n`,
    );
  });

  test('prettier-ignore-start without end does not repeat the closing tags it contains', async () => {
    await assertFormat(
      `<div>\n<p>a   b</p>\n<!-- prettier-ignore-start -->\n<p>c   d</p>\n</div>\n`,
      `<div>\n  <p>a b</p>\n  <!-- prettier-ignore-start -->\n<p>c   d</p>\n</div>\n`,
    );
  });

  test('an f:comment or CDATA section without end does not repeat the closing tags it contains', async () => {
    await assertFormat(`<div>\n<p>a</p>\n<f:comment>\n</div>\n`, `<div>\n  <p>a</p>\n  <f:comment>\n  </div>\n`);
    await assertFormat(`<div>\n<p>a</p>\n<f:comment>x`, `<div>\n  <p>a</p>\n  <f:comment>x\n`);
    await assertFormat(`<div>\n<p>a</p>\n<![CDATA[ x\n</div>\n`, `<div>\n  <p>a</p>\n  <![CDATA[ x\n</div>\n`);
  });

  test('user display comments win over the default', async () => {
    await assertFormat(
      `<span><!-- display: inline --><f:if condition="{a}">x</f:if></span>`,
      `<span><!-- display: inline --><f:if condition="{a}">x</f:if></span>\n`,
    );
  });

  test('broken inline tags put each attribute on its own line', async () => {
    await assertFormat(
      `<p><f:link.typolink parameter="{item.link}" class="text-sm underline hover:text-accent">{item.title}</f:link.typolink></p>`,
      `<p>\n  <f:link.typolink\n    parameter="{item.link}"\n    class="text-sm underline hover:text-accent"\n  >{item.title}</f:link.typolink>\n</p>\n`,
    );
    await assertFormat(
      `<p><strong class="aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa">x</strong></p>`,
      `<p>\n  <strong\n    class="aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"\n  >x</strong>\n</p>\n`,
    );
    // Attributes that fit next to the tag name are broken, too.
    await assertFormat(
      `<div><fh:tag tagName="{claimTag}" class="c-hero-main__claim{f:if(condition: '{fontWeight}', then: ' o-header--weight-{fontWeight}')}">{claim}</fh:tag></div>`,
      `<div>\n    <fh:tag\n        tagName="{claimTag}"\n        class="c-hero-main__claim{f:if(condition: '{fontWeight}', then: ' o-header--weight-{fontWeight}')}"\n    >{claim}</fh:tag>\n</div>\n`,
      { tabWidth: 4, printWidth: 140 },
    );
  });

  test('self-closing tags before a closing tag keep their />', async () => {
    await assertFormat(
      `<div><span class="pointer-events-none absolute top-3 left-3 rounded-ui bg-ink/85 px-2.5 py-1 text-meta font-semibold text-white"><f:translate key="compare.before" domain="trends_package.labels" /></span></div>`,
      `<div>\n    <span\n        class="pointer-events-none absolute top-3 left-3 rounded-ui bg-ink/85 px-2.5 py-1 text-meta font-semibold text-white"\n    ><f:translate key="compare.before" domain="trends_package.labels" /></span>\n</div>\n`,
      { tabWidth: 4, printWidth: 120 },
    );
    // With broken attributes, `/>` goes to the line's indentation.
    await assertFormat(
      `<div><span class="a"><f:translate key="compare.before.with.a.very.long.key.name" domain="trends_package.labels" arguments="{0: item.title}" /></span></div>`,
      `<div>\n  <span\n    class="a"\n  ><f:translate\n    key="compare.before.with.a.very.long.key.name"\n    domain="trends_package.labels"\n    arguments="{0: item.title}"\n  /></span>\n</div>\n`,
    );
  });

  test('broken inline tags follow useTabs and bracketSameLine', async () => {
    const source = `<div><span class="aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa">x</span></div>`;
    await assertFormat(
      source,
      `<div>\n\t<span\n\t\tclass="aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"\n\t>x</span>\n</div>\n`,
      { useTabs: true },
    );
    await assertFormat(
      source,
      `<div>\n  <span\n    class="aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa">x</span>\n</div>\n`,
      { bracketSameLine: true },
    );
  });

  test('closing tags in comments, raw text and ignored elements stay as written', async () => {
    const source = `<!-- </b\n> -->\n<textarea>\n</b\n></textarea>\n<!-- prettier-ignore -->\n<div><b>x</b\n></div>\n`;
    await assertFormat(source, source);
  });

  test('ViewHelper tags keep their width next to custom elements', async () => {
    // Templates that already use such tag names still restore correctly.
    await assertFormat(
      `<div><f-if>a</f-if><f:if condition="{b}"><p>b</p></f:if></div>`,
      `<div>\n  <f-if>a</f-if><f:if condition="{b}"><p>b</p></f:if>\n</div>\n`,
    );
    await assertFormat(
      `<f:link.page pageUid="{uid}" class="aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" />`,
      `<f:link.page pageUid="{uid}" class="aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" />\n`,
    );
  });
});

describe('custom ViewHelpers', () => {
  const source = `<div><my:card.teaser item="{item}">{item.title -> my:format.crop(length: 3)}</my:card.teaser></div>`;

  test('are recognized and inline by default', async () => {
    await assertFormat(
      source,
      `<div>\n  <my:card.teaser\n    item="{item}"\n  >{item.title -> my:format.crop(length: 3)}</my:card.teaser>\n</div>\n`,
    );
  });

  test('fluidBlockViewHelpers extends the defaults, with wildcards', async () => {
    await assertFormat(
      source,
      `<div>\n  <my:card.teaser item="{item}">\n    {item.title -> my:format.crop(length: 3)}\n  </my:card.teaser>\n</div>\n`,
      { fluidBlockViewHelpers: ['my:card.*'] },
    );
    // defaults still apply
    await assertFormat(
      `<div><f:if condition="{a}">x</f:if></div>`,
      `<div>\n  <f:if condition="{a}">x</f:if>\n</div>\n`,
      {
        fluidBlockViewHelpers: ['my:*'],
      },
    );
  });

  test('fluidInlineViewHelpers overrides the defaults', async () => {
    await assertFormat(`<p>a <f:render partial="X" /> b</p>`, `<p>a <f:render partial="X" /> b</p>\n`, {
      fluidInlineViewHelpers: ['f:render'],
    });
  });

  test('camelCase names are preserved', async () => {
    await assertFormat(`<my:fooBar someArg="{x}" />`, `<my:fooBar someArg="{x}" />\n`);
  });
});

describe('shorthand syntax', () => {
  test('namespace declarations and modifiers stay on their own lines', async () => {
    const source = `{namespace a=A\\B}\n{namespace c*}\n{escaping off}\n{parsing off}\n\n<f:layout name="Default" />\n`;
    await assertFormat(source, source);
  });

  test('with a string ending in a backslash is kept as written', async () => {
    const source = String.raw`<div class="a {f:replace(value: b, search: '\', replace: 'x   y')}  c"></div>`;
    const expected = String.raw`<div class="a {f:replace(value: b, search: '\', replace: 'x   y')} c"></div>`;
    await assertFormat(source, `${expected}\n`);
    // The array formatter would take the second string for code.
    const argument = `${String.raw`<f:a b="{f:x(c: '\', d: '{e:1}')}" />`}\n`;
    await assertFormat(argument, argument, { fluidArraySpacing: 'always' });
    // Lines of a string keep their indentation.
    const multiline = `${String.raw`<div><p>{f:x(a: '\', b: 'one`}\n        two')}</p></div>`;
    expect(await format(multiline)).toContain(`'one\n        two'`);
  });

  test('is never re-wrapped', async () => {
    const expression = `{f:translate(key: 'x', default: 'A rather long default text that would normally wrap')}`;
    await assertFormat(`<p>Hello ${expression}</p>`, `<p>\n  Hello\n  ${expression}\n</p>\n`);
  });

  test('escaped quotes in ViewHelper arguments', async () => {
    const source = `<f:form.textfield additionalAttributes="{placeholder: \\"Name\\"}" />\n`;
    await assertFormat(source, source);
  });

  test('escaped quotes in ViewHelper arguments outside of expressions', async () => {
    const source = `<f:link.typolink parameter="{link}" textWrap="<span class=\\"icon\\">|</span>" />\n`;
    await assertFormat(source, source);
  });

  test('expression syntax: ternary, casts, arithmetic, negation', async () => {
    const source = `<p>\n  {foo ? x : y} {foo ?: y} {!foo ?: y} {foo as boolean} {foo % 5} {foo ^ 5}\n  {true ? false: true}\n</p>\n`;
    await assertFormat(source, source);
  });

  test('ternary conditions with operators shorthand syntax does not allow', async () => {
    const source = `<p>\n  {(a && b) ? 'yes   indeed' : 'no'} {(foo.bar < 10) ? 'x' : 'y'}\n  {!(false && 1) ? 'yes' : 'no'} {(1 <= 0) ? 'yes' : 'no'}\n</p>\n`;
    await assertFormat(source, source);
  });

  test('in attribute-name position', async () => {
    const source = `<div {attributes -> f:format.raw()} class="a"></div>\n`;
    await assertFormat(source, source);
  });

  test('multi-line expressions break the tag and move with its indent', async () => {
    await assertFormat(
      `<f:render partial="Card" arguments="{\n  title: item.title,\n  link: item.link\n}" />\n`,
      `<f:render
  partial="Card"
  arguments="{
    title: item.title,
    link: item.link
  }"
/>
`,
    );
    // nested one level deeper: continuation lines move along
    await assertFormat(
      `<div><f:render partial="Card" arguments="{\n  title: item.title\n}" /></div>\n`,
      `<div>
  <f:render
    partial="Card"
    arguments="{
      title: item.title
    }"
  />
</div>
`,
    );
  });

  test('non-Fluid braces and CDATA are left alone', async () => {
    const source = `<p>{ not fluid; }</p>\n<![CDATA[ {raw} ]]>\n`;
    await assertFormat(source, source);
  });

  test('conditional comments are kept as written', async () => {
    const source = `<!--[if mso]><p class='{f:x(a: "b")}'>  {a}  </p><![endif]-->\n<!--[if !mso]><!-->\n<p>x</p>\n<!--<![endif]-->\n`;
    await assertFormat(source, source);
  });

  test('multi-line CDATA sections keep their line breaks', async () => {
    await assertFormat(
      `<div>\n<![CDATA[\n  var a = 1; // comment\n  var b = {{{b}}};\n]]>\n</div>\n`,
      `<div>\n  <![CDATA[\n  var a = 1; // comment\n  var b = {{{b}}};\n]]>\n</div>\n`,
    );
  });
});

describe('fluidArraySpacing', () => {
  const always = { fluidArraySpacing: 'always' };
  const never = { fluidArraySpacing: 'never' };

  test('arguments named like event handlers are arguments like any other', async () => {
    await assertFormat(
      `<my:vh onlyIf="{a: 1,b: 2}" options="{a: 1,b: 2}" />`,
      `<my:vh onlyIf="{ a: 1, b: 2 }" options="{ a: 1, b: 2 }" />\n`,
      always,
    );
  });

  test('preserve (default) keeps arrays as written', async () => {
    const source = `<f:render partial="Card" arguments="{1:tree,2:house}" />\n`;
    await assertFormat(source, source);
  });

  test('always adds spaces inside the braces and after commas', async () => {
    await assertFormat(
      `<f:render partial="Card" arguments="{1:tree,2:house}" />`,
      `<f:render partial="Card" arguments="{ 1:tree, 2:house }" />\n`,
      always,
    );
    await assertFormat(
      `<f:render partial="Card" arguments="{item: item ,title:'A, B'}" />`,
      `<f:render partial="Card" arguments="{ item: item, title:'A, B' }" />\n`,
      always,
    );
  });

  test('never removes spaces inside the braces', async () => {
    await assertFormat(
      `<f:render partial="Card" arguments="{ 1:tree, 2:house }" />`,
      `<f:render partial="Card" arguments="{1:tree, 2:house}" />\n`,
      never,
    );
  });

  test('nested arrays, also in inline ViewHelper arguments', async () => {
    await assertFormat(
      `<p>{f:translate(key: 'x', arguments: {0: a,1: {b: c}})}</p>`,
      `<p>{f:translate(key: 'x', arguments: { 0: a, 1: { b: c } })}</p>\n`,
      always,
    );
    await assertFormat(
      `<div data-count="{items -> f:count()} {f:count(subject: {a: 1,b: 2})}"></div>`,
      `<div data-count="{items -> f:count()} {f:count(subject: { a: 1, b: 2 })}"></div>\n`,
      always,
    );
  });

  test('every array in ViewHelper arguments, also with a single entry', async () => {
    await assertFormat(
      `<f:render partial="Card" arguments="{fh:tree}" />\n<f:variable.set name="x" value='{"w":"1"}' />`,
      `<f:render partial="Card" arguments="{ fh:tree }" />\n<f:variable.set name="x" value='{ "w":"1" }' />\n`,
      always,
    );
  });

  test('never touches arrays outside of ViewHelper arguments: Fluid outputs them as text', async () => {
    const source = `<p x-data="{open: false,count: 0}" data-json='{"w":"1"}'>
  {fh:tree} {1:tree,2:house} {f:format.raw()} {a -> f:format.raw()}
  {foo ? x : y} {item.title} {a == 'b'} {f:if(condition: a, then: 'x')}
</p>
`;
    await assertFormat(source, source, always);
    await assertFormat(source, source, never);
  });

  test('fluidArraySpacingInStrings: arrays in strings of ViewHelper arguments', async () => {
    const source = `<p>{f:if(condition: x, then: '{a:1,b:2}')} {x ? '{a:1}' : 'b'}</p>\n`;
    await assertFormat(source, source, always);
    await assertFormat(source, `<p>{f:if(condition: x, then: '{ a:1, b:2 }')} {x ? '{a:1}' : 'b'}</p>\n`, {
      ...always,
      fluidArraySpacingInStrings: true,
    });
    await assertFormat(
      `<f:alias map="{x: '{f:if(condition: \\'{a:1}\\', then: 1)}', y: 'z {b:2}'}">{x}</f:alias>`,
      `<f:alias map="{ x: '{f:if(condition: \\'{ a:1 }\\', then: 1)}', y: 'z { b:2 }' }">\n  {x}\n</f:alias>\n`,
      { ...always, fluidArraySpacingInStrings: true },
    );
  });

  test('strings and multi-line arrays stay as written', async () => {
    const source = `<f:render
  partial="Card"
  arguments="{
    title: item.title,link: '{a,b}'
  }"
/>
`;
    await assertFormat(source, source, always);
  });
});

describe('f:comment', () => {
  test('content is kept verbatim, even if it is broken HTML', async () => {
    await assertFormat(
      `<div><f:comment>\n  <p>unclosed <b>{old -> f:x()\n</f:comment><p>a</p></div>`,
      `<div>\n  <f:comment>\n    <p>unclosed <b>{old -> f:x()\n  </f:comment>\n  <p>a</p>\n</div>\n`,
    );
  });

  test('lines move with the indentation of the comment', async () => {
    await assertFormat(
      `<div>\n        <f:comment>\n            <!-- Usage:\n\n             <my:button\n                 id="a"\n             />\n             -->\n        </f:comment>\n</div>`,
      `<div>\n  <f:comment>\n      <!-- Usage:\n\n       <my:button\n           id="a"\n       />\n       -->\n  </f:comment>\n</div>\n`,
    );
    await assertFormat(
      `<div>\n<f:comment>\n  a\n    b\n</f:comment>\n</div>`,
      `<div>\n\t<f:comment>\n\t  a\n\t    b\n\t</f:comment>\n</div>\n`,
      { useTabs: true },
    );
  });

  test('a closing tag on its own line sets the indentation of the content', async () => {
    // Repairs comments whose opening tag moved without their content.
    await assertFormat(
      `<f:comment>\n        <!-- a\n         b -->\n    </f:comment>\n`,
      `<f:comment>\n    <!-- a\n     b -->\n</f:comment>\n`,
    );
  });

  test('stays as written after prettier-ignore', async () => {
    const source = `<div>\n  <!-- prettier-ignore -->\n  <f:comment>\n      a\n        </f:comment>\n</div>\n`;
    await assertFormat(source, source);
  });

  test('nested and self-closing comments', async () => {
    const source = `<f:comment>a <f:comment>b</f:comment> c</f:comment>\n<f:comment />\n`;
    await assertFormat(source, source);
  });
});

describe('attribute quotes', () => {
  test('single-quoted values with JSON keep their quotes', async () => {
    await assertFormat(`<div a='{"w":"1"}'></div>`, `<div a='{"w":"1"}'></div>\n`);
    await assertFormat(
      `<my-player style-config='{"width":"100%"}' class="x"></my-player>`,
      `<my-player style-config='{"width":"100%"}' class="x"></my-player>\n`,
    );
  });

  test('refuses to write a value that fits no quotes', () => {
    const { html, state } = preprocess(`<div a='{"w":"1"}'></div>`);
    // Simulate Prettier printing the value with double quotes next to a
    // single quote it cannot move.
    const broken = html.replace(/a='([^']*)'/, `a="$1 it's"`);
    expect(() => restore(broken, state)).toThrow(/cannot quote the attribute value/);
  });

  test('values with both quote characters keep single quotes', async () => {
    const source = `<div data-json='{"a": "{f:translate(key: 'x')}"}'>x</div>\n`;
    await assertFormat(source, source);
  });

  test('backslash-escaped quotes keep the quotes they are escaped for', async () => {
    await assertFormat(
      `<f:render partial='A' arguments='{a: \\'b\\'}' />`,
      `<f:render partial="A" arguments='{a: \\'b\\'}' />\n`,
    );
  });

  test('are kept as written after prettier-ignore', async () => {
    const source = `<div>
  <!-- prettier-ignore -->
  <a   href="{f:uri.page(pageUid: "1")}"><b title="{f:x(a: "b")}">y</b></a>
  <!-- prettier-ignore-attribute -->
  <div class="a <f:if condition="{b}">c</f:if>">x</div>
  <f:comment><!-- prettier-ignore --></f:comment>
  <br   title="{f:x(a: "b")}">
  <i title='{f:x(a: "b")}'>z</i>
</div>
`;
    await assertFormat(source, source);
    // The same code is still switched elsewhere.
    await assertFormat(
      `<!-- prettier-ignore -->\n<i title="{f:x(a: "b")}">y</i>\n<i title="{f:x(a: "b")}">z</i>\n`,
      `<!-- prettier-ignore -->\n<i title="{f:x(a: "b")}">y</i>\n<i title='{f:x(a: "b")}'>z</i>\n`,
    );
  });

  test('quote entities are kept as written', async () => {
    for (const source of [
      `<div data-options="{&quot;id&quot;: {uid}, &quot;open&quot;: true}"></div>\n`,
      `<f:translate key="x" default="say &quot;hi&quot;" />\n`,
      `<a title="it&apos;s {a}">x</a>\n`,
    ]) {
      await assertFormat(source, source);
    }
  });

  test('quote entities Prettier writes into CSS and JavaScript stay formattable', async () => {
    await assertFormat(
      `<div style="font-family: 'Open Sans', sans-serif; color: {c}"></div>`,
      `<div style="font-family: &quot;Open Sans&quot;, sans-serif; color: {c}"></div>\n`,
    );
  });
});

describe('ViewHelpers inside tags', () => {
  test('style and event handler arguments are not formatted as CSS and JavaScript', async () => {
    const source = `<f:a style="background: url('{b}')" onclick="x('y',{c});return false">z</f:a>\n`;
    await assertFormat(source, source);
    // On HTML tags they are attributes Prettier formats.
    await assertFormat(`<div style="color:red"></div>`, `<div style="color: red"></div>\n`);
  });

  test('in <title> are kept as written', async () => {
    const source = `<title><f:if condition="{a}">{a}   - </f:if>{b}</title>\n`;
    await assertFormat(source, source);
    await assertFormat(`<title>  a  </title>`, `<title>a</title>\n`);
  });

  test('in an attribute value are kept as written', async () => {
    for (const source of [
      `<div class="a <f:if condition='{b}'>c</f:if> d"></div>\n`,
      `<ul class="<f:for each='{a}' as='b'>{b} </f:for>"></ul>\n`,
      `<f:a b="1 <f:if condition='{b}'>c</f:if>">x</f:a>\n`,
      `<p title="<f:if condition='{a}'>x</f:if> <f:translate key='y' />">z</p>\n`,
    ]) {
      await assertFormat(source, source);
    }
  });

  test('with the quotes of the attribute switch it to the other quotes', async () => {
    await assertFormat(
      `<div class="a <f:if condition="{b}">c</f:if> d"></div>`,
      `<div class='a <f:if condition="{b}">c</f:if> d'></div>\n`,
    );
    await assertFormat(
      `<a href="<f:uri.page pageUid="1" />" class="a">x</a>`,
      `<a href='<f:uri.page pageUid="1" />' class="a">x</a>\n`,
    );
  });

  test('their content keeps its line breaks and indentation', async () => {
    await assertFormat(
      `<div>\n<a href="mailto:?body=<f:format.urlencode>Hello\nWorld</f:format.urlencode>">Mail</a>\n</div>\n`,
      `<div>\n  <a\n    href="mailto:?body=<f:format.urlencode>Hello\nWorld</f:format.urlencode>"\n  >Mail</a>\n</div>\n`,
    );
  });

  test('with both quote characters keep the quotes of the attribute', async () => {
    const expected = `<div class="a <f:if condition="{b} == 'wide'">a--wide</f:if>">x</div>\n`;
    await assertFormat(expected, expected);
    // Prettier joins the classes with single spaces.
    await assertFormat(`<div class="a\n    <f:if condition="{b} == 'wide'">a--wide</f:if>  ">x</div>\n`, expected);
  });

  test('in an argument with backslash-escaped quotes are kept as written', async () => {
    const source = `${String.raw`<my:code source="<f:image src=\"a.png\" />" />`}\n`;
    await assertFormat(source, source);
  });

  test('between attributes are kept as written', async () => {
    const source = `<input type="checkbox" <f:if condition="{a}">checked="checked"</f:if> />\n`;
    await assertFormat(source, source);
  });

  test('a <script> in an attribute value is no script element', async () => {
    await assertFormat(
      `<input placeholder="<script>">\n<f:if condition="{a}"><div><p>{b}</p></div></f:if>`,
      `<input placeholder="<script>" />\n<f:if condition="{a}">\n  <div><p>{b}</p></div>\n</f:if>\n`,
    );
  });
});

describe('verbatim ViewHelpers', () => {
  test('whitespace at the end of a line is kept in content kept as written', async () => {
    const source = `<f:variable name="x">a   \nb\t\nc</f:variable>\n<pre>\na   \nb</pre>\n`;
    await assertFormat(source, source);
  });

  test('f:spaceless content is kept as written', async () => {
    const source = `<div>\n  <f:spaceless><f:if condition="{a}">text-bg-{b}</f:if> <f:if condition="{c}">x</f:if></f:spaceless>\n</div>\n`;
    await assertFormat(source, source);
  });

  test('fluidVerbatimViewHelpers adds more, with wildcards', async () => {
    const source = `<div>\n  <my:classes><f:if condition="{a}">a</f:if> b</my:classes>\n</div>\n`;
    await assertFormat(source, source, { fluidVerbatimViewHelpers: ['my:*'] });
  });

  test('f:format.nl2br and f:format.urlencode content keeps its whitespace', async () => {
    const source = `<p><f:format.nl2br>{a}\n{b}</f:format.nl2br></p>\n<p><f:format.urlencode>a  b\n c</f:format.urlencode></p>\n`;
    await assertFormat(source, source);
  });

  test('fluidFormattedViewHelpers formats ViewHelpers that are verbatim by default', async () => {
    const source = `<f:spaceless><div><p>a</p></div></f:spaceless>`;
    await assertFormat(source, `${source}\n`);
    await assertFormat(source, `<f:spaceless>\n  <div><p>a</p></div>\n</f:spaceless>\n`, {
      fluidFormattedViewHelpers: ['f:space*'],
    });
    // Wins over fluidVerbatimViewHelpers.
    await assertFormat(`<my:a><p>  x  </p></my:a>`, `<my:a><p>x</p></my:a>\n`, {
      fluidVerbatimViewHelpers: ['my:*'],
      fluidFormattedViewHelpers: ['my:a'],
    });
  });
});

describe('fluidIndentRoot: false', () => {
  const options = { fluidIndentRoot: false };

  test('namespace declarations before the root tag are kept', async () => {
    await assertFormat(
      `{namespace x=Foo\\Bar}\n{escaping off}\n<html data-namespace-typo3-fluid="true">\n<p>x</p>\n</html>\n`,
      `{namespace x=Foo\\Bar}\n{escaping off}\n<html data-namespace-typo3-fluid="true">\n\n<p>x</p>\n\n</html>\n`,
      options,
    );
  });

  test('prettier-ignore comments before the root tag still apply', async () => {
    const root = `<fluid data-namespace-typo3-fluid="true">\n<p>a   b</p>\n</fluid>\n`;
    for (const directive of ['prettier-ignore', 'prettier-ignore-start']) {
      const source = `<!-- ${directive} -->\n${root}`;
      await assertFormat(source, source, options);
    }
  });

  test('does not indent the content of <fluid>', async () => {
    await assertFormat(
      `<fluid data-namespace-typo3-fluid="true" xmlns:f="http://typo3.org/ns/TYPO3/CMS/Fluid/ViewHelpers">\n<f:if condition="{a}"><p>x</p></f:if>\n</fluid>`,
      `<fluid
  data-namespace-typo3-fluid="true"
  xmlns:f="http://typo3.org/ns/TYPO3/CMS/Fluid/ViewHelpers"
>

<f:if condition="{a}"><p>x</p></f:if>

</fluid>
`,
      options,
    );
  });

  test('works for <html data-namespace-typo3-fluid> and keeps leading comments', async () => {
    await assertFormat(
      `<!-- @format -->\n<html data-namespace-typo3-fluid="true"><f:section name="Main"><p>x</p></f:section></html>`,
      `<!-- @format -->\n<html data-namespace-typo3-fluid="true">\n\n<f:section name="Main"><p>x</p></f:section>\n\n</html>\n`,
      options,
    );
  });

  test('fluidRootAttributePerLine', async () => {
    await assertFormat(
      `<fluid data-namespace-typo3-fluid="true">\n<p>x</p>\n</fluid>`,
      `<fluid\n  data-namespace-typo3-fluid="true"\n>\n\n<p>x</p>\n\n</fluid>\n`,
      { ...options, fluidRootAttributePerLine: true },
    );
  });

  test('other roots are formatted as usual', async () => {
    await assertFormat(`<div><p>x</p></div>`, `<div><p>x</p></div>\n`, options);
  });

  test('errors point at the right line', async () => {
    const source = `<fluid data-namespace-typo3-fluid="true">\n\n<div>\n  <section></div>\n</fluid>`;
    const error = await rejection(format(source, options));
    expect(error.loc.start.line).toBe(4);
  });

  test('keeps a DOCTYPE and comments before the root', async () => {
    for (const doctype of ['<!DOCTYPE html>', '<!doctype html>']) {
      await assertFormat(
        `${doctype}\n<!-- c -->\n<html data-namespace-typo3-fluid="true"><f:section name="Main"><p>x</p></f:section></html>`,
        `${doctype}\n<!-- c -->\n<html data-namespace-typo3-fluid="true">\n\n<f:section name="Main"><p>x</p></f:section>\n\n</html>\n`,
        options,
      );
    }
  });

  test('the namespace attribute must be exactly true', async () => {
    for (const value of [`'true'`, 'true']) {
      await assertFormat(
        `<div data-namespace-typo3-fluid=${value}>\n<p>x</p>\n</div>`,
        `<div data-namespace-typo3-fluid="true">\n\n<p>x</p>\n\n</div>\n`,
        options,
      );
    }
    for (const tag of [
      `<div data-namespace-typo3-fluid="trueish">`,
      `<div data-namespace-typo3-fluid="false">`,
      `<div title=' data-namespace-typo3-fluid="true"'>`,
      `<div data-x="a data-namespace-typo3-fluid=true">`,
    ]) {
      const source = `${tag}\n<p>x</p>\n</div>`;
      const output = await format(source, options);
      expect(output).toBe(await format(source));
      expect(output).toMatch(/\n {2}<p>x<\/p>\n/);
    }
  });

  describe('errors point at the original position', () => {
    const positionOf = (source, needle) => {
      const before = source.slice(0, source.indexOf(needle));
      const lines = before.split('\n');

      return { line: lines.length, column: lines.at(-1).length + 1 };
    };
    const assertErrorAt = async (source, expected, extra = {}) => {
      const error = await rejection(format(source, { ...options, ...extra }));
      expect(error.loc.start).toEqual(expected);
      expect(stripVTControlCharacters(error.message)).toMatch(new RegExp(`\\(${expected.line}:${expected.column}\\)`));
    };

    test('in the content', async () => {
      await assertErrorAt(`<fluid><div></span></fluid>`, {
        line: 1,
        column: 13,
      });
    });

    test('in the content after comments and a multi-line opening tag', async () => {
      const source = `<!-- a -->\n<!-- b --><fluid\n  data-namespace-typo3-fluid="true">  <div>\n{x}</span></fluid>`;
      await assertErrorAt(source, positionOf(source, '</span>'));
      const first = `<!-- a -->\n<fluid\n  data-namespace-typo3-fluid="true">  <div></span></fluid>`;
      await assertErrorAt(first, positionOf(first, '</span>'));
    });

    test('in the content, with CRLF', async () => {
      const source = `<!-- a -->\n<fluid\n  data-namespace-typo3-fluid="true">  <div></span>\n</fluid>`;
      await assertErrorAt(source.replaceAll('\n', '\r\n'), positionOf(source, '</span>'), { endOfLine: 'crlf' });
    });

    test('in the opening tag', async () => {
      const source = `<!-- a -->\n  <!-- b --> <fluid data-namespace-typo3-fluid="true" <b>\n<p>x</p>\n</fluid>`;
      await assertErrorAt(source, positionOf(source, '<fluid'));
      await assertErrorAt(source.replaceAll('\n', '\r\n'), positionOf(source, '<fluid'), { endOfLine: 'crlf' });
    });

    test('in a multi-line opening tag', async () => {
      const tag = `<fluid\n  data-namespace-typo3-fluid="true"\n  a="&#xzz;">`;
      // Where the html parser puts the error in the tag on its own.
      const inTag = (await rejection(prettier.format(`${tag}</fluid>`, { parser: 'html' }))).loc;
      expect(inTag.end.line).toBeGreaterThan(1);
      const source = `<!-- a -->\n  <!-- b --> ${tag}\n<p>x</p>\n</fluid>`;
      const start = positionOf(source, '<fluid');
      for (const [text, extra] of [
        [source, {}],
        [source.replaceAll('\n', '\r\n'), { endOfLine: 'crlf' }],
      ]) {
        const error = await rejection(format(text, { ...options, ...extra }));
        expect(error.loc).toEqual({
          start,
          end: {
            line: start.line + inTag.end.line - 1,
            column: inTag.end.column,
          },
        });
      }
    });
  });
});

describe('f:asset.css / f:asset.script', () => {
  test('fluidScriptViewHelpers and fluidStyleViewHelpers format the content of other ViewHelpers', async () => {
    const source = `<v:asset.script name="a">foo( 1 )</v:asset.script><my:css.inline>.a { margin: 0 ; }</my:css.inline>`;
    await assertFormat(source, `${source}\n`);
    await assertFormat(
      source,
      `<v:asset.script name="a">\n  foo(1);\n</v:asset.script>\n<my:css.inline>\n  .a {\n    margin: 0;\n  }\n</my:css.inline>\n`,
      { fluidScriptViewHelpers: ['v:asset.script'], fluidStyleViewHelpers: ['my:css.*'] },
    );
  });

  test('a conditional wrapper check skips the content of custom asset ViewHelpers', async () => {
    await assertFormat(
      `<f:if condition="{a}"><my:js>if (a<b) x("<div>")</my:js></f:if>`,
      `<f:if condition="{a}">\n  <my:js>\n    if (a < b) x("<div>");\n  </my:js>\n</f:if>\n`,
      { fluidScriptViewHelpers: ['my:js'] },
    );
  });

  test('inline content is formatted as CSS and JavaScript', async () => {
    await assertFormat(
      `<div><f:asset.css identifier="a">.a  >  .b { margin: 0 ; }</f:asset.css><f:asset.script identifier="b">foo( 1 )</f:asset.script></div>`,
      `<div>
  <f:asset.css identifier="a">
    .a > .b {
      margin: 0;
    }
  </f:asset.css>
  <f:asset.script identifier="b">
    foo(1);
  </f:asset.script>
</div>
`,
    );
  });

  test('real <style>/<script> tags around them stay what they are', async () => {
    const output = await format(
      `<style>.x { margin: 0; }</style><f:asset.css identifier="a">.a { margin: 0; }</f:asset.css><script>foo( 1 )</script>`,
    );
    expect(output).toMatch(/^<style>\n {2}\.x \{/);
    expect(output).toMatch(/<f:asset\.css identifier="a">\n {2}\.a \{\n {4}margin: 0;\n {2}\}\n<\/f:asset\.css>/);
    expect(output).toMatch(/<script>\n {2}foo\(1\);\n<\/script>\n$/);
  });

  test('content with Fluid syntax or CDATA is kept as written', async () => {
    const source = `<div>
  <f:asset.css identifier="a">.a { color: {settings.color}; }</f:asset.css>
  <f:asset.script identifier="b"><![CDATA[ foo( 1 ) ]]></f:asset.script>
  <f:asset.css identifier="c" href="EXT:site/Resources/Public/c.css" />
</div>
`;
    await assertFormat(source, source);
  });

  test('escaped quotes in arguments', async () => {
    await assertFormat(
      `<f:asset.script identifier="a\\"b">let x=1</f:asset.script>\n<f:asset.css identifier="a\\"b" media="x">.a { margin: 0; }</f:asset.css>`,
      `<f:asset.script identifier="a\\"b">
  let x = 1;
</f:asset.script>
<f:asset.css identifier="a\\"b" media="x">
  .a {
    margin: 0;
  }
</f:asset.css>
`,
    );
  });

  test('arguments follow fluidArraySpacing like other ViewHelpers', async () => {
    const value = `{async: 1,defer:'{a: 1}'}`;
    const cases = [
      ['preserve', false],
      ['always', false],
      ['never', false],
      ['always', true],
      ['never', true],
    ];
    for (const [fluidArraySpacing, fluidArraySpacingInStrings] of cases) {
      const options = {
        fluidArraySpacing,
        fluidArraySpacingInStrings,
        printWidth: 120,
      };
      const reference = await format(`<f:render additionalAttributes="${value}" />`, options);
      const expected = /additionalAttributes="([^"]*)"/.exec(reference)[1];
      if (fluidArraySpacing === 'preserve') {
        expect(expected).toBe(value);
      } else {
        expect(expected).not.toBe(value);
      }
      await assertFormat(
        `<f:asset.script identifier="a" additionalAttributes="${value}">let x=1</f:asset.script>`,
        `<f:asset.script identifier="a" additionalAttributes="${expected}">\n  let x = 1;\n</f:asset.script>\n`,
        options,
      );
      await assertFormat(
        `<f:asset.css identifier="a" additionalAttributes="${value}">.a { margin: 0; }</f:asset.css>`,
        `<f:asset.css identifier="a" additionalAttributes="${expected}">\n  .a {\n    margin: 0;\n  }\n</f:asset.css>\n`,
        options,
      );
      await assertFormat(
        `<f:asset.css identifier="a" href="a.css" additionalAttributes="${value}" />`,
        `<f:asset.css identifier="a" href="a.css" additionalAttributes="${expected}" />\n`,
        options,
      );
      // Elements kept as written keep their arguments, too.
      for (const verbatim of [
        `<f:asset.script identifier="a" additionalAttributes="${value}">let x = '{b}';</f:asset.script>\n`,
        `<f:asset.script identifier="a\\"b" additionalAttributes="${value}"><![CDATA[ foo( 1 ) ]]></f:asset.script>\n`,
      ]) {
        await assertFormat(verbatim, verbatim, options);
      }
      // Attributes of plain HTML tags are no ViewHelper arguments.
      const html = `<f:asset.script identifier="a">let x = 1;</f:asset.script>\n<script data-x="${value}">\n  let y = 1;\n</script>\n<style data-x="${value}"></style>\n`;
      expect(await format(html, options)).toBe(
        html.replace(
          `<f:asset.script identifier="a">let x = 1;</f:asset.script>`,
          `<f:asset.script identifier="a">\n  let x = 1;\n</f:asset.script>`,
        ),
      );
    }
  });
});

describe('fluidFinalNewline', () => {
  test('true (default) ends the file with a line break', async () => {
    await assertFormat(`<p>{a}</p>`, `<p>{a}</p>\n`);
  });

  test('false removes the final line break', async () => {
    const options = { fluidFinalNewline: false };
    await assertFormat(`<p>{a}</p>\n\n`, `<p>{a}</p>`, options);
    await assertFormat(
      `<fluid data-namespace-typo3-fluid="true">\n<p>x</p>\n</fluid>\n`,
      `<fluid data-namespace-typo3-fluid="true">\n\n<p>x</p>\n\n</fluid>`,
      { ...options, fluidIndentRoot: false },
    );
  });
});

describe('pragma', () => {
  test('requirePragma', async () => {
    const source = `<div><f:if condition="{a}">x</f:if></div>`;
    expect(await format(source, { requirePragma: true })).toBe(source);
    expect(await format(`<!-- @format -->\n${source}`, { requirePragma: true })).toMatch(/\n  <f:if/);
  });

  test('insertPragma', async () => {
    expect(await format(`<p>a</p>`, { insertPragma: true })).toBe(`<!-- @format -->\n\n<p>a</p>\n`);
  });

  // Prettier 3.6 introduced the option.
  test.skipIf(!isAtLeast(prettier.version, '3.6.0'))('checkIgnorePragma', async () => {
    const source = `<!-- @noformat -->\n<p>a   b</p>\n`;
    expect(await format(source, { checkIgnorePragma: true })).toBe(source);
    expect(await format(source)).toBe(`<!-- @noformat -->\n<p>a b</p>\n`);
  });
});

describe('robustness', () => {
  test('CRLF line endings', async () => {
    expect(
      await format(`<f:if condition="{a}">\r\n<p>x</p></f:if>`, {
        endOfLine: 'crlf',
      }),
    ).toBe(`<f:if condition="{a}">\r\n  <p>x</p>\r\n</f:if>\r\n`);
  });

  test('empty file', async () => {
    expect(await format('')).toBe('');
  });

  test('placeholders never collide with template content', async () => {
    const source = `<p>qz qza {a}</p>\n`;
    await assertFormat(source, source);
  });

  test('dynamic tag names', async () => {
    await assertFormat(
      `<div><h{level} class="x">Title</h{level}></div>`,
      `<div><h{level} class="x">Title</h{level}></div>\n`,
    );
  });

  test('script/style bodies with Fluid code are kept verbatim', async () => {
    const source = `<div>
  <style nonce="{nonce}"><f:format.raw>
    body { color: red }
  </f:format.raw></style>
  <script>var url = '{f:uri.action(action: "show")}';</script>
</div>
`;
    await assertFormat(source, source);
  });

  describe('script/style bodies with Fluid code stay protected after directives', () => {
    const bodies = {
      script: `const x = '{f:if(condition: a, then: \\'yes\\', else: \\'no\\')}';`,
      style: `.a { content: "{f:if(condition: a, then: \\'yes\\')}" }`,
    };
    const directives = ['display: block', 'display: inline', 'prettier-ignore-attribute'];
    const pluginSets = [
      [fluid],
      [fluid, 'prettier-plugin-organize-attributes'],
      ...(skipTailwind ? [] : [ALL_PLUGINS]),
    ];

    for (const directive of directives) {
      for (const comment of [`<!-- ${directive} -->`, `<f:comment><!-- ${directive} --></f:comment>`]) {
        test(comment, async () => {
          for (const plugins of pluginSets) {
            for (const [tag, body] of Object.entries(bodies)) {
              const element = `<${tag} class="b a">${body}</${tag}>`;
              const source = `<div>\n${comment}\n${element}\n</div>\n`;
              const output = await format(source, { plugins });
              expect(output, `body must be kept as written:\n${output}`).toContain(`${comment}\n  ${element}\n`);
              expect(await format(output, { plugins })).toBe(output);
            }
          }
        });
      }
    }

    test('the example from the analysis is kept exactly', async () => {
      const source = `<!-- display: block -->\n<script>${bodies.script}</script>\n`;
      await assertFormat(source, source);
    });

    test('multi-line bodies keep their lines, also with CRLF', async () => {
      const body = `\n  var a = '{f:if(condition: a, then: \\'b\\')}';\n      var  c = 1;\n`;
      const source = `<div>\n<!-- display: block -->\n<script>${body}</script>\n</div>\n`;
      const expected = `<div>\n  <!-- display: block -->\n  <script>${body}</script>\n</div>\n`;
      await assertFormat(source, expected);
      const crlf = (text) => text.replaceAll('\n', '\r\n');
      await assertFormat(crlf(source), crlf(expected), { endOfLine: 'crlf' });
    });

    test('prettier-ignore keeps the whole element', async () => {
      for (const comment of ['<!-- prettier-ignore -->', '<f:comment><!-- prettier-ignore --></f:comment>']) {
        const source = `<div>\n  ${comment}\n  <script   type="module">${bodies.script}</script>\n</div>\n`;
        await assertFormat(source, source);
      }
    });

    test('bodies without Fluid code are still formatted', async () => {
      await assertFormat(
        `<!-- display: block -->\n<script>let a=1</script>\n<f:comment><!-- prettier-ignore-attribute --></f:comment>\n<style>p{margin:0 ;}</style>`,
        `<!-- display: block -->\n<script>\n  let a = 1;\n</script>\n<f:comment><!-- prettier-ignore-attribute --></f:comment>\n<style>\n  p {\n    margin: 0;\n  }\n</style>\n`,
      );
    });
  });

  test('script/style bodies without Fluid code are formatted', async () => {
    await assertFormat(
      `<script>let a=1</script>\n<style>p{margin:0 ;}</style>`,
      `<script>\n  let a = 1;\n</script>\n<style>\n  p {\n    margin: 0;\n  }\n</style>\n`,
    );
  });

  test('embeddedLanguageFormatting: off still formats the template', async () => {
    await assertFormat(
      `<div><f:if condition="{a}">x</f:if></div>`,
      `<div>\n  <f:if condition="{a}">x</f:if>\n</div>\n`,
      { embeddedLanguageFormatting: 'off' },
    );
  });

  test('parse errors point at the Fluid source', async () => {
    const source = `<div>\n  {some.long -> f:format.raw()}\n  <f:if condition="{a}"><p>{b}</p></f:if>\n  <section class="{c}"></div>`;
    const error = await rejection(format(source));
    // The code frame is syntax-highlighted when running in a color terminal.
    const message = stripVTControlCharacters(error.message);
    expect(error.loc.start).toEqual({ line: 4, column: 24 });
    expect(message).toMatch(/^Unexpected closing tag "div"/);
    expect(message).toMatch(/Fluid templates must be well-nested HTML/);
    // code frame shows the original template, not placeholders
    expect(message).toMatch(/> 4 \|   <section class="\{c\}"><\/div>/);
  });

  test('conditional wrappers are kept as written', async () => {
    const source = `<div class="outer"><f:if condition="{wrap}"><div class="wrapper">
    </f:if>
<p>content   here</p>
<f:if condition="{wrap}"></div></f:if></div>`;
    await assertFormat(
      source,
      `<div class="outer">
  <f:if condition="{wrap}"><div class="wrapper">
    </f:if>
  <p>content here</p>
  <f:if condition="{wrap}"></div></f:if>
</div>
`,
    );
  });

  test('conditional opening tags in f:then/f:else are kept as written', async () => {
    const source = `<table><tr><f:if condition="{header}"><f:then><th></f:then><f:else><td></f:else></f:if>{cell}</tr></table>\n`;
    const output = await format(source);
    expect(output).toMatch(/<f:if condition="\{header\}"><f:then><th><\/f:then><f:else><td><\/f:else><\/f:if>/);
    expect(await format(output)).toBe(output);
  });

  test('refuses to drop Fluid code', () => {
    const { html, state } = preprocess(`<p>{a} {b}</p>`);
    const [first] = html.match(new RegExp(`${state.nonce}\\d+_*${state.nonce}`));
    expect(() => restore(first, state)).toThrow(/dropped Fluid code.*\{b\}/);
  });
});

// Void elements decide which ViewHelper bodies are well-nested HTML and get
// formatted; the others are kept as written.
describe('HTML elements', () => {
  // Loaded like the plugin loads it, see src/elements.ts.
  const { htmlVoidTags } = createRequire(import.meta.url)('@prettier/html-tags');
  // Historical void tags of @prettier/html-tags the plugin keeps treating as
  // ordinary elements, as before it used the package.
  const legacy = ['basefont', 'bgsound', 'command', 'frame', 'image', 'keygen', 'param'];
  const wrapped = (tag) => `<f:if condition="{a}"><div>  <${tag} title="{t}">  </div></f:if>`;

  test('void elements are those of @prettier/html-tags', async () => {
    const voids = htmlVoidTags.filter((tag) => !legacy.includes(tag));
    expect(voids.length, voids.join()).toBeGreaterThanOrEqual(13);
    // Tag names are case-insensitive; Prettier prints them in lowercase.
    for (const tag of [...voids, ...voids.map((tag) => tag.toUpperCase())]) {
      await assertFormat(
        wrapped(tag),
        `<f:if condition="{a}">\n  <div><${tag.toLowerCase()} title="{t}" /></div>\n</f:if>\n`,
      );
    }
  });

  test('historical void tags keep their previous handling', async () => {
    expect(legacy.filter((tag) => !htmlVoidTags.includes(tag))).toEqual([]);
    for (const tag of legacy) {
      // Not well-nested without a closing tag: kept as written.
      await assertFormat(wrapped(tag), `${wrapped(tag)}\n`);
    }
    // SVG's <image> has content.
    await assertFormat(
      `<f:if condition="{a}"><svg><image href="{x}"></image></svg></f:if>`,
      `<f:if condition="{a}">\n  <svg><image href="{x}"></image></svg>\n</f:if>\n`,
    );
  });

  test('custom elements, MathML, ViewHelpers and dynamic tags are no void elements', async () => {
    await assertFormat(
      `<f:if condition="{a}"><my-el>  <x-y a="{b}"></x-y></my-el><h{n}>  t</h{n}><math><mi>x</mi></math><f:format.raw>{x}</f:format.raw></f:if>`,
      `<f:if condition="{a}">\n  <my-el> <x-y a="{b}"></x-y></my-el><h{n}> t</h{n}><math><mi>x</mi></math><f:format.raw>{x}</f:format.raw>\n</f:if>\n`,
    );
    // Without a closing tag, none of them is well-nested.
    for (const tag of ['my-el', 'h{n}', 'mi', 'f:format.raw']) {
      await assertFormat(wrapped(tag), `${wrapped(tag)}\n`);
    }
  });
});

describe('every occurrence of Fluid code is restored', () => {
  const placeholderOf = (html, state) => html.match(new RegExp(`${state.nonce}\\d+_*${state.nonce}`))[0];

  test('refuses to drop one of several equal expressions', () => {
    const { html, state } = preprocess(`<p>{x} {x}</p>`);
    const placeholder = placeholderOf(html, state);
    expect(() => restore(html.replace(placeholder, ''), state)).toThrow(
      /prettier-plugin-fluid: formatting dropped Fluid code.*\{x\}/,
    );
  });

  test('refuses to duplicate Fluid code', () => {
    const { html, state } = preprocess(`<p>{x} {x}</p>`);
    const placeholder = placeholderOf(html, state);
    expect(() => restore(html.replace(placeholder, placeholder.repeat(2)), state)).toThrow(
      /prettier-plugin-fluid: formatting duplicated Fluid code.*\{x\}/,
    );
    const comment = preprocess(`<f:comment>{x}</f:comment>`);
    expect(() => restore(comment.html.repeat(2), comment.state)).toThrow(
      /prettier-plugin-fluid: formatting duplicated Fluid code.*<f:comment>/,
    );
  });

  test('refuses unknown placeholders', () => {
    const { html, state } = preprocess(`<p class="{a}">{a}</p>`);
    const unknown = `${state.nonce}99${state.nonce}`;
    for (const changed of [
      `${html}${unknown}`,
      `${html}<!--${unknown}-->`,
      html.replace('class="', `class="${unknown} `),
    ]) {
      expect(() => restore(changed, state)).toThrow(
        /prettier-plugin-fluid: formatting produced unknown placeholders.*qz99qz/,
      );
    }
  });

  test('refuses comment placeholders taken out of their comment', () => {
    const { html, state } = preprocess(`<div><f:comment>x</f:comment></div>`);
    expect(() => restore(html.replace(/<!--|-->/g, ''), state)).toThrow(
      /prettier-plugin-fluid: formatting dropped Fluid code.*<f:comment>x.*took Fluid code out of its HTML comment/,
    );
  });

  test('an HTML plugin that drops a placeholder makes formatting fail', async () => {
    const { parsers } = await import('prettier/plugins/html');
    const dropping = {
      parsers: {
        html: {
          ...parsers.html,
          preprocess: (text) => text.replace(/qz\d+_*qz/, ''),
        },
      },
    };
    await expect(format(`<p>{x} {x}</p>`, { plugins: [fluid, dropping] })).rejects.toThrow(
      /prettier-plugin-fluid: formatting dropped Fluid code.*\{x\}/,
    );
  });

  test('repetitions, dynamic tags, comments and attributes stay intact', async () => {
    const source = `<div class="{x}" title="{x}" data-x="{x}">
  <h{level} class="{x}">{x} {x}</h{level}>
  <f:comment>{x}</f:comment>
  <f:comment>{x}</f:comment>
  <!-- {x} -->
  <p>{x}{x}</p>
</div>
`;
    await assertFormat(source, source);
    await assertFormat(source, source, {
      plugins: [fluid, 'prettier-plugin-organize-attributes'],
    });
  });
});

describe('other plugins', () => {
  test('Tailwind is only skipped for known incompatible versions', () => {
    for (const prettierVersion of ['3.0.0', '3.6.2']) {
      expect(tailwindIncompatibility(prettierVersion, '0.8.1')).toMatch(/needs Prettier 3\.7/);
    }
    for (const [prettierVersion, tailwindVersion] of [
      ['3.7.0', '0.8.1'],
      ['3.9.9', '0.8.1'],
      ['4.0.0', '0.8.1'],
      ['3.0.0', '0.7.0'],
      ['3.0.0', '0.9.0'],
    ]) {
      expect(tailwindIncompatibility(prettierVersion, tailwindVersion)).toBe(false);
    }
  });

  test('prettier-plugin-organize-attributes', async () => {
    await assertFormat(
      `<f:link.page pageUid="{uid}" class="btn" additionalAttributes="{rel: 'x'}">x</f:link.page>`,
      `<f:link.page\n  class="btn"\n  additionalAttributes="{rel: 'x'}"\n  pageUid="{uid}"\n>x</f:link.page>\n`,
      {
        plugins: [fluid, 'prettier-plugin-organize-attributes'],
        attributeSort: 'ASC',
      },
    );
  });

  test.skipIf(Boolean(skipTailwind))('prettier-plugin-tailwindcss', async () => {
    await assertFormat(
      `<div class="p-4 flex {f:if(condition: a, then: 'x')}"></div>`,
      `<div class="{f:if(condition: a, then: 'x')} flex p-4"></div>\n`,
      { plugins: ALL_PLUGINS },
    );
    // Duplicate classes are removed, but not repeated Fluid code.
    await assertFormat(`<div class="{x} p-4 {x} flex p-4"></div>`, `<div class="{x} {x} flex p-4"></div>\n`, {
      plugins: ALL_PLUGINS,
    });
    await assertFormat(
      `<div class="p-4 flex {(a && b) ? 'active   big' : 'hidden'}"></div>`,
      `<div class="{(a && b) ? 'active   big' : 'hidden'} flex p-4"></div>\n`,
      { plugins: ALL_PLUGINS },
    );
  });
});

// Fixtures: test/fixtures/<name>.input.html → <name>.output.html, formatted
// with this plugin and the optional <name>.options.json. Its "plugins" lists
// further plugins the fixture is an integration test for; fixtures without
// them check this plugin alone. Regenerate outputs with `UPDATE=1 bun test`.
// Tests are registered synchronously, so the fixtures are listed beforehand.
const fixtureDir = new URL('fixtures/', import.meta.url);
const fixtures = await Promise.all(
  (await readdir(fixtureDir))
    .filter((file) => file.endsWith('.input.html'))
    .map(async (input) => {
      const optionsUrl = new URL(input.replace('.input.html', '.options.json'), fixtureDir);

      return { input, options: JSON.parse(await readFile(optionsUrl, 'utf8').catch(() => '{}')) };
    }),
);

describe('fixtures', () => {
  for (const {
    input,
    options: { plugins = [], ...options },
  } of fixtures) {
    const skip = plugins.includes('prettier-plugin-tailwindcss') && Boolean(skipTailwind);
    test.skipIf(skip)(input.replace('.input.html', ''), async () => {
      const source = await readFile(new URL(input, fixtureDir), 'utf8');
      const outputUrl = new URL(input.replace('.input.', '.output.'), fixtureDir);
      const fixtureOptions = { ...options, plugins: [fluid, ...plugins] };
      if (process.env.UPDATE) {
        await writeFile(outputUrl, await format(source, fixtureOptions));
      }
      await assertFormat(source, await readFile(outputUrl, 'utf8'), fixtureOptions);
    });
  }
});
