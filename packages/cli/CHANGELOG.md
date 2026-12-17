# Changelog

## [0.5.0](https://github.com/ayme-labs/ayme/compare/cli-v0.4.0...cli-v0.5.0) (2026-12-17)


### ⚠ BREAKING CHANGES

* remove Peeks, the experimental view of app state in the Inspector ([#1641](https://github.com/ayme-labs/ayme/issues/1641))
* remove the Goal Loop and the Decision Endpoint ([#1644](https://github.com/ayme-labs/ayme/issues/1644))
* remove the framework packages, the build plugin and the example apps ([#1645](https://github.com/ayme-labs/ayme/issues/1645))
* remove the structural view, the Browser Tools, the Custom Tools and the Change Record ([#1648](https://github.com/ayme-labs/ayme/issues/1648))
* remove WebMCP publication and the @ayme-dev/webmcp package ([#1695](https://github.com/ayme-labs/ayme/issues/1695))
* remove Demo Mode ([#1700](https://github.com/ayme-labs/ayme/issues/1700))
* remove the in-page runtime and make @ayme-dev/inspector private ([#1710](https://github.com/ayme-labs/ayme/issues/1710))

### Features

* **inspector:** give each part one page, and pin simple children in place ([#1775](https://github.com/ayme-labs/ayme/issues/1775)) ([365cdb4](https://github.com/ayme-labs/ayme/commit/365cdb453d23047601b964a72158764906debce2))
* **inspector:** leave absent pages out of the Page lens, and list present models first ([#1731](https://github.com/ayme-labs/ayme/issues/1731)) ([365cdb4](https://github.com/ayme-labs/ayme/commit/365cdb453d23047601b964a72158764906debce2))
* **inspector:** show Runs below the navigator and the detail in the Inspector's own window ([#1779](https://github.com/ayme-labs/ayme/issues/1779)) ([365cdb4](https://github.com/ayme-labs/ayme/commit/365cdb453d23047601b964a72158764906debce2))
* **playground:** host ayme in the playground's own page, with the Inspector's panel over the demo ([#1656](https://github.com/ayme-labs/ayme/issues/1656)) ([365cdb4](https://github.com/ayme-labs/ayme/commit/365cdb453d23047601b964a72158764906debce2))
* remove Demo Mode ([#1700](https://github.com/ayme-labs/ayme/issues/1700)) ([365cdb4](https://github.com/ayme-labs/ayme/commit/365cdb453d23047601b964a72158764906debce2))
* remove Peeks, the experimental view of app state in the Inspector ([#1641](https://github.com/ayme-labs/ayme/issues/1641)) ([365cdb4](https://github.com/ayme-labs/ayme/commit/365cdb453d23047601b964a72158764906debce2))
* remove the framework packages, the build plugin and the example apps ([#1645](https://github.com/ayme-labs/ayme/issues/1645)) ([365cdb4](https://github.com/ayme-labs/ayme/commit/365cdb453d23047601b964a72158764906debce2))
* remove the Goal Loop and the Decision Endpoint ([#1644](https://github.com/ayme-labs/ayme/issues/1644)) ([365cdb4](https://github.com/ayme-labs/ayme/commit/365cdb453d23047601b964a72158764906debce2))
* remove the in-page runtime and make @ayme-dev/inspector private ([#1710](https://github.com/ayme-labs/ayme/issues/1710)) ([365cdb4](https://github.com/ayme-labs/ayme/commit/365cdb453d23047601b964a72158764906debce2))
* remove the structural view, the Browser Tools, the Custom Tools and the Change Record ([#1648](https://github.com/ayme-labs/ayme/issues/1648)) ([365cdb4](https://github.com/ayme-labs/ayme/commit/365cdb453d23047601b964a72158764906debce2))
* remove WebMCP publication and the @ayme-dev/webmcp package ([#1695](https://github.com/ayme-labs/ayme/issues/1695)) ([365cdb4](https://github.com/ayme-labs/ayme/commit/365cdb453d23047601b964a72158764906debce2))
* **skills:** ayme-capture writes plain or ayme page objects, as the user settles once ([#1671](https://github.com/ayme-labs/ayme/issues/1671)) ([365cdb4](https://github.com/ayme-labs/ayme/commit/365cdb453d23047601b964a72158764906debce2))
* **skills:** review a change through a change ledger, and write the report from it ([#1717](https://github.com/ayme-labs/ayme/issues/1717)) ([365cdb4](https://github.com/ayme-labs/ayme/commit/365cdb453d23047601b964a72158764906debce2))


### Bug Fixes

* **ayme:** answer a call to a refused class's tool with the refusal ([#1751](https://github.com/ayme-labs/ayme/issues/1751)) ([365cdb4](https://github.com/ayme-labs/ayme/commit/365cdb453d23047601b964a72158764906debce2))
* **ayme:** answer a value thrown after a full load like an Error ([#1726](https://github.com/ayme-labs/ayme/issues/1726)) ([365cdb4](https://github.com/ayme-labs/ayme/commit/365cdb453d23047601b964a72158764906debce2))
* **ayme:** give each build of Page Objects its own root declarations ([#1738](https://github.com/ayme-labs/ayme/issues/1738)) ([365cdb4](https://github.com/ayme-labs/ayme/commit/365cdb453d23047601b964a72158764906debce2))
* **ayme:** list a Tab that shows an SVG document ([#1724](https://github.com/ayme-labs/ayme/issues/1724)) ([365cdb4](https://github.com/ayme-labs/ayme/commit/365cdb453d23047601b964a72158764906debce2))
* **ayme:** report child getters, collection methods and available predicates that threw, grouped ([#1692](https://github.com/ayme-labs/ayme/issues/1692)) ([365cdb4](https://github.com/ayme-labs/ayme/commit/365cdb453d23047601b964a72158764906debce2))
* **ayme:** say a Page Object Tool's id is the one shown with the Page Object ([#1643](https://github.com/ayme-labs/ayme/issues/1643)) ([365cdb4](https://github.com/ayme-labs/ayme/commit/365cdb453d23047601b964a72158764906debce2))
* **ayme:** settle a real click's navigation that a router intercepts ([#1699](https://github.com/ayme-labs/ayme/issues/1699)) ([365cdb4](https://github.com/ayme-labs/ayme/commit/365cdb453d23047601b964a72158764906debce2))
* **cli:** read a Session command's option before its word, value as its own word ([#1766](https://github.com/ayme-labs/ayme/issues/1766)) ([365cdb4](https://github.com/ayme-labs/ayme/commit/365cdb453d23047601b964a72158764906debce2))
* **cli:** tell a person to close the page, not the browser, to end ayme capture ([#1754](https://github.com/ayme-labs/ayme/issues/1754)) ([365cdb4](https://github.com/ayme-labs/ayme/commit/365cdb453d23047601b964a72158764906debce2))
* drop only a throwing constructor's class on a Tab's first start, and name it in a refused Swap ([#1701](https://github.com/ayme-labs/ayme/issues/1701)) ([365cdb4](https://github.com/ayme-labs/ayme/commit/365cdb453d23047601b964a72158764906debce2))
* end a Session's failure of Page Object Code with the file and line that threw ([#1691](https://github.com/ayme-labs/ayme/issues/1691)) ([365cdb4](https://github.com/ayme-labs/ayme/commit/365cdb453d23047601b964a72158764906debce2))
* find a Session from any locale, and answer when ayme open cannot write its record ([#1730](https://github.com/ayme-labs/ayme/issues/1730)) ([365cdb4](https://github.com/ayme-labs/ayme/commit/365cdb453d23047601b964a72158764906debce2))
* **inspector:** outline a focused argument field instead of hiding it ([#1661](https://github.com/ayme-labs/ayme/issues/1661)) ([365cdb4](https://github.com/ayme-labs/ayme/commit/365cdb453d23047601b964a72158764906debce2))
* list ayme's own diagnostics that leave something absent in the block a Session shows ([#1705](https://github.com/ayme-labs/ayme/issues/1705)) ([365cdb4](https://github.com/ayme-labs/ayme/commit/365cdb453d23047601b964a72158764906debce2))
* name a present or root predicate that threw, right after the Tab line ([#1688](https://github.com/ayme-labs/ayme/issues/1688)) ([365cdb4](https://github.com/ayme-labs/ayme/commit/365cdb453d23047601b964a72158764906debce2))
* name the Page Object Code that threw in ayme call, and carry the failures in --json answers ([#1703](https://github.com/ayme-labs/ayme/issues/1703)) ([365cdb4](https://github.com/ayme-labs/ayme/commit/365cdb453d23047601b964a72158764906debce2))
* read each change inside a declared element from what core says changed ([#1740](https://github.com/ayme-labs/ayme/issues/1740)) ([365cdb4](https://github.com/ayme-labs/ayme/commit/365cdb453d23047601b964a72158764906debce2))
* **recorder-window:** keep the newest step in view while you record ([#1781](https://github.com/ayme-labs/ayme/issues/1781)) ([365cdb4](https://github.com/ayme-labs/ayme/commit/365cdb453d23047601b964a72158764906debce2))
* **recorder:** drop the warnings of the recording Clear throws away ([#1750](https://github.com/ayme-labs/ayme/issues/1750)) ([365cdb4](https://github.com/ayme-labs/ayme/commit/365cdb453d23047601b964a72158764906debce2))
* **recorder:** ignore a frame's own call to the Recorder toolbar's binding ([#1767](https://github.com/ayme-labs/ayme/issues/1767)) ([365cdb4](https://github.com/ayme-labs/ayme/commit/365cdb453d23047601b964a72158764906debce2))
* **recorder:** leave every dialog on the recorded page to the person ([#1771](https://github.com/ayme-labs/ayme/issues/1771)) ([365cdb4](https://github.com/ayme-labs/ayme/commit/365cdb453d23047601b964a72158764906debce2))
* **recorder:** leave no trace of a recording in the temp folder ([#1733](https://github.com/ayme-labs/ayme/issues/1733)) ([365cdb4](https://github.com/ayme-labs/ayme/commit/365cdb453d23047601b964a72158764906debce2))
* **recorder:** start each trace fresh, so a recording saved after Clear holds nothing from before it ([#1725](https://github.com/ayme-labs/ayme/issues/1725)) ([365cdb4](https://github.com/ayme-labs/ayme/commit/365cdb453d23047601b964a72158764906debce2))
* **session:** answer when a Session's record folder can be written but not listed ([#1747](https://github.com/ayme-labs/ayme/issues/1747)) ([365cdb4](https://github.com/ayme-labs/ayme/commit/365cdb453d23047601b964a72158764906debce2))
* show a field the page marks invalid in the Page Object Tree and a Run's changes ([#1768](https://github.com/ayme-labs/ayme/issues/1768)) ([365cdb4](https://github.com/ayme-labs/ayme/commit/365cdb453d23047601b964a72158764906debce2))

## [0.4.0](https://github.com/ayme-labs/ayme/compare/cli-v0.3.4...cli-v0.4.0) (2026-12-09)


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

## [0.3.4](https://github.com/ayme-labs/ayme/compare/cli-v0.3.3...cli-v0.3.4) (2026-12-02)


### Miscellaneous Chores

* **cli:** Synchronize ayme versions

## [0.3.3](https://github.com/ayme-labs/ayme/compare/cli-v0.3.2...cli-v0.3.3) (2026-11-28)


### Bug Fixes

* **recorder:** save the recording when the terminal closes or a page calls the recorder's functions ([#1530](https://github.com/ayme-labs/ayme/issues/1530)) ([460932c](https://github.com/ayme-labs/ayme/commit/460932ca9d6a6daa501be2f4e836eaf0160e198f))

## [0.3.2](https://github.com/ayme-labs/ayme/compare/cli-v0.3.1...cli-v0.3.2) (2026-11-27)


### Bug Fixes

* **cli:** say in the README that the recorder prints warnings and goes on ([#1523](https://github.com/ayme-labs/ayme/issues/1523)) ([a4ab651](https://github.com/ayme-labs/ayme/commit/a4ab651f6839df3cfb3f2d11c16a32b659ee72e0))
* **recorder:** keep the page's open popover open on a press on the toolbar ([#1515](https://github.com/ayme-labs/ayme/issues/1515)) ([04708ab](https://github.com/ayme-labs/ayme/commit/04708ab66d0ae4051859bede8ad40fd9128301aa))
* **recorder:** keep recording when a piece of the worker's own work throws ([#1519](https://github.com/ayme-labs/ayme/issues/1519)) ([84c4b66](https://github.com/ayme-labs/ayme/commit/84c4b66e454c07df459b403902cfa79236227088))
* **recorder:** keep a recording going when a page read or a step's changes cannot be worked out ([#1520](https://github.com/ayme-labs/ayme/issues/1520)) ([e1ae18b](https://github.com/ayme-labs/ayme/commit/e1ae18b7df50981454058b5e6c4583f14cce0811))

## [0.3.1](https://github.com/ayme-labs/ayme/compare/cli-v0.3.0...cli-v0.3.1) (2026-11-27)


### Bug Fixes

* **recorder:** stop a page that wraps moved content from crashing a recording ([#1512](https://github.com/ayme-labs/ayme/issues/1512)) ([59afc29](https://github.com/ayme-labs/ayme/commit/59afc291c45e6fe0e8710a783aa22fa7e35f95bd))
* **recorder:** keep one ref per element after a second re-creation, and label by the page after ([#1513](https://github.com/ayme-labs/ayme/issues/1513)) ([c3594e9](https://github.com/ayme-labs/ayme/commit/c3594e93252e0a7e71cdae74d7b4195ae83e48ab))

## 0.3.0 (2026-11-26)


### ⚠ BREAKING CHANGES

* `ayme mcp` and the Recorder no longer read or write `.ayme/`. Move the folder to `ayme/`.

### Features

* **cli:** codegen --load-storage and --save-storage ([#1387](https://github.com/ayme-labs/ayme/issues/1387)) ([3131c15](https://github.com/ayme-labs/ayme/commit/3131c15e2811c214df98df5b902e67e3195dbccc))
* **cli:** drop codegen --headed, which is the default ([#1378](https://github.com/ayme-labs/ayme/issues/1378)) ([72c08d1](https://github.com/ayme-labs/ayme/commit/72c08d19373a4e17b8fbfb7943f49e86dcce8cab))
* **cli:** print the installed version for ayme-recorder --version ([#1376](https://github.com/ayme-labs/ayme/issues/1376)) ([5ae605c](https://github.com/ayme-labs/ayme/commit/5ae605cb90a6878ac34b4260db6aea4b43cebd22))
* keep everything ayme in an ayme/ folder, without a dot ([#1425](https://github.com/ayme-labs/ayme/issues/1425)) ([dd0c6fe](https://github.com/ayme-labs/ayme/commit/dd0c6fe3a32d3a63aaf98297a8973c30895af044))
* **recorder-window:** fold list rows of one role, and hide cursor-only changes ([#1384](https://github.com/ayme-labs/ayme/issues/1384)) ([4cb3189](https://github.com/ayme-labs/ayme/commit/4cb3189591cf9ece1f4fb49a227029cc493797b4))
* **recorder:** discard and restore a step while recording, without pausing ([#1388](https://github.com/ayme-labs/ayme/issues/1388)) ([dd17907](https://github.com/ayme-labs/ayme/commit/dd1790724373d0cd6c1d34b37bf2714b14d11d1a))
* **recorder:** rebuild the recorder on stock Playwright ([#1285](https://github.com/ayme-labs/ayme/issues/1285)) ([acaa6d1](https://github.com/ayme-labs/ayme/commit/acaa6d1f39d51686ca9269f9fd5b788b3ec5e400))
* **recorder:** stop recording screenshots into the trace ([#1379](https://github.com/ayme-labs/ayme/issues/1379)) ([69d6f6d](https://github.com/ayme-labs/ayme/commit/69d6f6d249654f41c1dd642f5aef500d5c246112))
