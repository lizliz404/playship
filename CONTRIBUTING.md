# Contributing to `playship`

Thank you for helping make multi-platform HTML5 / Three.js / Canvas game shipping fast, deterministic, and agent-native.

## Principles

1. **Zero runtime dependencies** in `bin/`, `packages/`, and `platforms/` adapters — rely on native Node.js ESM, TypeScript type-stripping, and Web/sandbox APIs.
2. **Symmetric 4-platform kits**: every platform adapter under `platforms/<name>/` should expose `verify`, `sync [--check]`, `pack`, and a dry-run-by-default publish/upload path requiring explicit creator confirmation (`--confirm` or `--confirm-preview`).
3. **Zero-leak hygiene**: never commit personal filesystem paths, private domains, credentials, tokens, or `node_modules/`.
4. **Tests before PRs**: every mechanical gate and runtime primitive ships with a focused `node:test` test.

## Local Workflow

```bash
# One-command full verification (all tests + zero-leak hygiene gate)
npm run verify

# Or run tests / hygiene individually
npm test
npm run verify:hygiene

# Inspect any local games workspace
node bin/playship.mjs status --dir ../my-games
```

## Pull Request Checklist

- [ ] `npm run verify` passes with zero failures or leaks.
- [ ] No hardcoded workspace paths or external credentials introduced.
- [ ] New platform rules include both a failing and passing fixture test.
