# Formbricks eval summary, 2026-11-29

Suite `2026-11-29T09-00-49-255Z-suite-ee4d3f`. Mission: sign-in-create-and-revise-survey. Timeout: 600 s.

Passes are out of the runs stored for the arm. Each cell is the median, then the lowest and highest in parentheses. Wall time, tokens and cost are the task turn's alone: the setup turn before it, where Claude Code starts up and loads the arm's skill, is not counted. Input and output tokens are the agent's own, without the prompt cache; all tokens add the cache's reads and writes, which Claude Code bills at a fraction and a premium of the input price.

| Arm                      | Passes   | Wall time                 | Tool calls    | Input and output tokens | All tokens                   | Cost                      |
| ------------------------ | -------- | ------------------------- | ------------- | ----------------------- | ---------------------------- | ------------------------- |
| playwright-mcp           | 10 of 10 | 49.0 s (44.3 s to 54.2 s) | 33 (29 to 36) | 2,818 (2,480 to 3,026)  | 495,466 (306,041 to 633,399) | $0.169 ($0.148 to $0.201) |
| playwright-mcp-with-ayme | 10 of 10 | 30.1 s (28.3 s to 44.3 s) | 9 (7 to 12)   | 1,419 (1,355 to 1,672)  | 187,646 (145,395 to 245,103) | $0.060 ($0.054 to $0.085) |
| playwright-cli           | 10 of 10 | 59.3 s (48.5 s to 83.4 s) | 17 (13 to 22) | 1,977 (1,675 to 2,886)  | 390,374 (305,099 to 598,718) | $0.106 ($0.084 to $0.156) |
| playwright-cli-with-ayme | 10 of 10 | 31.5 s (27.6 s to 41.6 s) | 9 (6 to 10)   | 1,279 (1,081 to 1,389)  | 245,469 (170,223 to 269,854) | $0.060 ($0.047 to $0.065) |
| agent-browser            | 10 of 10 | 49.6 s (37.5 s to 85.6 s) | 12 (11 to 14) | 1,759 (1,543 to 1,913)  | 246,396 (210,434 to 300,406) | $0.082 ($0.069 to $0.095) |
| agent-browser-with-ayme  | 10 of 10 | 29.5 s (27.7 s to 50.3 s) | 7 (6 to 10)   | 1,228 (1,134 to 1,703)  | 160,746 (137,940 to 221,694) | $0.056 ($0.045 to $0.068) |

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

## Notes

- 2 run(s) changed the lab app checkout while running.
