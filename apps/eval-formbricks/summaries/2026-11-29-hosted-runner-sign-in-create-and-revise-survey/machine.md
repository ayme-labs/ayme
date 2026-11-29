# The machine

The [Formbricks eval workflow](../../../../.github/workflows/eval-formbricks.yml), started by hand on [`22fb731`](https://github.com/ayme-labs/ayme/commit/22fb7318f1b10e15a3b755df0357ec4b05520dd7), the head of the pull request that adds the `ayme` command, in [run 46241962872](https://github.com/ayme-labs/ayme/actions/runs/46241962872) on 2026-11-29: ten runs per arm in one suite. A hosted runner's timings are not comparable with a Mac's.

| OS                 | Runner image          | CPUs | Memory |
| ------------------ | --------------------- | ---- | ------ |
| Ubuntu 26.04.1 LTS | ubuntu26 20261122.9.1 | 4    | 15 GiB |

The figures are from the run's job summary. In one `playwright-cli` run and one `playwright-mcp` run the agent saved a snapshot into the lab app's checkout; the run moved the file out and still passed. The stored runs, with their transcripts, are in the run's `eval-formbricks-results` artifact.
