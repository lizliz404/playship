# Studio WeChat Kit

Single source of truth for the studio's **WeChat Mini-Game only** runtime primitives and mechanical gates. No Douyin/Alipay abstraction, no framework, no secrets in this repository.

## Commands

```bash
node platforms/wechat/wx.mjs verify <game-dir|dist-dir>
node platforms/wechat/wx.mjs sync <game-dir>
node platforms/wechat/wx.mjs sync <game-dir> --check
node platforms/wechat/wx.mjs upload <game-dir|dist-dir> --dry-run --preview
node platforms/wechat/wx.mjs pack <game-dir|dist-dir> --out-dir <dir>
```

Use `node wx.mjs <verify|sync|upload|pack> --help` for exact flags.

## Contract

- `runtime/` is the only shared runtime source. It is ES2019-safe, dependency-free, DOM/BOM-free, and capped at 550 total TypeScript lines.
- Games never edit vendored copies. Run `wx.mjs sync <game-dir>` after changing central runtime; CI/review runs `wx.mjs sync <game-dir> --check`.
- `verify` is read-only. It checks runtime purity, forbidden asset formats, package sizes, deprecated `wx.getSystemInfoSync`, CN string leaks, config schema, share-card aspect, privacy declarations, dist hygiene, and runtime hash drift.
- `upload` only wraps `miniprogram-ci`; it reads `WX_APPID`, `WX_PRIVATE_KEY` / `WX_PRIVATE_KEY_PATH`, `WX_VERSION`, and `WX_DESC` from environment variables or `--env-file` / `WX_ENV_FILE` (falling back to `~/.agents/secrets/wechat-minigame-<slug>.env`), redacts secrets, and never uploads unless `--preview` or `--upload` is explicitly passed without `--dry-run`.
- `pack` writes `submission-pack.json` and `submission-pack.md`; it does not submit review or touch the WeChat backend.

## Game config (`wechat.config.json`)

Minimal shape:

```json
{
  "slug": "my-game",
  "title": "我的小游戏",
  "cnRequiredTitle": "我的小游戏",
  "cnForbiddenStrings": ["My Game"],
  "compileType": "game",
  "orientation": "portrait",
  "shareCard": "assets/share-5x4.png",
  "studioBudgetKb": 3584,
  "usesFriendData": true,
  "offlineOnly": false
}
```

`compileType` defaults to `game` (the canonical WeChat Mini-Game target); legacy `minigame` projects can pass `--compile-type minigame`.
