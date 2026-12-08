# @ayme-dev/eslint-config

An internal building block of [ayme](https://github.com/ayme-labs/ayme): the ESLint configuration ayme's own packages share. It is under active development and is not intended for direct use.

To add ayme to an application, see [`@ayme-dev/ayme`](https://github.com/ayme-labs/ayme/tree/main/packages/ayme).

## Pruning the frozen class rules

A package that uses `frozen` from `class-rules.js` keeps its baseline in `eslint-suppressions.json` beside its `eslint.config.js`: a count of violations per file and rule, not the violations themselves. The count is a cap, so a file may still swap a recorded violation for a new one of the same rule. After you fix a recorded violation, run `pnpm exec eslint <the lint script's paths> --prune-suppressions` in that package and commit the file, because ESLint fails lint while a file has fewer violations than its count, so the counts only ever go down. Never add entries with `--suppress-all` after the first baseline, since that would let new violations in.

## License

[FSL-1.1-ALv2](https://github.com/ayme-labs/ayme/blob/main/LICENSE)
