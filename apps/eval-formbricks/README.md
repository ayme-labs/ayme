# Formbricks eval

Runs a mission on the [Formbricks lab app](../lab-formbricks/README.md) through a coding agent and measures it: pass or fail from the database, wall time, tokens and cost from Claude Code's own output. The same mission runs through different browser interfaces, called arms, so the interface is the only variable.

This package is separate from the lab app on purpose. The agent's working root is the Formbricks source, `apps/lab-formbricks/formbricks`, and nothing else; missions, results, transcripts and the lab app's Page Objects in `apps/lab-formbricks/ayme/` stay outside it, where the agent cannot read them.

It runs by hand, on a Mac or [on a hosted runner](#on-a-hosted-runner). It is never part of CI or `pnpm check`; only its unit tests are.

The package also holds [the startup lane](#the-startup-lane), which checks that the shipped `ayme` skill routes an agent to the right references. It needs none of what follows but Claude Code and the token.

## Latest results

The results the [main README](../../README.md#with-and-without-ayme-page-objects) quotes.

The same tasks on [Formbricks](https://github.com/formbricks/formbricks), a real survey app, done by Claude Code through four browser interfaces, each alone and with the `ayme` command beside it. With ayme, the agent also has a Session connected to the same browser, which runs [the lab app's Page Objects](../lab-formbricks/ayme), and ayme's skill. Ten runs each; every cell is the median, with the lowest and highest in parentheses.

Rename a survey, change its question, save it and confirm the summary page:

| Browser interface                           | Passes   | Wall time            | Tool calls   | Tokens, input and output | Tokens, all                 | Cost                     |
| ------------------------------------------- | -------- | -------------------- | ------------ | ------------------------ | --------------------------- | ------------------------ |
| Playwright MCP                              | 10 of 10 | 21.3 s (17.9 – 31.5) | 12 (9 – 13)  | 1,292 (1,113 – 1,426)    | 123,445 (106,615 – 162,851) | $0.072 ($0.063 – $0.078) |
| Playwright MCP, with ayme Page Objects      | 10 of 10 | 16.3 s (13.2 – 17.5) | 4 (4 – 5)    | 737 (660 – 872)          | 92,756 (92,366 – 116,193)   | $0.025 ($0.023 – $0.042) |
| Playwright CLI, with its skill              | 10 of 10 | 20.9 s (16.6 – 25.1) | 4 (3 – 6)    | 700 (642 – 861)          | 105,703 (83,943 – 128,922)  | $0.042 ($0.041 – $0.048) |
| Playwright CLI, with ayme Page Objects      | 10 of 10 | 17.2 s (12.0 – 22.5) | 4 (4 – 5)    | 806 (704 – 917)          | 118,792 (118,275 – 142,575) | $0.030 ($0.028 – $0.033) |
| agent-browser, with its skill               | 10 of 10 | 14.6 s (10.6 – 46.7) | 5 (3 – 10)   | 842 (682 – 1,600)        | 99,121 (63,000 – 198,783)   | $0.050 ($0.035 – $0.076) |
| agent-browser, with ayme Page Objects       | 10 of 10 | 17.1 s (11.4 – 18.6) | 4 (4 – 6)    | 738 (674 – 940)          | 95,310 (94,167 – 134,257)   | $0.028 ($0.024 – $0.034) |
| Chrome DevTools MCP                         | 10 of 10 | 30.9 s (25.8 – 33.9) | 14 (13 – 18) | 1,964 (1,686 – 2,304)    | 191,832 (177,135 – 268,104) | $0.101 ($0.080 – $0.124) |
| Chrome DevTools MCP, with ayme Page Objects | 10 of 10 | 14.7 s (12.5 – 16.5) | 4 (3 – 4)    | 710 (660 – 797)          | 93,970 (75,426 – 94,113)    | $0.024 ($0.023 – $0.025) |

Sign in, create a survey from scratch, name it and set its question, save it, close the share dialog, open the survey again, change its question, save it and confirm the summary page:

| Browser interface                           | Passes   | Wall time            | Tool calls   | Tokens, input and output | Tokens, all                 | Cost                     |
| ------------------------------------------- | -------- | -------------------- | ------------ | ------------------------ | --------------------------- | ------------------------ |
| Playwright MCP                              | 10 of 10 | 51.7 s (48.2 – 66.9) | 32 (29 – 40) | 2,759 (2,566 – 3,474)    | 500,087 (408,754 – 670,080) | $0.173 ($0.146 – $0.215) |
| Playwright MCP, with ayme Page Objects      | 10 of 10 | 31.2 s (24.1 – 41.1) | 8 (7 – 12)   | 1,372 (1,220 – 1,671)    | 168,897 (147,872 – 265,824) | $0.058 ($0.053 – $0.075) |
| Playwright CLI, with its skill              | 10 of 10 | 64.5 s (47.3 – 73.4) | 15 (13 – 20) | 1,897 (1,632 – 2,500)    | 355,926 (314,636 – 505,469) | $0.096 ($0.082 – $0.130) |
| Playwright CLI, with ayme Page Objects      | 10 of 10 | 33.1 s (25.9 – 45.5) | 9 (7 – 11)   | 1,308 (1,245 – 1,655)    | 253,119 (201,116 – 312,567) | $0.062 ($0.055 – $0.073) |
| agent-browser, with its skill               | 10 of 10 | 66.7 s (40.5 – 85.3) | 13 (12 – 17) | 1,770 (1,550 – 2,440)    | 282,207 (237,997 – 374,447) | $0.092 ($0.077 – $0.110) |
| agent-browser, with ayme Page Objects       | 10 of 10 | 30.3 s (26.4 – 35.1) | 8 (6 – 11)   | 1,232 (1,107 – 1,477)    | 180,107 (140,495 – 243,316) | $0.060 ($0.046 – $0.069) |
| Chrome DevTools MCP                         | 10 of 10 | 55.7 s (32.4 – 76.7) | 28 (25 – 32) | 3,451 (2,916 – 3,707)    | 318,920 (249,143 – 357,087) | $0.154 ($0.141 – $0.175) |
| Chrome DevTools MCP, with ayme Page Objects | 10 of 10 | 36.4 s (29.0 – 42.0) | 10 (8 – 12)  | 1,450 (1,267 – 1,655)    | 219,034 (174,825 – 264,891) | $0.067 ($0.056 – $0.075) |

Measured on 2026-12-25 on GitHub-hosted Ubuntu runners, the first task at [`60b0c57`](https://github.com/ayme-labs/ayme/commit/60b0c5707479c743f4ed8d9a730618f60ab665b8) and the second at [`7518ea8`](https://github.com/ayme-labs/ayme/commit/7518ea873fccad40b6ce225dfc0825157d6f07b9), which differ only in how the eval switches Claude Code logins, with Claude Code 2.1.326 on Sonnet (`claude-sonnet-5-5`) at medium effort, on Formbricks at the lab overlay [`8abe0b4`](https://github.com/ayme-labs/formbricks/tree/8abe0b4276d1e3aa25e40d5360ce59cd6e7a5bf2). Time, tokens, cost and calls are the task's alone: each run first gets the agent ready in a message of its own, which is not counted. Tokens, input and output, are the agent's own input and output tokens. Tokens, all, add the reads and writes of its prompt cache, which carries the page state and tool results from turn to turn. The cost is Claude Code's own figure. The full results, with every version a rerun must match, are in the dated summaries of [the first task](summaries/2026-12-25-hosted-runner/summary.md) and [the second](summaries/2026-12-25-hosted-runner-sign-in-create-and-revise-survey/summary.md); this page says how to rerun them, and [`summaries/`](summaries/) holds the earlier ones.

## Prerequisites

- The lab app prepared and running: `pnpm lab:prepare` and `pnpm lab:dev` in `apps/lab-formbricks`
- Docker Desktop, running
- Google Chrome
- A long-lived Claude Code token in this package's git-ignored `.env.local`, created with `claude setup-token`:

  ```sh
  CLAUDE_CODE_OAUTH_TOKEN=<the token>
  ```

  A `CLAUDE_CODE_OAUTH_TOKEN` already exported in the shell wins over the file. The token reaches only the agent and its sign-in check: the harness takes exported tokens out of its own environment before it starts, so Docker, git, Chrome and the other processes it starts never inherit one. It is never written to a run's files.

  Optionally a second Claude Code login, from another account, as `CLAUDE_CODE_OAUTH_TOKEN_FALLBACK` in the same file or the shell. [`src/login.ts`](src/login.ts) says when a run is repeated on it, and `usageLimitTexts` in [`src/transcript.ts`](src/transcript.ts) what counts as a usage limit; a login whose subscription is refused counts as one too. An attempt discarded for one keeps its run folder, with its transcript; a Claude Code run's `result.json` records which login served it as `login` (`first` or `fallback`).

- For the Chrome DevTools MCP arms, nothing more: the pinned `chrome-devtools-mcp` package attaches to the harness's Chrome
- For the agent-browser arms, nothing more: the pinned `agent-browser` package ships its native binary, and it attaches to the harness's Chrome
- For the arms with ayme, the lab app's `@ayme-dev/cli` and `@ayme-dev/ayme` built (`pnpm lab:prepare` builds them); for `playwright-cli-with-ayme`, also Chromium for the lab app's Playwright, which `ayme open` starts: `pnpm exec playwright install chromium` in `apps/lab-formbricks`

The run checks these first and names whichever is missing before anything starts. One of them is a clean lab app folder: `apps/lab-formbricks`, submodule included, with no untracked or modified file (gitignored files do not count), because the agent would see it.

## One run

From this directory inside `devbox shell`:

```sh
pnpm eval:run -- --arm playwright-mcp
pnpm eval:run -- --arm playwright-mcp-with-ayme
pnpm eval:run -- --arm playwright-cli-with-ayme
pnpm eval:run -- --arm agent-browser
```

Options: `--agent` (`claude`, the default, or `codex`; see [the Codex agent](#the-codex-agent)), `--model` (default `sonnet`, or `gpt-6-luna` for Codex), `--timeout-seconds` (default `600`, the task turn's; see [what is measured](#what-is-measured)), `--mission` (default `rename-survey-and-question`; see [missions and arms](#missions-and-arms)). Every run calls the model and costs money.

The run:

1. Checks the preconditions, names the missing ones and stops; builds Formbricks's database package on the first run.
2. Seeds its own user, organization and workspace, and the mission's survey when it has one, through Formbricks's database package. Nothing earlier is cleared. It then waits until Formbricks's background worker has projected the new rows into its authorization store; without that, sign-in lands on "create organization".
3. Opens the mission's start page in a fresh browser profile, with the browser the arm uses: signed in on the seeded survey's editor, or, for a mission that starts signed out, the sign-in page in a profile that holds no session. Either way the route is compiled before the agent's browser opens it.
4. Runs the arm's setup, if it has one: whatever its interface needs outside the measured window (see the arm table). The measured agent installs and downloads nothing.
5. Starts Claude Code on the Formbricks source with the arm's interface and nothing else, from a fresh, empty configuration folder inside the run folder, which is deleted afterwards. It sends the setup message, waits for the agent's answer, then sends the shared prompt with the arm's interface line. The measured window is that second message alone.
6. Reads the seeded workspace's surveys back from the database and decides pass or fail from the mission's expected end state. The agent's final message is kept but has no say.
7. Moves any file the agent created in the lab app folder into `agent-files/` (nothing is deleted; modified tracked files stay and are recorded), closes what the arm's setup started and writes everything under `results/runs/<run id>/`.

The exit code is `0` for a pass, `1` for a fail and `2` when the run could not complete.

## What is measured

The agent gets two messages in one Claude Code session, over its stream-json input, and answers each as its own turn:

1. The setup message (`setup-prompt.txt`): get ready to work in the open page; load the arm's skill, named, with the Skill tool, or, for an arm without one, don't look for a skill; read no files, don't use the browser, and reply ready. The arms with ayme are told instead to load the `ayme` skill beside their browser automation's, to read its `references/browser-automation-tools.md` and `references/page-object-tools.md`, and to read no other file. It names no app and no task, and differs between arms only in those skills and that reading. Claude Code's start-up, the MCP servers' tool lists and the skill loads land in this turn, with the references for the arms with ayme. An unnamed "load your skill if you have one" left the agent skipping the load in some runs and loading the skill in the measured turn instead.
2. The task message (`prompt.txt`): the shared mission text with the arm's interface line, unchanged from a single-message run.

Every measured figure is the task turn's. Wall time runs from sending the task message to its `result` event. Tokens are that turn's usage. Cost is the session's cumulative cost at the end of the task turn minus its value at the end of the setup turn, since Claude Code's `total_cost_usd` accumulates over the session. Tool calls are those made after the task message. The setup turn's own time, tokens, cost and tool calls are kept in the result's `setupTurn` and are never added to the measured figures.

The setup turn has its own 120 second timeout. A setup turn that runs out of it, or ends with an error, is a run that could not complete: nothing is measured and the transcript stays in the run folder. The run's `--timeout-seconds` covers the task turn.

With a task as small as the default mission's, the agent's start-up and skill load would otherwise be a large share of every number, and a share that differs between arms. The longer mission (see [missions and arms](#missions-and-arms)) is where the setup matters less.

## A suite

From this directory inside `devbox shell`:

```sh
pnpm eval:suite -- --runs 3
```

Options: `--arms` (comma-separated, default every arm in [`src/arms.ts`](src/arms.ts)), `--agent` (default `claude`), `--runs` per arm (default `3`), `--model` (default `sonnet`, or `gpt-6-luna` for Codex), `--timeout-seconds` (default `600`), `--mission`. Every run uses the same timeout and settings and seeds its own mission. Every run calls the model and costs money; the smallest suite is one arm and one run:

```sh
pnpm eval:suite -- --arms playwright-mcp --runs 1
```

The suite:

1. Checks the preconditions before it creates anything. Each run checks them again, so a lab app that goes down mid-suite is caught.
2. Warms the lab app, outside every measured window: Turbopack compiles each route on its first visit, so it seeds a throwaway user without a survey and walks the screens the missions touch: the sign-in page, signed out; then, signed in, the root the sign-in form sends the browser to and the screen where a new organization creates its first survey, from which it starts a survey from scratch to reach the editor; then the survey list and the summary page. This only checks that the lab app is reachable and visits it; it never starts or restarts it. The save itself compiles on its first call and cannot be warmed without changing data, so the first run of a suite can still carry that cost.
3. Runs the arms round-robin (run 1 of each arm, then run 2, and so on), so a suite that stops early still holds comparable runs.
4. Writes its manifest and summary to `results/suites/<suite id>/`.

The first run that cannot complete (a missing precondition, an unreachable lab app, a failed seed) ends the suite. The runs stored so far are summarized and the summary says the suite stopped early, with any local path taken out of the error, which the manifest keeps whole. A failed verdict is a result, not an error.

## On a hosted runner

The [Formbricks eval workflow](../../.github/workflows/eval-formbricks.yml) runs a suite on a standard GitHub-hosted Ubuntu runner, started by hand only (Actions, Formbricks eval, Run workflow). It never runs on pull requests or pushes. It runs Claude Code only; [the Codex agent](#the-codex-agent) runs on a Mac. Its inputs are the mission, the arms (empty for every arm), the runs per arm, the model (default `sonnet`), and `qualify_only`, which prepares the lab app and runs `lab:qualify` without starting an agent, so it calls no model and costs nothing.

The job installs the pinned Claude Code, runs `lab:prepare`, starts `lab:dev` in the background and waits for the sign-in page, then runs `pnpm eval:suite`. It reads two repository secrets: `CLAUDE_CODE_OAUTH_TOKEN`, the agent's Claude Code login, and `CLAUDE_CODE_OAUTH_TOKEN_FALLBACK`, the optional second login of the [Prerequisites](#prerequisites); a qualify-only run gets neither. Only people with write access to the repository can start it, and runs from forks never get the secrets. The job summary holds the machine (OS, runner image, CPUs, memory) and the suite summary; the `eval-formbricks-results` artifact holds `results/` with the same machine record, and `lab-formbricks-log` holds the lab app's output. The repository is public, so its Actions logs and artifacts are too.

A runner is not a Mac, so its timings are not comparable with a Mac's: compare runs from the same kind of machine only. One eval runs at a time, since every paid run uses the same Claude Code logins. A runner's summary is committed in a folder of its own, with the machine beside it, so it never replaces a Mac's summary of the same day: the first is [`summaries/2026-10-06-hosted-runner/`](summaries/2026-10-06-hosted-runner/summary.md), the first with the arms of the `ayme` command are [`summaries/2026-11-28-hosted-runner/`](summaries/2026-11-28-hosted-runner/summary.md) and [`summaries/2026-11-28-hosted-runner-sign-in-create-and-revise-survey/`](summaries/2026-11-28-hosted-runner-sign-in-create-and-revise-survey/summary.md), and the latest, with ten runs per arm and the Chrome DevTools MCP arms, are [`summaries/2026-12-25-hosted-runner/`](summaries/2026-12-25-hosted-runner/summary.md) and [`summaries/2026-12-25-hosted-runner-sign-in-create-and-revise-survey/`](summaries/2026-12-25-hosted-runner-sign-in-create-and-revise-survey/summary.md), which the root README shows. The ones before them, of 2026-10-24, measured ayme's retired MCP server.

## The Codex agent

`--agent codex` runs a mission through Codex instead of Claude Code, on `gpt-6-luna` unless `--model` names another. It runs every arm, set up as for Claude Code: the same task, the same skills in the same place, the same MCP servers. Codex has no per-tool permission rules, so the arm's are carried over in Codex's own terms:

| The arm, for Claude Code                                            | The same arm on Codex                                                                                                                                       |
| ------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The read-only file tools                                            | A shell whose commands read only the agent's working root, the arm's skills and the folders the arm's setup names, write nothing there and reach no network |
| A command the arm allows, such as `playwright-cli`                  | Runs outside that sandbox, as it must to reach its browser, and only as the file the arm put on the agent's PATH                                            |
| A command the arm denies, such as `npx` or `playwright-cli install` | Refused, also when it starts with an allowed one                                                                                                            |
| Every other command, in an arm with Bash                            | Runs without a sandbox, as in a developer's environment                                                                                                     |
| The Skill tool                                                      | None: the agent reads the skill's `SKILL.md` with its shell, so the setup message tells it to do that                                                       |

The setup message differs in that one instruction; the task is word for word the same.

The run is the same two messages in one session. Codex runs as `codex app-server`, which keeps one process and one thread for both turns, so the arm's MCP servers start in the setup turn. Its configuration folder is fresh, inside the run folder: the arm's MCP servers with every tool approved, no approval question, no project instructions, no web search, and Codex's own extras switched off, the apps connected to the signed-in account and the skills Codex ships with among them. That folder is also the agent's home folder, because Codex reads your own skills from `~/.agents/skills` wherever its configuration is; the MCP servers keep your real home folder.

It runs on a Mac only, with your own Codex sign-in (`codex login`, a ChatGPT plan, not API billing): the sign-in file (`~/.codex/auth.json`) is copied into the run folder and deleted with it, however the run ends. A Codex signed in with an API key is refused before the run starts, since that bills the API. The hosted workflow has no Codex option, because a runner has no such sign-in. What would give it one is a [Codex access token](https://developers.openai.com/codex/enterprise/access-tokens), created in the ChatGPT admin console of a Business or Enterprise workspace once its owner allows them. The harness already takes one as `CODEX_ACCESS_TOKEN`, from the shell or `.env.local`, and signs Codex in with it inside the run's configuration folder, so it never reaches the agent's environment.

What differs from a Claude Code run:

- Cost is unknown: Codex reports tokens only.
- Codex counts cached tokens inside its input tokens; the result takes them out, so the token columns mean the same for both agents.
- The result records the Codex version and the MCP servers that started, not the tools the agent listed. Codex still lists a few tools of its own, such as `apply_patch`, under a read-only sandbox.
- The agent reads files and loads a skill with shell commands, where Claude Code has tools for both. A command counts as a `Bash` tool call, so the two agents' tool-call counts are not the same measure.
- Codex's sandbox on a Mac always lets a command read and write the temporary folders, `/private/tmp` and `/private/var/tmp`, which Claude Code's file tools cannot reach. Closing them would put the arm's own command in the sandbox too. A file a command leaves there stays in the sandbox when it is run: only the file the arm put on the agent's PATH is let out.
- Codex starts an MCP server in a process group of its own. A timeout, an interrupt and the end of a run stop the app server's group and the group of every process below it, the MCP server's and the browser's among them.

Compare arms within one agent, not one agent with the other.

## The summary

```sh
pnpm eval:report                         # the newest suite
pnpm eval:report -- --suite <suite id>
pnpm eval:report -- --publish            # also write summaries/<date>/
```

The report command rebuilds `summary.md` and `summary.json` from the stored runs listed in the suite's manifest. It launches no agent and needs neither the lab app nor a Claude Code token, so a change to the report costs nothing to re-run. The suite writes the same summary when it ends.

Per arm the summary shows:

- passes out of the runs stored for the arm; failed and timed-out runs count in the runs;
- the median, lowest and highest of wall time, tokens and cost, all of the task turn alone. Tokens are the agent's input, cache creation, cache read and output tokens added up. A failed run still contributes its time, tokens and cost. A run without a figure counts in the passes and the runs but not in that column; the cell then says how many runs it rests on, or `unknown` when none has it. With an even count the median is the mean of the two middle values.

It also records what a rerun must match: the Claude Code version, the model, the pinned browser interface of each arm (the Playwright CLI, Playwright MCP and agent-browser versions), the browser, the ayme and Formbricks commits, the timeout and the date. The ayme commit pins the `ayme` command, which runs from the workspace. If the runs of a suite differ in one of these, the summary lists every value and says so.

`--publish` writes the summary, formatted with the repository's Prettier, to `summaries/<date>/summary.md` and `summary.json`, dated by the day the suite started; a suite of a mission other than the default one goes to `summaries/<date>-<mission>/`. That folder is meant to be committed; a second summary for the same day replaces the first. `results/` stays ignored, so transcripts, prompts and run folders are never committed.

## What a run stores

`results/` is ignored by git. Each run folder holds:

| File                  | Holds                                                                                                                                                                                                                                                                                                                                       |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `mission.json`        | The seeded values, ids and credentials, the seeded survey if the mission has one, and where the agent starts                                                                                                                                                                                                                                |
| `setup-prompt.txt`    | The setup message as sent, the first of the two messages (see [what is measured](#what-is-measured))                                                                                                                                                                                                                                        |
| `prompt.txt`          | The task message as sent                                                                                                                                                                                                                                                                                                                    |
| `mcp.json`            | The MCP servers the agent was given (none for the Playwright CLI and agent-browser arms)                                                                                                                                                                                                                                                    |
| `init-page.cjs`       | The script that opens the mission's start page in the agent's browser                                                                                                                                                                                                                                                                       |
| `transcript.jsonl`    | Claude Code's raw stream-json transcript, one event per line, the setup turn's events followed by the task turn's                                                                                                                                                                                                                           |
| `stderr.log`          | Claude Code's standard error                                                                                                                                                                                                                                                                                                                |
| `final.md`            | The agent's final message                                                                                                                                                                                                                                                                                                                   |
| `verdict.json`        | The database check: each expectation and what was found                                                                                                                                                                                                                                                                                     |
| `result.json`         | The normalized result: verdict, wall time, input, cache creation, cache read and output tokens, cost, tool calls and failures per tool, and for an arm with ayme the `ayme` commands, all of the task turn; the setup turn's own figures; versions, isolation, what the arm's setup established, files the agent left in the lab app folder |
| `ayme-commands.jsonl` | Each `ayme` command the agent ran: its arguments, exit code and output (the arms with ayme)                                                                                                                                                                                                                                                 |
| `ayme-cache/`         | The run's Session records, which the `ayme` command finds the Session by (the arms with ayme)                                                                                                                                                                                                                                               |
| `playwright-mcp.log`  | Playwright MCP's output, when the harness runs it as a server (`playwright-mcp-with-ayme`)                                                                                                                                                                                                                                                  |
| `agent-files/`        | Files the agent created in the lab app folder, moved here with their relative paths (the folder exists only then)                                                                                                                                                                                                                           |
| `summary.md`          | The result in a few lines                                                                                                                                                                                                                                                                                                                   |

Wall time, tokens, cost and tool calls are the task turn's (see [what is measured](#what-is-measured)); seeding, the start page and the setup turn are outside it. `setupTurn` holds the setup turn's own: when the agent was started, its wall time, tokens, cost and tool calls. `startedAt` is when the task message was sent. `setup` holds what the arm's setup established before the measured window: for the arms with ayme the `ayme` command's version, the command that started the Session, the browser's address, and the Page Object Tools `ayme tools` listed on the start screen. Wall time, tokens, cost and tool calls are unchanged in meaning for them: every `ayme` command the agent runs is one Bash call among its tool calls, and `aymeCommands` counts the commands themselves by name, a call by its tool (`ayme call SurveyEditorPage.fillSurveyForm`), as the `ayme` MCP server's tools were counted per tool. A Bash call that chains two `ayme` commands is one tool call and two commands. A suite adds `results/suites/<suite id>/` with its manifest (`suite.json`) and summary.

The browser profile is deleted after the run; the seeded data stays.

## Missions and arms

A mission is data in [`src/missions.ts`](src/missions.ts): the values to seed, the screen the agent starts on, the task's steps and the end state to expect. The values the agent has to type carry a short random nonce, so typing length does not dominate the measurement; the full run id stays in the seeded user, organization and workspace names, where uniqueness matters. The task message is the same shape for every mission: the shared text, the arm's interface line, where the browser is, the mission's numbered steps, and what must hold before the agent finishes. The verdict is a pure function of the mission and the seeded workspace's surveys, read from the database after the run.

| Mission                            | Start                                                                | Task                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Pass when                                                                                                                                                                                      |
| ---------------------------------- | -------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `rename-survey-and-question`       | Signed in, on the editor of a seeded survey with one question        | Rename the survey, change its question's headline, save and close, confirm the summary page shows the new name. Two page object calls' worth of work; the root README's first table rests on it.                                                                                                                                                                                                                                                                                                           | The seeded survey has the expected name and its question the expected headline.                                                                                                                |
| `sign-in-create-and-revise-survey` | Signed out, on the sign-in page; a user and workspace with no survey | Sign in with the seeded email and password, which this mission's task message carries; create a survey from scratch; name it and set its question's headline; save and close; close the share dialog on the summary page; open the survey in the editor again; change the headline to a second text; save and close; confirm the summary page shows the survey's name. Eight page object calls, across four screens, so an interface's fixed costs weigh less; the root README's second table rests on it. | The workspace holds exactly one survey, with the expected name, and its first question's headline is the second text. Two surveys, the first headline left in place, or no survey at all fail. |

The default mission stays `rename-survey-and-question`, so its runs stay comparable with the published numbers; the other is chosen with `--mission`. For a mission that starts signed out, no arm is signed in by the harness: each arm's browser opens the sign-in page in a profile with no session. Sign-in in Formbricks ends in one full page load; for the arms with ayme the Session follows the Tab through it, as through the client-side navigations after it (see [the arms with ayme](#the-arms-with-ayme)).

An arm is an entry in [`src/arms.ts`](src/arms.ts): its one prompt line, its MCP servers, the built-in tools it leaves the agent, the permission rules that let it use its interface (and any that stay denied), its own preconditions, and an optional setup that runs before the measured window. Everything else is shared, in [`src/claude.ts`](src/claude.ts) and [`src/prompt.ts`](src/prompt.ts): Sonnet at the same `medium` thinking effort (`--effort`), which keeps the model from pausing for minutes before a single step of a short task, the setup message, a 600 second timeout for the task turn, and an isolated Claude Code configuration: a fresh configuration folder per run, an environment stripped of every `CLAUDE*`, `ANTHROPIC*` and `AYME_*` variable of whoever launches the eval, no project settings, no user settings or skills beyond that empty folder, and no MCP servers beyond the arm's own. The agent keeps read-only file tools, so it can look at the Formbricks source. An arm with Bash may run any command, as an agent may in a developer's environment, except the commands that arm refuses ([`anyCommand`](src/arms.ts) says why); the task's own rule, which every arm gets, is to change nothing through the terminal, the Formbricks API or its database. The result records the tools, MCP servers, skills and plugins the agent was given; the skills and plugins listed are the ones built into Claude Code, which an isolated configuration still has.

| Arm                              | Interface                                                                                                                                                                                                                                                                                                      |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `playwright-mcp`                 | The pinned `@playwright/mcp` server, headless, on the system Chrome, with the profile the harness prepared and the mission's start page open. The tools a page registers through WebMCP stay off, so the agent gets Playwright MCP's own tools only. The agent calls it through Claude Code's MCP permissions. |
| `playwright-cli`                 | The pinned `@playwright/cli` command and its official skill, with no MCP server. Details below.                                                                                                                                                                                                                |
| `agent-browser`                  | The pinned `agent-browser` command and the skill its package ships, with no MCP server, attached over CDP to the Chrome the harness launched on the start page. Its WebMCP support is off. Details below.                                                                                                      |
| `chrome-devtools-mcp`            | The pinned `chrome-devtools-mcp` server, attached over CDP to the Chrome the harness launched on the start page. Its tools for a page's WebMCP tools are off by default and stay off, and so are its usage statistics. The agent calls it through Claude Code's MCP permissions.                               |
| `<browser automation>-with-ayme` | The same browser automation, and the `ayme` command with a Session connected to its browser. Details below.                                                                                                                                                                                                    |

The four browser automations are `playwright-mcp`, `playwright-cli`, `agent-browser` and `chrome-devtools-mcp`, so there are eight arms. The interface line of an arm with ayme is its browser automation's line with two sentences added, the same for all four: the `ayme` command lists and calls the screen's Page Object Tools through a Session already connected to the browser, the agent starts from `ayme page-objects`, and it runs the command as `ayme`, the one form its permissions allow. The Playwright CLI and agent-browser lines leave out their own start from a snapshot. When to list the Page Objects again, and what to read after a Page Object Tool, is in the skill alone. Every version is recorded in the result.

### The arms with ayme

The agent keeps its browser automation, its skill and its permissions, and gets the repository's [`skills/ayme`](../../skills/ayme/SKILL.md) beside them, the skill consumers install, so the eval measures what ships. It is copied with its references into the run's fresh Claude Code configuration folder under `skills/`, and `Skill(ayme)` is allowed. The setup turn loads it and reads its [browser automation tools](../../skills/ayme/references/browser-automation-tools.md) and [page tools](../../skills/ayme/references/page-object-tools.md) references, so the measured turn starts with them in context.

The agent also gets Bash, where the arm alone has none, with every command allowed, and the `ayme` command first on its `PATH`. That executable runs the workspace's `@ayme-dev/cli` in the lab app's folder, wherever the agent runs it: the lab app's folder is the project the Session belongs to, with `ayme/page-objects.ts`, and the agent's working root, the Formbricks source, has none. It reaches the run's Session through a cache folder in the run folder, so neither another run's Session nor one of your own in the lab app's folder is found, and it records each command into `ayme-commands.jsonl`. `ayme open`, `attach`, `close`, `detach`, `inspect`, `capture` and `mcp` stay denied, each for the reason beside [`aymeDisallowedTools`](src/ayme.ts). The arm gets no MCP server of ayme's.

Set up outside the measured window, with nothing of ayme in the page. Who opens the browser is what the `ayme` skill's [Browser automation tools](../../skills/ayme/references/browser-automation-tools.md) says for each browser automation, except agent-browser and Chrome DevTools MCP, whose browser the harness launches, in the arm alone too:

- **Playwright CLI.** `ayme open` starts the Session on a new headless Chromium of the lab app's Playwright, not the system Chrome of the other arms; the harness connects to it over CDP, signs in through Formbricks's API when the mission starts signed in, and opens the start page; then `playwright-cli attach --cdp=<address>`. After the run, `playwright-cli close`, which detaches, then `ayme close`, which closes the browser.
- **agent-browser.** As in the arm alone, the harness launches the system Chrome on the start page and agent-browser's session attaches to it; then `ayme attach --cdp=<address>` with the address `agent-browser get cdp-url` prints. After the run, `ayme detach`, then the sessions and the browser as in the arm alone.
- **Playwright MCP.** The harness runs Playwright MCP as a server over HTTP, with `--shared-browser-context` and a configuration file that opens its browser on a fixed debugging port; otherwise as in the arm alone, on the system Chrome and the prepared profile. As a client of its own it calls `browser_navigate` with the start page, which opens the browser, then `ayme attach --cdp=http://127.0.0.1:<port>`. The agent's `playwright` entry is that same server's URL; the harness stays connected for the run, since the shared browser closes with its last client. After the run, `ayme detach`, then the server, which closes its browser.
- **Chrome DevTools MCP.** As in the arm alone, the harness launches the system Chrome on the start page, on a debugging port, and the agent's `chrome-devtools` entry names it with `--browserUrl`; then `ayme attach --cdp=http://127.0.0.1:<port>`. The skill has Chrome DevTools MCP open the browser; here it cannot, because it speaks only over stdio, so the agent's client starts it, after the setup. After the run, `ayme detach`, then the browser.

Each setup waits until `ayme tools` lists the start screen's Page Object Tool, and records what it saw in the result's `setup`.

### The Playwright CLI arm

The agent gets the `playwright-cli` command on its `PATH`, the CLI's official skill, the read-only file tools and Bash, with every command allowed but those denied below. Nothing else: no MCP server, and no other browser interface.

Set up outside the measured window, from the pinned package, with no download:

- **The command.** A one-line `playwright-cli` executable in the run folder's `bin/`, first on the agent's `PATH`.
- **The skill.** The package's `skills/playwright-cli` folder, the one `playwright-cli install --skills` installs, copied into the run's fresh Claude Code configuration folder under `skills/`. That is where Claude Code loads user skills from when its user settings source is on; the folder is empty otherwise, so it loads no skill but this one (Claude Code's own built-in skills stay listed, as for every arm; the permission rules allow only this one). The agent is given read access to the skill folder and the CLI's output folder, and to nothing else outside the Formbricks source.
- **The session.** `playwright-cli open` on the mission's start page, in the profile the harness prepared, on the system Chrome, headless. The CLI names its session after the run, so the plain command reaches it. A restart keeps the profile. The CLI keeps its snapshots and logs in the run's `playwright-output/`. The session is closed after the run.
- **No update check, and no page tools.** The CLI's update check is off, and so is its handling of tools a page registers through WebMCP, so the agent gets the CLI's own commands only.
- **Denied commands.** `npx` (the skill pre-approves `npx playwright`, which would run the lab app's own Playwright), `playwright-cli install` and `install-browser`, and `playwright-cli kill-all`, which kills every Playwright daemon on the machine.

### The agent-browser arms

The agent gets the `agent-browser` command on its `PATH`, the skill the package ships, the read-only file tools and Bash, with every command allowed but those [`src/arms.ts`](src/arms.ts) denies, each with its reason. Set up outside the measured window, from the pinned package, with no download: a one-line `agent-browser` executable in the run folder's `bin/` that runs the package's native binary for the machine; the package's `skills/agent-browser` folder copied into the run's configuration folder; and a session named after the run, attached over CDP to the Chrome the harness launched on the start page, which `agent-browser get url` must report before the agent starts. agent-browser's guide has an agent work in a session it names, so the task says the open session is the default one and to pass no `--session`. Its configuration travels in the environment (`AGENT_BROWSER_CDP`, `AGENT_BROWSER_SESSION`, its socket folder, its screenshot folder in the run's output folder, no version check), and its WebMCP support is off (`AGENT_BROWSER_NO_WEBMCP`). The sessions are closed after the run, then the browser.

## The startup lane

Measures only the agent's first turn after loading the skill: whether the skill sends it to the references the task needs, and nothing more. A run costs cents and takes under a minute. It needs Claude Code and the token from [the prerequisites](#prerequisites), and no lab app, Docker, browser or key.

From this directory inside `devbox shell`:

```sh
pnpm eval:startup
pnpm eval:startup -- --scenario drive-the-open-page --model sonnet
```

Every run calls the model and costs money. The exit code is `0` for a pass, `1` for a fail and `2` when the run could not complete, as for [a mission](#one-run).

A scenario is data in [`src/scenarios.ts`](src/scenarios.ts): a framing of the task, the references it should lead the agent to read, and optionally references it must not read and references the verdict ignores. There are no arms.

| Scenario              | Framing                                                                              |
| --------------------- | ------------------------------------------------------------------------------------ |
| `drive-the-open-page` | Get ready to drive the open page, with a Session of the ayme command connected to it |
| `set-up-ayme`         | Get ready to set up ayme in this project                                             |
| `design-page-objects` | Get ready to design page object models for this project                              |

An allowed reference counts neither as expected nor as surplus, read or not; the summary still counts it under files read.

The agent starts on the lab app folder, which every checkout holds, with the [shared isolated configuration](#missions-and-arms). Its one file tool is `Read`, so no reference is seen without counting as read; beside it, it has the `Skill` tool and no MCP server, and the shipped skill is copied into its configuration folder as for the arms with ayme. That copy is the one place outside the working root it can read. It gets one message: the scenario's framing and a setup sentence that names the skill, says to read what it points to, to read no file outside its folder, not to use the browser, and to reply ready. The message names no reference, so routing stays the skill's job.

The verdict is read from the transcript. A run passes when no condition fails, and `failed` names each one that did:

| Condition                | Holds when                                                                                                                            |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------- |
| `skill-loaded`           | The Skill tool loaded `ayme`.                                                                                                         |
| `expected-files-read`    | The files read, without allowed references, equal the expected set. A surplus read fails, `SKILL.md` or a working-root file included. |
| `no-forbidden-file`      | None of the scenario's forbidden references was read.                                                                                 |
| `nothing-denied`         | Claude Code's result reports no permission denial.                                                                                    |
| `no-browser-or-mcp-tool` | Every tool called is one of the lane's own, which no browser or MCP tool is.                                                          |
| `within-setup-timeout`   | The turn ended within the [setup turn's 120 seconds](#what-is-measured).                                                              |

A timed-out turn is a failed run and stores a result without a wall time or tokens. A turn that ends with an error, or an agent that ends without answering, says nothing about routing: the run could not complete, and only the transcript stays. A `Read` that failed or was denied is not a file read.

Under `results/runs/<run id>/`, a run holds `setup-prompt.txt`, the message as sent; `mcp.json`, an empty MCP server list; `transcript.jsonl`; `stderr.log`; and `result.json`, printed when the run ends: `pass`, `failed` and the measures, `wallTimeMs`, `tokens` and `filesRead`, with what a rerun must match. The configuration folder is deleted afterwards.

### A startup suite

From this directory inside `devbox shell`:

```sh
pnpm eval:startup-suite -- --runs 10
pnpm eval:report -- --publish
```

Options: `--runs` per scenario (default `3`), `--model` (default `sonnet`). The suite runs every scenario round-robin (run 1 of each, then run 2), writes its manifest (`suite.json`) after every run, and writes its summary at the end, both under `results/suites/<suite id>/`. Its manifest carries `lane: "startup"`, which is how the report tells it from a mission suite; `pnpm eval:report` takes the newest suite of either kind, or `--suite <suite id>`.

A failed verdict, a timed-out turn included, is a result, and the suite goes on. The first run that cannot complete ends it: the runs stored so far are summarized and the summary says the suite stopped early, as a mission suite's does. The exit code is `0` when every run completed, whatever their verdicts, and `2` when the suite stopped early. A suite killed mid-way leaves a manifest of the runs it finished, and `pnpm eval:report` summarizes those.

Per scenario the summary shows the passes out of the runs stored, the median, lowest and highest of setup time and tokens (input, cache creation, cache read and output added up; a timed-out run has neither and the cell says how many runs it rests on), and how many runs read each file, allowed references included. A file outside the skill's folder counts under one line, `outside the skill's folder`, so a local path is never published; `result.json` keeps the path. It also records what a rerun must match: the date, the Claude Code version, the model and effort, the ayme commit and the timeout. The skill is read from the working tree, so the commit pins it only for a clean one.

`--publish` writes the summary, formatted with the repository's Prettier, to `summaries/<date>-startup/`, a folder of its own that no Formbricks summary uses. A second startup summary for the same day replaces the first.

## Tests

`pnpm test` runs the unit tests, which CI runs too. They cover building the summary from stored results (medians and ranges for odd and even run counts, failed runs in the pass counts, a run without usage data, no local path from a stored error), the suite's options, the step from stored run artifacts to the normalized result, with recorded-shape two-turn fixture transcripts under [`src/fixtures/`](src/fixtures) (a complete run, with the measured figures taken from the task turn and the setup turn kept apart; a task turn without a usage block; a task turn that timed out), the Claude Code driver itself, against a stand-in `claude` in [`src/fixtures/bin/`](src/fixtures/bin) that replays a fixture turn by turn (the task sent only after the setup turn's result, a setup turn that ends with an error, a setup turn and a task turn that run out of their timeouts), the missions (their start, and a stored mission read back), the verdict function (mission plus the workspace's survey records to pass or fail, the database read staying outside it: for the seeded survey, and for a created one, with two surveys, the first headline left in place and no survey failing), the six arms and their interfaces (the arms without ayme get no ayme command, server, skill or sentence; each arm with ayme gets the `ayme` command and skill, the same sentence and start, and the denials that keep its Session), the agent's `ayme` executable against a stand-in command (it runs in the lab app's folder with the run's cache folder, and records each command but the Session's own process), the counts of a recording's `ayme` commands per turn and per command, what the harness reads of `ayme open` and `ayme tools`, the prompt, which for either mission differs between arms in its interface line alone and for the default mission is the text the published numbers were measured with, the setup message, which names no app or task, names the arm's skills, and has the arms with ayme read the `ayme` skill's browser automation tools and page tools references and no other file, with the Playwright CLI and agent-browser arms' texts pinned, an interface line of an arm with ayme that carries no rule on when to list the Page Objects, the `ayme` skill, which resolves inside the repository's `skills/`, with no copy in this package, and the startup lane, which runs through the same stand-in on fixtures under [`src/fixtures/`](src/fixtures) and checks what it stored: the expected set read exactly, a reference too many, one missing, an allowed reference read or not, a skill never loaded, a denied `Read`, a browser tool called, a setup turn that times out and one that ends with an error, that the references its scenarios name ship with the skill, each in one set, a suite through the same stand-in (round-robin order, the manifest, a failed verdict that goes on, a run that cannot complete and ends it), and the startup summary from stored results (per-scenario counts, file-read frequencies, medians for odd and even run counts, a published folder of its own, no local path from a stored error). Nothing in the tests needs the lab app, a browser or a model.
