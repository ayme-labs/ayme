# Changelog

## [0.4.0](https://github.com/ayme-labs/ayme/compare/ayme-v0.3.4...ayme-v0.4.0) (2026-12-09)


### ⚠ BREAKING CHANGES

* @ayme-dev/mcp now only installs the `ayme` command of @ayme-dev/cli. Its `ayme mcp` shows a Session's Inspector in an Agent App's chat and gives an agent no Page Object Tools, and its imports `@ayme-dev/mcp/client` and `@ayme-dev/mcp/process` are gone. The Agent Connection, pairing, the init script, served Page Objects and App Processes are gone: remove `agentConnection` and the Inspector's `placement` option, and any server-side `createAyme().start()` kept for Peeks, which now show only in the Inspector. Bring every @ayme-dev/* package to the same version at once. `ayme-recorder codegen` is now `ayme capture` (`--cdp-endpoint` is `--cdp=`), and `trace` and `install` are Playwright's own commands. The upgrade notes list every step: https://github.com/ayme-labs/ayme/blob/main/docs/guide/upgrade.md

### Features

* @ayme-dev/ayme and @ayme-dev/inspector support Playwright 1.65 ([f0bb7e5](https://github.com/ayme-labs/ayme/commit/f0bb7e5e06a76fc4ad38016322a66ea22806124a))
* **design-system:** a segmented control, and class lint with no recorded exceptions ([#1612](https://github.com/ayme-labs/ayme/issues/1612)) ([f0bb7e5](https://github.com/ayme-labs/ayme/commit/f0bb7e5e06a76fc4ad38016322a66ea22806124a))
* **inspector:** redesign with a Page lens, a Model of models, tool groups and tooltips ([#1608](https://github.com/ayme-labs/ayme/issues/1608)) ([f0bb7e5](https://github.com/ayme-labs/ayme/commit/f0bb7e5e06a76fc4ad38016322a66ea22806124a))
* **mcp:** @ayme-dev/mcp installs the ayme command of @ayme-dev/cli and nothing else ([#1607](https://github.com/ayme-labs/ayme/issues/1607)) ([f0bb7e5](https://github.com/ayme-labs/ayme/commit/f0bb7e5e06a76fc4ad38016322a66ea22806124a))
* one ayme command runs your Page Objects beside your agent's browser automation ([#1506](https://github.com/ayme-labs/ayme/issues/1506)) ([f0bb7e5](https://github.com/ayme-labs/ayme/commit/f0bb7e5e06a76fc4ad38016322a66ea22806124a))
* **session:** a Session uses the test id attribute and time limits of the Playwright config ([#1609](https://github.com/ayme-labs/ayme/issues/1609)) ([f0bb7e5](https://github.com/ayme-labs/ayme/commit/f0bb7e5e06a76fc4ad38016322a66ea22806124a))


### Bug Fixes

* **recorder:** a double click reaches the page whole while its first click is sent on ([#1560](https://github.com/ayme-labs/ayme/issues/1560)) ([f0bb7e5](https://github.com/ayme-labs/ayme/commit/f0bb7e5e06a76fc4ad38016322a66ea22806124a))
* **recorder:** ayme capture records a double click as one step, even when it reaches the page slowly ([f0bb7e5](https://github.com/ayme-labs/ayme/commit/f0bb7e5e06a76fc4ad38016322a66ea22806124a))
* **recorder:** record a press let go on another element as that press ([#1559](https://github.com/ayme-labs/ayme/issues/1559)) ([f0bb7e5](https://github.com/ayme-labs/ayme/commit/f0bb7e5e06a76fc4ad38016322a66ea22806124a))
* **recorder:** tell a read before a press by time, not by message order ([#1561](https://github.com/ayme-labs/ayme/issues/1561)) ([f0bb7e5](https://github.com/ayme-labs/ayme/commit/f0bb7e5e06a76fc4ad38016322a66ea22806124a))
* **session:** a Playwright call in an action gives up after 5 seconds by default, a navigation after 60 ([#1600](https://github.com/ayme-labs/ayme/issues/1600)) ([f0bb7e5](https://github.com/ayme-labs/ayme/commit/f0bb7e5e06a76fc4ad38016322a66ea22806124a))

## [0.3.4](https://github.com/ayme-labs/ayme/compare/ayme-v0.3.3...ayme-v0.3.4) (2026-12-02)


### Miscellaneous Chores

* **ayme:** Synchronize ayme versions

## [0.3.3](https://github.com/ayme-labs/ayme/compare/ayme-v0.3.2...ayme-v0.3.3) (2026-11-28)


### Miscellaneous Chores

* **ayme:** Synchronize ayme versions

## [0.3.2](https://github.com/ayme-labs/ayme/compare/ayme-v0.3.1...ayme-v0.3.2) (2026-11-27)


### Miscellaneous Chores

* **ayme:** Synchronize ayme versions

## [0.3.1](https://github.com/ayme-labs/ayme/compare/ayme-v0.3.0...ayme-v0.3.1) (2026-11-27)


### Bug Fixes

* **inspector:** carry shadcn/ui's MIT notice in the published package ([#1510](https://github.com/ayme-labs/ayme/issues/1510)) ([93719c9](https://github.com/ayme-labs/ayme/commit/93719c9cbc7753d3beb3752b6dcfd8369437b6fc))

## [0.3.0](https://github.com/ayme-labs/ayme/compare/ayme-v0.2.0...ayme-v0.3.0) (2026-11-26)


### ⚠ BREAKING CHANGES

* `ayme mcp` and the Recorder no longer read or write `.ayme/`. Move the folder to `ayme/`.
* a rooted Page Object Tool is called with the Page Object's id instead of the Structural Ref of its root. Before: ayme.tools.run("ListItem.archive", { ref: "e9", args }). After: ayme.tools.run("ListItem.archive", { id: "po3", args }). The screenshot Browser Tool is removed: ayme.tools.run("screenshot", ...) no longer runs.

### Features

* ayme adds Page Object Tools to the browser automation a developer already uses ([#1265](https://github.com/ayme-labs/ayme/issues/1265)) ([6b72ab4](https://github.com/ayme-labs/ayme/commit/6b72ab4ab5ed7cd2846807edfef3bafcc672e6ca))
* **ayme:** move the Page Object compiler behind a Node-only compiler entry ([#1222](https://github.com/ayme-labs/ayme/issues/1222)) ([9cacd7b](https://github.com/ayme-labs/ayme/commit/9cacd7bfe7fcd408ee6a4ed53e1c00f29234b894))
* **ayme:** one in-page module per document ([#1169](https://github.com/ayme-labs/ayme/issues/1169)) ([3b742de](https://github.com/ayme-labs/ayme/commit/3b742dec64148b2e47d067a9f9d2396671c9ee0b))
* **ayme:** support TypeScript 7 projects through @typescript/typescript6 ([#1478](https://github.com/ayme-labs/ayme/issues/1478)) ([a02de94](https://github.com/ayme-labs/ayme/commit/a02de94fc1264bb3bc88a17326d27a753c44e0a4))
* keep everything ayme in an ayme/ folder, without a dot ([#1425](https://github.com/ayme-labs/ayme/issues/1425)) ([dd0c6fe](https://github.com/ayme-labs/ayme/commit/dd0c6fe3a32d3a63aaf98297a8973c30895af044))
* mark irreversible actions destructive for agents ([#1321](https://github.com/ayme-labs/ayme/issues/1321)) ([6a6b7d3](https://github.com/ayme-labs/ayme/commit/6a6b7d3971cceb1d8481a313765b8d62101a4bbe))
* **recorder:** rebuild the recorder on stock Playwright ([#1285](https://github.com/ayme-labs/ayme/issues/1285)) ([acaa6d1](https://github.com/ayme-labs/ayme/commit/acaa6d1f39d51686ca9269f9fd5b788b3ec5e400))
* **skills:** add the ayme-recorder skill and share page object design across skills ([#1198](https://github.com/ayme-labs/ayme/issues/1198)) ([860c240](https://github.com/ayme-labs/ayme/commit/860c240de4197bc59ff638cfb3e15a582c64848c))


### Bug Fixes

* **ayme:** compile a model to its stand-in without deriving its tool inputs ([#1360](https://github.com/ayme-labs/ayme/issues/1360)) ([87507c0](https://github.com/ayme-labs/ayme/commit/87507c007ee30889be9be0f7dea29ba2cf683944))
* **ayme:** preserve single literals in tool input schemas ([#1451](https://github.com/ayme-labs/ayme/issues/1451)) ([440cc5a](https://github.com/ayme-labs/ayme/commit/440cc5a37903d86a82e94de9afe305a7257b2745))
* **ayme:** report Page Object compile errors as located diagnostics ([#1301](https://github.com/ayme-labs/ayme/issues/1301)) ([d3a5b22](https://github.com/ayme-labs/ayme/commit/d3a5b222e9d1ce9b402f639ce7f03bbe49ac93de))
* **ayme:** say when a full load's changes could not be read ([#1457](https://github.com/ayme-labs/ayme/issues/1457)) ([8f31ceb](https://github.com/ayme-labs/ayme/commit/8f31cebc20d3d705275feae27dd6a371b2beea10))
* **ayme:** the Inspector's look waits for a running page action ([#1447](https://github.com/ayme-labs/ayme/issues/1447)) ([3ffe2b9](https://github.com/ayme-labs/ayme/commit/3ffe2b948d8aa61c29fa42fe8fb806811a65d14c))
* **core:** attribute a before observation to the action before it ([#1163](https://github.com/ayme-labs/ayme/issues/1163)) ([c8e807f](https://github.com/ayme-labs/ayme/commit/c8e807f2f0a6eae78ac0934a75327775c45a1f46))
* **core:** treat query-only URL changes as navigation within the current visit ([#1164](https://github.com/ayme-labs/ayme/issues/1164)) ([872975d](https://github.com/ayme-labs/ayme/commit/872975d5e054c2a32297dc741a642143fa8dba04)), closes [#1157](https://github.com/ayme-labs/ayme/issues/1157)
* locate a tsconfig option error, and list a tsconfig mistake once in ayme mcp ([#1310](https://github.com/ayme-labs/ayme/issues/1310)) ([4d78bea](https://github.com/ayme-labs/ayme/commit/4d78bea9e01bac3d5e5d22ee993ea0d122b58224))
* **mcp:** give served Page Object build failures a location and no advice ([e951220](https://github.com/ayme-labs/ayme/commit/e951220d5cac234556942ef03c9721946acc8c8a)), closes [#1247](https://github.com/ayme-labs/ayme/issues/1247) [#1248](https://github.com/ayme-labs/ayme/issues/1248)
* **mcp:** keep served Page Object errors at source positions ([#1290](https://github.com/ayme-labs/ayme/issues/1290)) ([fded0db](https://github.com/ayme-labs/ayme/commit/fded0db52acf9f1351966dd9719817f8b1c99d88))

## [0.2.0](https://github.com/ayme-labs/ayme/compare/ayme-v0.1.1...ayme-v0.2.0) (2026-11-04)


### Features

* declare Page Object Children with [@ayme](https://github.com/ayme).child and [@ayme](https://github.com/ayme).collection ([#1136](https://github.com/ayme-labs/ayme/issues/1136)) ([6f73ff6](https://github.com/ayme-labs/ayme/commit/6f73ff6eac0c18726f42d84d94bbaae214d1f22b))
* **inspector:** make Runs targets readable ([#1143](https://github.com/ayme-labs/ayme/issues/1143)) ([5d290de](https://github.com/ayme-labs/ayme/commit/5d290ded79e3887d48dc4513e3031405b1e0132c))
* publish a Page Object Action's destructured parameter as input fields ([#1135](https://github.com/ayme-labs/ayme/issues/1135)) ([1407099](https://github.com/ayme-labs/ayme/commit/14070990c738bd9ac72f78167b24d4c1cc81ed0b))

## [0.1.1](https://github.com/ayme-labs/ayme/compare/ayme-v0.1.0...ayme-v0.1.1) (2026-10-30)


### Miscellaneous Chores

* request 0.1.1 to validate trusted publishing ([#1096](https://github.com/ayme-labs/ayme/issues/1096)) ([947f554](https://github.com/ayme-labs/ayme/commit/947f554464c7f0a3c1473f79991af3a830b5cc61))
* request 0.1.1 to validate trusted publishing ([#1096](https://github.com/ayme-labs/ayme/issues/1096)) ([32b57f3](https://github.com/ayme-labs/ayme/commit/32b57f31a929c00644cdb3677f2f55a283a54692))

## 0.1.0 (2026-10-30)


### Bug Fixes

* **ayme:** hand back done only when the model is confident the goal holds ([#1064](https://github.com/ayme-labs/ayme/issues/1064)) ([71cc104](https://github.com/ayme-labs/ayme/commit/71cc1042eb138c4884417db1befe27e581aaf7b9))
