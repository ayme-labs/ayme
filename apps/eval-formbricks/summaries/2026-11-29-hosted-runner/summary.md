# Formbricks eval summary, 2026-11-29

Suite `2026-11-29T08-24-01-409Z-suite-d9dccf`. Mission: rename-survey-and-question. Timeout: 600 s.

Passes are out of the runs stored for the arm. Each cell is the median, then the lowest and highest in parentheses. Wall time, tokens and cost are the task turn's alone: the setup turn before it, where Claude Code starts up and loads the arm's skill, is not counted. Input and output tokens are the agent's own, without the prompt cache; all tokens add the cache's reads and writes, which Claude Code bills at a fraction and a premium of the input price.

| Arm                      | Passes   | Wall time                 | Tool calls   | Input and output tokens | All tokens                   | Cost                      |
| ------------------------ | -------- | ------------------------- | ------------ | ----------------------- | ---------------------------- | ------------------------- |
| playwright-mcp           | 10 of 10 | 21.7 s (16.4 s to 33.7 s) | 11 (9 to 13) | 1,271 (1,163 to 2,001)  | 143,469 (116,868 to 184,600) | $0.073 ($0.065 to $0.112) |
| playwright-mcp-with-ayme | 10 of 10 | 13.9 s (11.6 s to 17.8 s) | 4 (3 to 6)   | 783 (670 to 1,043)      | 91,355 (73,034 to 130,173)   | $0.025 ($0.023 to $0.037) |
| playwright-cli           | 10 of 10 | 16.6 s (14.0 s to 18.7 s) | 4 (3 to 6)   | 740 (674 to 853)        | 107,761 (84,235 to 150,347)  | $0.044 ($0.041 to $0.051) |
| playwright-cli-with-ayme | 10 of 10 | 16.0 s (13.6 s to 19.6 s) | 4 (4 to 6)   | 822 (791 to 1,054)      | 117,221 (116,617 to 164,902) | $0.031 ($0.029 to $0.038) |
| agent-browser            | 10 of 10 | 13.3 s (9.4 s to 16.4 s)  | 4 (3 to 7)   | 827 (620 to 1,106)      | 81,745 (62,905 to 151,962)   | $0.039 ($0.034 to $0.061) |
| agent-browser-with-ayme  | 10 of 10 | 13.1 s (11.9 s to 14.6 s) | 4 (3 to 4)   | 747 (668 to 799)        | 93,335 (74,572 to 101,031)   | $0.027 ($0.025 to $0.035) |

## Versions a rerun must match

- Date: 2026-11-29
- Claude Code: 2.1.326
- Model: claude-sonnet-5-5 (requested sonnet, effort medium)
- @playwright/mcp 0.0.83 (playwright-mcp)
- @playwright/mcp 0.0.83 (playwright-mcp-with-ayme)
- @playwright/cli 0.1.22 (playwright-cli)
- @playwright/cli 0.1.22 (playwright-cli-with-ayme)
- agent-browser 0.41.2 (agent-browser)
- agent-browser 0.41.2 (agent-browser-with-ayme)
- Browser: 158.0.8127.36, 156.0.8078.4
- ayme commit: 22fb7318f1b10e15a3b755df0357ec4b05520dd7
- Formbricks commit: 8abe0b4276d1e3aa25e40d5360ce59cd6e7a5bf2
