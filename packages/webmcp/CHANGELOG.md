# Changelog

## [0.4.0](https://github.com/ayme-labs/ayme/compare/webmcp-v0.3.4...webmcp-v0.4.0) (2026-12-09)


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

## [0.3.4](https://github.com/ayme-labs/ayme/compare/webmcp-v0.3.3...webmcp-v0.3.4) (2026-12-02)


### Miscellaneous Chores

* **webmcp:** Synchronize ayme versions

## [0.3.3](https://github.com/ayme-labs/ayme/compare/webmcp-v0.3.2...webmcp-v0.3.3) (2026-11-28)


### Miscellaneous Chores

* **webmcp:** Synchronize ayme versions

## [0.3.2](https://github.com/ayme-labs/ayme/compare/webmcp-v0.3.1...webmcp-v0.3.2) (2026-11-27)


### Miscellaneous Chores

* **webmcp:** Synchronize ayme versions

## [0.3.1](https://github.com/ayme-labs/ayme/compare/webmcp-v0.3.0...webmcp-v0.3.1) (2026-11-27)


### Miscellaneous Chores

* **webmcp:** Synchronize ayme versions

## [0.3.0](https://github.com/ayme-labs/ayme/compare/webmcp-v0.2.0...webmcp-v0.3.0) (2026-11-26)


### ⚠ BREAKING CHANGES

* a rooted Page Object Tool is called with the Page Object's id instead of the Structural Ref of its root. Before: ayme.tools.run("ListItem.archive", { ref: "e9", args }). After: ayme.tools.run("ListItem.archive", { id: "po3", args }). The screenshot Browser Tool is removed: ayme.tools.run("screenshot", ...) no longer runs.

### Features

* ayme adds Page Object Tools to the browser automation a developer already uses ([#1265](https://github.com/ayme-labs/ayme/issues/1265)) ([6b72ab4](https://github.com/ayme-labs/ayme/commit/6b72ab4ab5ed7cd2846807edfef3bafcc672e6ca))
* mark irreversible actions destructive for agents ([#1321](https://github.com/ayme-labs/ayme/issues/1321)) ([6a6b7d3](https://github.com/ayme-labs/ayme/commit/6a6b7d3971cceb1d8481a313765b8d62101a4bbe))

## [0.2.0](https://github.com/ayme-labs/ayme/compare/webmcp-v0.1.1...webmcp-v0.2.0) (2026-11-04)


### Bug Fixes

* **webmcp:** depend on upstream webmcp-types ([#1107](https://github.com/ayme-labs/ayme/issues/1107)) ([07d0026](https://github.com/ayme-labs/ayme/commit/07d00266d5ac224b9fe1ac604aca3485c6e9950a)), closes [#1103](https://github.com/ayme-labs/ayme/issues/1103)

## [0.1.1](https://github.com/ayme-labs/ayme/compare/webmcp-v0.1.0...webmcp-v0.1.1) (2026-10-30)


### Miscellaneous Chores

* request 0.1.1 to validate trusted publishing ([#1096](https://github.com/ayme-labs/ayme/issues/1096)) ([947f554](https://github.com/ayme-labs/ayme/commit/947f554464c7f0a3c1473f79991af3a830b5cc61))
* request 0.1.1 to validate trusted publishing ([#1096](https://github.com/ayme-labs/ayme/issues/1096)) ([32b57f3](https://github.com/ayme-labs/ayme/commit/32b57f31a929c00644cdb3677f2f55a283a54692))

## 0.1.0 (2026-10-30)


### Miscellaneous Chores

* **webmcp:** Synchronize ayme versions
