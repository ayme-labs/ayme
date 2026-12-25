# Formbricks eval summary, 2026-12-25

Suite `2026-12-25T20-35-04-168Z-suite-d82559`. Mission: sign-in-create-and-revise-survey. Timeout: 600 s.

Passes are out of the runs stored for the arm. Each cell is the median, then the lowest and highest in parentheses. Wall time, tokens and cost are the task turn's alone: the setup turn before it, where Claude Code starts up and loads the arm's skill, is not counted. Input and output tokens are the agent's own, without the prompt cache; all tokens add the cache's reads and writes, which Claude Code bills at a fraction and a premium of the input price.

| Arm                           | Passes   | Wall time                 | Tool calls    | Input and output tokens | All tokens                   | Cost                      |
| ----------------------------- | -------- | ------------------------- | ------------- | ----------------------- | ---------------------------- | ------------------------- |
| playwright-mcp                | 10 of 10 | 51.7 s (48.2 s to 66.9 s) | 32 (29 to 40) | 2,759 (2,566 to 3,474)  | 500,087 (408,754 to 670,080) | $0.173 ($0.146 to $0.215) |
| playwright-mcp-with-ayme      | 10 of 10 | 31.2 s (24.1 s to 41.1 s) | 8 (7 to 12)   | 1,372 (1,220 to 1,671)  | 168,897 (147,872 to 265,824) | $0.058 ($0.053 to $0.075) |
| playwright-cli                | 10 of 10 | 64.5 s (47.3 s to 73.4 s) | 15 (13 to 20) | 1,897 (1,632 to 2,500)  | 355,926 (314,636 to 505,469) | $0.096 ($0.082 to $0.130) |
| playwright-cli-with-ayme      | 10 of 10 | 33.1 s (25.9 s to 45.5 s) | 9 (7 to 11)   | 1,308 (1,245 to 1,655)  | 253,119 (201,116 to 312,567) | $0.062 ($0.055 to $0.073) |
| agent-browser                 | 10 of 10 | 66.7 s (40.5 s to 85.3 s) | 13 (12 to 17) | 1,770 (1,550 to 2,440)  | 282,207 (237,997 to 374,447) | $0.092 ($0.077 to $0.110) |
| agent-browser-with-ayme       | 10 of 10 | 30.3 s (26.4 s to 35.1 s) | 8 (6 to 11)   | 1,232 (1,107 to 1,477)  | 180,107 (140,495 to 243,316) | $0.060 ($0.046 to $0.069) |
| chrome-devtools-mcp           | 10 of 10 | 55.7 s (32.4 s to 76.7 s) | 28 (25 to 32) | 3,451 (2,916 to 3,707)  | 318,920 (249,143 to 357,087) | $0.154 ($0.141 to $0.175) |
| chrome-devtools-mcp-with-ayme | 10 of 10 | 36.4 s (29.0 s to 42.0 s) | 10 (8 to 12)  | 1,450 (1,267 to 1,655)  | 219,034 (174,825 to 264,891) | $0.067 ($0.056 to $0.075) |

## Versions a rerun must match

- Date: 2026-12-25
- Claude Code: 2.1.326
- Model: claude-sonnet-5-5 (requested sonnet, effort medium)
- @playwright/mcp 0.0.83 (playwright-mcp)
- @playwright/mcp 0.0.83 (playwright-mcp-with-ayme)
- @playwright/cli 0.1.22 (playwright-cli)
- @playwright/cli 0.1.22 (playwright-cli-with-ayme)
- agent-browser 0.41.2 (agent-browser)
- agent-browser 0.41.2 (agent-browser-with-ayme)
- chrome-devtools-mcp 1.17.0 (chrome-devtools-mcp)
- chrome-devtools-mcp 1.17.0 (chrome-devtools-mcp-with-ayme)
- Browser: 159.0.8154.58, 160.0.8195.19
- ayme commit: 7518ea873fccad40b6ce225dfc0825157d6f07b9
- Formbricks commit: 8abe0b4276d1e3aa25e40d5360ce59cd6e7a5bf2

## Notes

- 1 run(s) changed the lab app checkout while running.
