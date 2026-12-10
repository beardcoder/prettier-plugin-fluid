# Changelog

All notable changes to this project are documented here. The project follows
[Semantic Versioning](https://semver.org/) and is released continuously:
every commit on `main` that contains a `feat`, `fix`, `perf`, `revert` or a
breaking change is published automatically. Entries are generated from
[Conventional Commits](https://www.conventionalcommits.org/) by
[release-it](https://github.com/release-it/release-it) with
[conventional-changelog](https://github.com/conventional-changelog/conventional-changelog).

## [0.13.1](https://github.com/beardcoder/prettier-plugin-fluid/compare/v0.13.0...v0.13.1) (2026-12-10)

### Bug Fixes

- do not drop closing tags after code kept as written at the end of a template ([42da875](https://github.com/beardcoder/prettier-plugin-fluid/commit/42da875757c8d29835bf042880b7a4538e10e9d1))
- format arrays in arguments whose names start with "on" ([b31c32a](https://github.com/beardcoder/prettier-plugin-fluid/commit/b31c32ab362217a4bbdd04ac781bad181f089d82))
- keep attribute quotes as written after prettier-ignore ([9633d5f](https://github.com/beardcoder/prettier-plugin-fluid/commit/9633d5f9f3e2a7d651e0a956d9f6d8e506ff4090))
- keep attribute quotes when Prettier changes the whitespace of the value ([3c9458e](https://github.com/beardcoder/prettier-plugin-fluid/commit/3c9458e9869a3e85aac4f5336fce88b75f822de7))
- keep the indentation of ViewHelper content in attribute values ([4ac63d0](https://github.com/beardcoder/prettier-plugin-fluid/commit/4ac63d0990949e32ff9d5d1a55d0d6bd68c37953))
- leave the blank line after a directive in f:comment empty ([7730898](https://github.com/beardcoder/prettier-plugin-fluid/commit/7730898315a41a9799b38bdc3ae8167d959cb85b))
- recognize strings that end in a backslash ([87c45a2](https://github.com/beardcoder/prettier-plugin-fluid/commit/87c45a27239c2b4c140094c4268ee306ee7cfc23))
- recognize ViewHelper tags with backslash-escaped quotes in arguments ([a0497ad](https://github.com/beardcoder/prettier-plugin-fluid/commit/a0497ad37910df70b97969db0937550c830b4fb7))

## [0.13.0](https://github.com/beardcoder/prettier-plugin-fluid/compare/v0.12.4...v0.13.0) (2026-12-10)

### Features

- add fluidFormattedViewHelpers, fluidScriptViewHelpers and fluidStyleViewHelpers ([341ec9f](https://github.com/beardcoder/prettier-plugin-fluid/commit/341ec9f9e851184f29207d0222b54165891ceb58))
- support checkIgnorePragma ([1a94c53](https://github.com/beardcoder/prettier-plugin-fluid/commit/1a94c538343efdcb9bd8922ba01aab4173282f2a))

### Bug Fixes

- apply prettier-ignore comments before the root tag with fluidIndentRoot: false ([0cbe8d5](https://github.com/beardcoder/prettier-plugin-fluid/commit/0cbe8d5b38971800e135c0a46a56714896231a75))
- do not format style and event handler arguments of ViewHelpers as code ([dd7cb84](https://github.com/beardcoder/prettier-plugin-fluid/commit/dd7cb8404dfc088c5cf3c2c1d74f0462ae0e13bb))
- do not repeat closing tags after an unterminated prettier-ignore-start ([315568b](https://github.com/beardcoder/prettier-plugin-fluid/commit/315568b7bb34a0aaebc7fc1c7d51f5ffb3b05b22))
- keep conditional comments as written ([e8ecfa6](https://github.com/beardcoder/prettier-plugin-fluid/commit/e8ecfa65ff32e2a05dff0c7dbdeef1dd414b7a59))
- keep multi-line CDATA sections as written ([22acde4](https://github.com/beardcoder/prettier-plugin-fluid/commit/22acde403c0813f9dfbc1e91b71699d376f8d5e4))
- keep namespace declarations and parser modifiers on their own lines ([4ff1313](https://github.com/beardcoder/prettier-plugin-fluid/commit/4ff131340b14c36e6fe43864916e08341f87e650))
- keep the content of f:format.nl2br and f:format.urlencode as written ([0fbb5cb](https://github.com/beardcoder/prettier-plugin-fluid/commit/0fbb5cb6768e7eb8fa8c1073d7aacdf80835dc77))
- keep the quotes that backslash escapes are written for ([b4f407b](https://github.com/beardcoder/prettier-plugin-fluid/commit/b4f407b410812d2c57fab5ff342d45ef640258ea))
- keep title elements with Fluid code as written ([00eeab4](https://github.com/beardcoder/prettier-plugin-fluid/commit/00eeab49756de175467e4cde5467115c02171831))
- keep ViewHelper tags and quote entities inside tags as written ([abc55dc](https://github.com/beardcoder/prettier-plugin-fluid/commit/abc55dc50154a3e355de1b0b987a0e242bdc1186))
- keep whitespace at the end of lines in content kept as written ([6fbb95c](https://github.com/beardcoder/prettier-plugin-fluid/commit/6fbb95c826adddbc705d6c39315bf42daf7fc96b))

## [0.12.4](https://github.com/beardcoder/prettier-plugin-fluid/compare/v0.12.3...v0.12.4) (2026-10-14)

### Bug Fixes

- move the lines of f:comment content with its indentation ([0e096c6](https://github.com/beardcoder/prettier-plugin-fluid/commit/0e096c6bc3007b2f837bdeeb5722d1ed8c4bcf87))

## [0.12.3](https://github.com/beardcoder/prettier-plugin-fluid/compare/v0.12.2...v0.12.3) (2026-10-01)

### Bug Fixes

- keep the /> of self-closing tags before a closing tag ([5458823](https://github.com/beardcoder/prettier-plugin-fluid/commit/545882372ac1a8383212e26272b7f7fc151e8f97))

## [0.12.2](https://github.com/beardcoder/prettier-plugin-fluid/compare/v0.12.1...v0.12.2) (2026-10-01)

### Bug Fixes

- put each attribute of a broken inline tag on its own line ([a802bbb](https://github.com/beardcoder/prettier-plugin-fluid/commit/a802bbbc20e3c4eafa3ebdca6c2717bdd0d9a5bd))

## [0.12.1](https://github.com/beardcoder/prettier-plugin-fluid/compare/v0.12.0...v0.12.1) (2026-10-01)

### Bug Fixes

- keep closing tags on one line ([16bc93e](https://github.com/beardcoder/prettier-plugin-fluid/commit/16bc93eceb033ad01debc0c37d445a2796a99771))

## [0.12.0](https://github.com/beardcoder/prettier-plugin-fluid/compare/v0.11.1...v0.12.0) (2026-10-01)

### Features

- ship TypeScript sources and type declarations ([76c07b2](https://github.com/beardcoder/prettier-plugin-fluid/commit/76c07b2dd7dc88db43280b6647c286c7aaee9bf5))

## [0.11.1](https://github.com/beardcoder/prettier-plugin-fluid/compare/v0.11.0...v0.11.1) (2026-09-30)

### Bug Fixes

- keep every Fluid occurrence and protect more edge cases ([baa6b51](https://github.com/beardcoder/prettier-plugin-fluid/commit/baa6b514c3b0bf95fa0284cd348b3fcdddaae13c))

## [0.11.0](https://github.com/beardcoder/prettier-plugin-fluid/compare/v0.10.0...v0.11.0) (2026-09-30)

### Features

- add fluidArraySpacingInStrings to format arrays in argument strings ([9c50cb9](https://github.com/beardcoder/prettier-plugin-fluid/commit/9c50cb969ae8aba63708aa4566dedf52996bb96b))

## [0.10.0](https://github.com/beardcoder/prettier-plugin-fluid/compare/v0.9.2...v0.10.0) (2026-09-30)

### Features

- format arrays only in ViewHelper arguments, like Fluid ([d191d03](https://github.com/beardcoder/prettier-plugin-fluid/commit/d191d036f470febd91b80b1a9d848200812e26e8))

## [0.9.2](https://github.com/beardcoder/prettier-plugin-fluid/compare/v0.9.1...v0.9.2) (2026-09-30)

### Bug Fixes

- keep ternary expressions with && or < in the condition as written ([08a7e11](https://github.com/beardcoder/prettier-plugin-fluid/commit/08a7e11feafffd955af4cc5018734d14873c07cc))

## [0.9.1](https://github.com/beardcoder/prettier-plugin-fluid/compare/v0.9.0...v0.9.1) (2026-09-30)

### Bug Fixes

- keep too long inline elements on one line instead of hugging their tags ([889ace5](https://github.com/beardcoder/prettier-plugin-fluid/commit/889ace503f5f938d4f9374b649394e83e2784a24))

## [0.9.0](https://github.com/beardcoder/prettier-plugin-fluid/compare/v0.8.0...v0.9.0) (2026-09-29)

### Features

- keep f:variable content as written and support all directives in f:comment ([2e7cd4c](https://github.com/beardcoder/prettier-plugin-fluid/commit/2e7cd4c11cab676805d1e44e9db3b460dec467c7))

## [0.8.0](https://github.com/beardcoder/prettier-plugin-fluid/compare/v0.7.0...v0.8.0) (2026-09-29)

### Features

- format EXT:form ViewHelpers that render children as blocks ([162598a](https://github.com/beardcoder/prettier-plugin-fluid/commit/162598a742e1d05af27e1dbf35141d21612a06aa))

## [0.7.0](https://github.com/beardcoder/prettier-plugin-fluid/compare/v0.6.0...v0.7.0) (2026-09-29)

### Features

- support prettier-ignore in f:comment and prettier-ignore-start/end ranges ([3248fb3](https://github.com/beardcoder/prettier-plugin-fluid/commit/3248fb36bf2458ace4630cba818276d886bc8160))

## [0.6.0](https://github.com/beardcoder/prettier-plugin-fluid/compare/v0.5.1...v0.6.0) (2026-09-28)

### Features

- add fluidArraySpacing option for spaces in Fluid arrays ([9cf397f](https://github.com/beardcoder/prettier-plugin-fluid/commit/9cf397f39bb20850b2509ac0c9c1a1b2ee40608b))

## [0.5.1](https://github.com/beardcoder/prettier-plugin-fluid/compare/v0.5.0...v0.5.1) (2026-09-28)

### Bug Fixes

- keep ViewHelper arguments with escaped quotes outside of expressions ([7d7a503](https://github.com/beardcoder/prettier-plugin-fluid/commit/7d7a5032cb12f8851c79c2403f7cfd2c0ca6a387))
- register for the html-fluid VS Code language instead of fluid ([eef2ae4](https://github.com/beardcoder/prettier-plugin-fluid/commit/eef2ae412f1a32693e4e02beb47c0a48dc7dc0d6))

## [0.5.0](https://github.com/beardcoder/prettier-plugin-fluid/compare/v0.4.0...v0.5.0) (2026-09-28)

### Features

- format the content of f:asset.css and f:asset.script as CSS and JavaScript ([7c9e242](https://github.com/beardcoder/prettier-plugin-fluid/commit/7c9e242725ee5c21fe2b2e13191ff889219a6789))

## [0.4.0](https://github.com/beardcoder/prettier-plugin-fluid/compare/v0.3.0...v0.4.0) (2026-09-28)

### Features

- add fluidFinalNewline to keep or omit the final line break ([12c90a3](https://github.com/beardcoder/prettier-plugin-fluid/commit/12c90a33483e6fbc40c5dbf2e737e520b02ebee9))

## [0.3.0](https://github.com/beardcoder/prettier-plugin-fluid/compare/v0.2.0...v0.3.0) (2026-09-28)

### Features

- add fluidIndentRoot, fluidVerbatimViewHelpers and reflow multi-line attributes ([94d5c42](https://github.com/beardcoder/prettier-plugin-fluid/commit/94d5c42eafd2d6c6d78667dcbfd5df9becc43c9a))

### Bug Fixes

- keep the quotes of attribute values whose Fluid code contains quotes ([175171e](https://github.com/beardcoder/prettier-plugin-fluid/commit/175171e65fca331a7b88654338113e3739cb21fe))

## [0.2.0](https://github.com/beardcoder/prettier-plugin-fluid/compare/v0.1.0...v0.2.0) (2026-09-28)

### Features

- keep ViewHelper elements with unbalanced HTML as written ([a6f15d9](https://github.com/beardcoder/prettier-plugin-fluid/commit/a6f15d9b502d56fc7add98dd88d00719b0141a32))

## [0.1.0](https://github.com/beardcoder/prettier-plugin-fluid/releases/tag/v0.1.0) (2026-09-28)

### Features

- `fluid` parser for TYPO3 Fluid templates, built on Prettier's `html` parser so
  that plugins such as `prettier-plugin-organize-attributes` and
  `prettier-plugin-tailwindcss` work unchanged.
- Lossless handling of Fluid shorthand syntax, including nested inline syntax,
  escaped quotes, dynamic tag names and expressions in attribute-name position.
- Block layout for structural core ViewHelpers. Custom ViewHelpers are
  configurable via `fluidBlockViewHelpers` / `fluidInlineViewHelpers` (with `*`
  wildcards).
- Verbatim `<f:comment>`, CDATA, and `<script>`/`<style>` blocks that contain
  Fluid code.
- Parse errors that report the line and column in the original template.
- `requirePragma` / `insertPragma` support.
