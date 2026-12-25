# The machine

The [Formbricks eval workflow](../../../../.github/workflows/eval-formbricks.yml), started by hand on [`60b0c57`](https://github.com/ayme-labs/ayme/commit/60b0c5707479c743f4ed8d9a730618f60ab665b8), on the branch that adds the Chrome DevTools MCP arms, in [run 51844096628](https://github.com/ayme-labs/ayme/actions/runs/51844096628) on 2026-12-25: ten runs per arm in one suite. An [earlier try](https://github.com/ayme-labs/ayme/actions/runs/51842886546) stopped after four runs, when Formbricks rejected a sign-in for too many requests; its runs are not in these results. A hosted runner's timings are not comparable with a Mac's.

| OS                 | Runner image           | CPUs | Memory |
| ------------------ | ---------------------- | ---- | ------ |
| Ubuntu 26.04.1 LTS | ubuntu26 20261214.36.1 | 4    | 15 GiB |
