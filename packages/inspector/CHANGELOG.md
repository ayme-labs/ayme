# Changelog

## [0.5.0](https://github.com/ayme-labs/ayme/compare/inspector-v0.4.0...inspector-v0.5.0) (2026-12-17)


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

## [0.4.0](https://github.com/ayme-labs/ayme/compare/inspector-v0.3.4...inspector-v0.4.0) (2026-12-09)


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

* **recorder-window:** share the Inspector's type scale, and lint class names against the design system ([#1591](https://github.com/ayme-labs/ayme/issues/1591)) ([4738141](https://github.com/ayme-labs/ayme/commit/47381416a2e16f348d23129b0c3fa49076b8c6fd))
* **recorder:** a double click reaches the page whole while its first click is sent on ([#1560](https://github.com/ayme-labs/ayme/issues/1560)) ([f0bb7e5](https://github.com/ayme-labs/ayme/commit/f0bb7e5e06a76fc4ad38016322a66ea22806124a))
* **recorder:** ayme capture records a double click as one step, even when it reaches the page slowly ([f0bb7e5](https://github.com/ayme-labs/ayme/commit/f0bb7e5e06a76fc4ad38016322a66ea22806124a))
* **recorder:** record a press let go on another element as that press ([#1559](https://github.com/ayme-labs/ayme/issues/1559)) ([f0bb7e5](https://github.com/ayme-labs/ayme/commit/f0bb7e5e06a76fc4ad38016322a66ea22806124a))
* **recorder:** tell a read before a press by time, not by message order ([#1561](https://github.com/ayme-labs/ayme/issues/1561)) ([f0bb7e5](https://github.com/ayme-labs/ayme/commit/f0bb7e5e06a76fc4ad38016322a66ea22806124a))
* **session:** a Playwright call in an action gives up after 5 seconds by default, a navigation after 60 ([#1600](https://github.com/ayme-labs/ayme/issues/1600)) ([f0bb7e5](https://github.com/ayme-labs/ayme/commit/f0bb7e5e06a76fc4ad38016322a66ea22806124a))

## [0.3.4](https://github.com/ayme-labs/ayme/compare/inspector-v0.3.3...inspector-v0.3.4) (2026-12-02)


### Bug Fixes

* **inspector:** stop rewriting tab storage on every render, and look up present paths in a set ([#1564](https://github.com/ayme-labs/ayme/issues/1564)) ([ce015a5](https://github.com/ayme-labs/ayme/commit/ce015a5bb66816471594a4aa4cefe1171765dcb1))

## [0.3.3](https://github.com/ayme-labs/ayme/compare/inspector-v0.3.2...inspector-v0.3.3) (2026-11-28)


### Miscellaneous Chores

* **inspector:** Synchronize ayme versions

## [0.3.2](https://github.com/ayme-labs/ayme/compare/inspector-v0.3.1...inspector-v0.3.2) (2026-11-27)


### Miscellaneous Chores

* **inspector:** Synchronize ayme versions

## [0.3.1](https://github.com/ayme-labs/ayme/compare/inspector-v0.3.0...inspector-v0.3.1) (2026-11-27)


### Bug Fixes

* **inspector:** carry shadcn/ui's MIT notice in the published package ([#1510](https://github.com/ayme-labs/ayme/issues/1510)) ([93719c9](https://github.com/ayme-labs/ayme/commit/93719c9cbc7753d3beb3752b6dcfd8369437b6fc))

## [0.3.0](https://github.com/ayme-labs/ayme/compare/inspector-v0.2.0...inspector-v0.3.0) (2026-11-26)


### ⚠ BREAKING CHANGES

* a rooted Page Object Tool is called with the Page Object's id instead of the Structural Ref of its root. Before: ayme.tools.run("ListItem.archive", { ref: "e9", args }). After: ayme.tools.run("ListItem.archive", { id: "po3", args }). The screenshot Browser Tool is removed: ayme.tools.run("screenshot", ...) no longer runs.

### Features

* ayme adds Page Object Tools to the browser automation a developer already uses ([#1265](https://github.com/ayme-labs/ayme/issues/1265)) ([6b72ab4](https://github.com/ayme-labs/ayme/commit/6b72ab4ab5ed7cd2846807edfef3bafcc672e6ca))
* ayme_inspect shows the Inspector inside agent apps that support MCP Apps ([#1314](https://github.com/ayme-labs/ayme/issues/1314)) ([8b27ddd](https://github.com/ayme-labs/ayme/commit/8b27ddd02278151db53ec666239f61f82a024c12))
* **ayme:** move the Page Object compiler behind a Node-only compiler entry ([#1222](https://github.com/ayme-labs/ayme/issues/1222)) ([9cacd7b](https://github.com/ayme-labs/ayme/commit/9cacd7bfe7fcd408ee6a4ed53e1c00f29234b894))
* **ayme:** one in-page module per document ([#1169](https://github.com/ayme-labs/ayme/issues/1169)) ([3b742de](https://github.com/ayme-labs/ayme/commit/3b742dec64148b2e47d067a9f9d2396671c9ee0b))
* mark irreversible actions destructive for agents ([#1321](https://github.com/ayme-labs/ayme/issues/1321)) ([6a6b7d3](https://github.com/ayme-labs/ayme/commit/6a6b7d3971cceb1d8481a313765b8d62101a4bbe))


### Bug Fixes

* **ayme:** preserve single literals in tool input schemas ([#1451](https://github.com/ayme-labs/ayme/issues/1451)) ([440cc5a](https://github.com/ayme-labs/ayme/commit/440cc5a37903d86a82e94de9afe305a7257b2745))

## [0.2.0](https://github.com/ayme-labs/ayme/compare/inspector-v0.1.1...inspector-v0.2.0) (2026-11-04)


### Features

* declare Page Object Children with [@ayme](https://github.com/ayme).child and [@ayme](https://github.com/ayme).collection ([#1136](https://github.com/ayme-labs/ayme/issues/1136)) ([6f73ff6](https://github.com/ayme-labs/ayme/commit/6f73ff6eac0c18726f42d84d94bbaae214d1f22b))
* **inspector:** make Runs targets readable ([#1143](https://github.com/ayme-labs/ayme/issues/1143)) ([5d290de](https://github.com/ayme-labs/ayme/commit/5d290ded79e3887d48dc4513e3031405b1e0132c))
* publish a Page Object Action's destructured parameter as input fields ([#1135](https://github.com/ayme-labs/ayme/issues/1135)) ([1407099](https://github.com/ayme-labs/ayme/commit/14070990c738bd9ac72f78167b24d4c1cc81ed0b))

## [0.1.1](https://github.com/ayme-labs/ayme/compare/inspector-v0.1.0...inspector-v0.1.1) (2026-10-30)


### Miscellaneous Chores

* request 0.1.1 to validate trusted publishing ([#1096](https://github.com/ayme-labs/ayme/issues/1096)) ([947f554](https://github.com/ayme-labs/ayme/commit/947f554464c7f0a3c1473f79991af3a830b5cc61))
* request 0.1.1 to validate trusted publishing ([#1096](https://github.com/ayme-labs/ayme/issues/1096)) ([32b57f3](https://github.com/ayme-labs/ayme/commit/32b57f31a929c00644cdb3677f2f55a283a54692))

## 0.1.0 (2026-10-30)


### Miscellaneous Chores

* **inspector:** Synchronize ayme versions
