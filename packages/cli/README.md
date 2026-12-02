# @ayme-dev/cli

`ayme` is the command of `@ayme-dev/cli`. With **ayme inspect**, your coding agent calls your project's Page Object Tools beside the browser automation it already uses. With **ayme capture**, you click through a flow in your app and your coding agent turns the recording into Playwright page objects and a test.

```sh
npm install -D @ayme-dev/cli "@playwright/test@>=1.62 <1.66"
npx playwright install chromium
```

[Connect an agent](https://ayme-labs.github.io/ayme/docs/guides/connect-an-agent.html) sets up ayme inspect, and the [ayme capture guide](https://ayme-labs.github.io/ayme/docs/guides/recorder.html) covers recording and how it compares with Playwright MCP. `npx ayme --help` lists every command. The [ayme docs](https://ayme-labs.github.io/ayme/docs/) cover the rest, and the source and issues are on [GitHub](https://github.com/ayme-labs/ayme).
