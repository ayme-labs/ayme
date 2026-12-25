# Formbricks eval summary, 2026-12-25

Suite `2026-12-25T22-09-15-317Z-suite-6ce20c`. Mission: rename-survey-and-question. Timeout: 600 s.

Passes are out of the runs stored for the arm. Each cell is the median, then the lowest and highest in parentheses. Wall time, tokens and cost are the task turn's alone: the setup turn before it, where Claude Code starts up and loads the arm's skill, is not counted. Input and output tokens are the agent's own, without the prompt cache; all tokens add the cache's reads and writes, which Claude Code bills at a fraction and a premium of the input price.

| Arm                           | Passes   | Wall time                 | Tool calls    | Input and output tokens | All tokens                   | Cost                      |
| ----------------------------- | -------- | ------------------------- | ------------- | ----------------------- | ---------------------------- | ------------------------- |
| playwright-mcp                | 10 of 10 | 21.3 s (17.9 s to 31.5 s) | 12 (9 to 13)  | 1,292 (1,113 to 1,426)  | 123,445 (106,615 to 162,851) | $0.072 ($0.063 to $0.078) |
| playwright-mcp-with-ayme      | 10 of 10 | 16.3 s (13.2 s to 17.5 s) | 4 (4 to 5)    | 737 (660 to 872)        | 92,756 (92,366 to 116,193)   | $0.025 ($0.023 to $0.042) |
| playwright-cli                | 10 of 10 | 20.9 s (16.6 s to 25.1 s) | 4 (3 to 6)    | 700 (642 to 861)        | 105,703 (83,943 to 128,922)  | $0.042 ($0.041 to $0.048) |
| playwright-cli-with-ayme      | 10 of 10 | 17.2 s (12.0 s to 22.5 s) | 4 (4 to 5)    | 806 (704 to 917)        | 118,792 (118,275 to 142,575) | $0.030 ($0.028 to $0.033) |
| agent-browser                 | 10 of 10 | 14.6 s (10.6 s to 46.7 s) | 5 (3 to 10)   | 842 (682 to 1,600)      | 99,121 (63,000 to 198,783)   | $0.050 ($0.035 to $0.076) |
| agent-browser-with-ayme       | 10 of 10 | 17.1 s (11.4 s to 18.6 s) | 4 (4 to 6)    | 738 (674 to 940)        | 95,310 (94,167 to 134,257)   | $0.028 ($0.024 to $0.034) |
| chrome-devtools-mcp           | 10 of 10 | 30.9 s (25.8 s to 33.9 s) | 14 (13 to 18) | 1,964 (1,686 to 2,304)  | 191,832 (177,135 to 268,104) | $0.101 ($0.080 to $0.124) |
| chrome-devtools-mcp-with-ayme | 10 of 10 | 14.7 s (12.5 s to 16.5 s) | 4 (3 to 4)    | 710 (660 to 797)        | 93,970 (75,426 to 94,113)    | $0.024 ($0.023 to $0.025) |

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
- ayme commit: 60b0c5707479c743f4ed8d9a730618f60ab665b8
- Formbricks commit: 8abe0b4276d1e3aa25e40d5360ce59cd6e7a5bf2
