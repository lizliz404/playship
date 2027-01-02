# Cross-Device Input & UX Standard

Status: portable Playship standard.

This standard applies to every HTML5 / Three.js / Canvas web and mini-game built with **playship**. It is not a visual skin guide; it is the contract for how players control the game, understand the next action, and feel immediate response on every supported device.

## 1. Non-negotiable principles

1. **Opposite-hand actions.** Movement lives on one hand; frequent actions live on the other hand or on the pointing device.
2. **Simultaneous dual keyboard families.** WASD players and Arrow-key players are both first-class. Do not force a settings-menu migration before play.
3. **The pointing device is a world-intent device.** In top-down/diorama games, click/tap means “go there / inspect that / act on that”, not merely an invisible action button.
4. **Never require fragile hardware gestures.** No required middle click, no required right click, no required circular/path drag without click fallback.
5. **Input must feel immediate.** The first visible motion/feedback caused by input appears within one rendered frame at target refresh whenever technically possible.
6. **HUD follows the player, not the build target.** Labels change with the last intentional input device and active keyboard family.
7. **The world teaches.** The next action must be inferable in about 2 seconds through object emphasis, motion, sound, iconography, or concise diegetic labeling—not a wall of tutorial text.
8. **Sim purity is preserved.** Input adapters may create intents; they must not duplicate game laws or bypass simulation provenance.

## 2. Canonical bindings

### 2.1 Keyboard families

| Action class | WASD family | Arrow-key family | Notes |
|---|---|---|---|
| Movement | `W/A/S/D` | `ArrowUp/Down/Left/Right` | Both active simultaneously. |
| Primary / interact / confirm | `J` and/or Space | `Z` and/or Space | Game-specific primary action may choose one dominant key, but both families need equivalent coverage. |
| Secondary / pulse / nudge | `K` | `X` | Never middle-click-only. |
| Tertiary / utility / rewind / lamp | `L` | `C` | May be contextual. |
| Alternate/less frequent utility | `U`, `I`, `O` | `V`, `B`, `N` | Use sparingly; do not overload first-minute teaching. |
| Pause/back | `Esc` / `P` | `Esc` / `P` | Pause must not depend on pointer. |
| Confirm in menus | Space / Enter | Space / Enter | Matches web-game platform guidance. |

Rules:

- `Q/E/F` may survive as undocumented legacy aliases during migration, but must not be the only bindings and must never be the only visible hints.
- Bind by `KeyboardEvent.code`; render labels separately. Do not confuse physical key position with localized character output.
- Multiple simultaneous bindings are allowed only when they map to the same semantic action and cannot produce conflicting effects.
- When gameplay keys are active, prevent default browser behavior for all Arrow keys, Space, Tab if used, and game-owned letter keys that otherwise trigger browser/platform behavior.

### 2.2 Pointer and touch classes

| Device class | Required capabilities | Forbidden requirements |
|---|---|---|
| Keyboard-only desktop | Full game completion, menu navigation, all core actions, readable keycap HUD | Pointer-only interactions, path-only drags |
| Laptop trackpad | Single click/tap primary action; click-to-move/interact where movement exists; keyboard fallback; large click targets | Middle click, required right-click, precision circular dragging while keys are held |
| Desktop mouse + keyboard hybrid | Smart pointer aim, click world intent, pointer/keyboard handoff, no stale cursor ownership | Pointer Lock traps in top-down or diorama puzzle play; shooter crosshair relics |
| Mobile/touch | Direct floating stick or tap-world controls; primary targets ≥48 CSS px; safe-area/capsule avoidance | Tiny buttons, delayed/smoothed stick response, portrait/landscape layouts that collapse into each other |

## 3. Device-mode state machine

```mermaid
stateDiagram-v2
    [*] --> Unknown
    Unknown --> KeyboardWASD: keydown W/A/S/D or J/K/L
    Unknown --> KeyboardArrows: keydown Arrow* or Z/X/C
    Unknown --> PointerFine: pointerdown/move with pointerType mouse/pen
    Unknown --> Touch: pointerdown pointerType touch or wx touch event
    Unknown --> Gamepad: gamepadconnected or meaningful pad input

    KeyboardWASD --> KeyboardArrows: Arrow* or Z/X/C becomes dominant
    KeyboardArrows --> KeyboardWASD: WASD or J/K/L becomes dominant
    KeyboardWASD --> HybridPointer: click or deliberate pointer movement >12px
    KeyboardArrows --> HybridPointer: click or deliberate pointer movement >12px
    PointerFine --> HybridPointer: movement keys used while pointer remains active
    HybridPointer --> KeyboardWASD: sustained WASD-only input >1.5s and no pointer motion
    HybridPointer --> KeyboardArrows: sustained Arrow-only input >1.5s and no pointer motion
    HybridPointer --> PointerFine: pointer-only input >1.5s

    Touch --> PointerFine: fine-pointer click/move without touch for >2s
    PointerFine --> Touch: touchstart / coarse pointerdown
    KeyboardWASD --> Touch: touchstart / coarse pointerdown
    KeyboardArrows --> Touch: touchstart / coarse pointerdown
    Gamepad --> Touch: touchstart
    Gamepad --> KeyboardWASD: WASD/JKL input
    Gamepad --> KeyboardArrows: Arrow/ZXC input
    Any --> Gamepad: meaningful pad input
```

Implementation notes:

- `(pointer: coarse)` may seed the initial guess, but must never be the final device truth.
- Mouse and trackpad cannot be reliably distinguished in browsers. Treat both as `PointerFine`/`HybridPointer` and apply trackpad-safe design to all fine pointers.
- A mouse movement smaller than the noise threshold must not steal HUD/control ownership from keyboard play.
- Keyboard movement must invalidate stale pointer aim after a short handoff window unless the player is actively using hybrid control.
- HUD may show composite hints in hybrid mode, but the primary verb must remain readable: e.g. `Click / J / Z — interact`, not cryptic symbols.

## 4. Four-device × genre matrix

Legend: **Primary** means the action the game teaches first. Pointer click actions are world-intent actions. Keyboard alternatives must invoke the same sim intents.

| Device | Top-Down Exploration / Puzzle | Action-Puzzle / Tactical | Direct-Manipulation Diorama |
|---|---|---|---|
| **Keyboard-only WASD** | Move WASD. `J`/Space primary contextual interact/push/pull/rotate. `K` secondary pulse/tap. `L` utility/lamp. `U` alternate utility if needed. Menus fully keyboard navigable. | Move WASD. Space/Shift dash/roll. `J` primary ability. `K` secondary nudge. `L` rewind/utility. Object focus cycling via Tab; Enter activates focused object. | Focus/cycle interactive objects with WASD directional navigation or Tab. `J`/Space activates focused object. `K` contextual secondary. `L` inspect/focus hint. |
| **Keyboard-only arrows** | Move arrows. `Z`/Space primary. `X` secondary. `C` utility. Prevent Arrow scroll. | Move arrows. Space/Shift dash/roll. `Z` primary. `X` secondary. `C` utility. Prevent Arrow scroll. | Directional focus navigation with arrows. `Z`/Space activate focused object, `X` contextual secondary, `C` inspect/focus hint. |
| **Laptop trackpad** | Single click floor = move there; single click object = path/step toward it and interact when in range; click HUD/object uses same contextual primary. No required right click or circular precision motion. | Single click floor = move there using existing navigation/flow logic; click object = approach/engage contextually. No MMB; RMB only optional shortcut. | Single click performs one discrete step; click-and-drag remains expressive but optional. Single click picks/uses/offers according to context, or stages a clear two-step target prompt. |
| **Desktop mouse + keyboard hybrid** | Keyboard moves; deliberate mouse movement/click aims or clicks world intent. Stale cursor must not override movement facing. Cursor semantic: default/move/interact/blocked. No pointer-lock trap. | Keyboard moves; pointer aim is allowed only after deliberate pointer activity. Click floor/object as above. Use contextual cursor/object highlight instead of a shooter crosshair. | Direct manipulation is primary. Hover/proximity clearly changes object material/outline/label/cursor. Keyboard movement/keys can take over focus without being trapped by stale hover. |
| **Mobile touch portrait/landscape** | Floating movement stick in lower thumb zone, direct response, output reaches 1.0. Tap object/world for contextual act where readable; right-side buttons ≥48 px. Portrait one-hand: keep primary inside bottom 65% and away from unsafe edges. | Landscape two-hand floating sticks where genre requires, plus tap-world alternatives for puzzle interactions. Buttons ≥48 px and away from safe areas. | Tap object = focused action; drag remains optional enhanced control. Large world hit proxies and tactile feedback. |

## 5. Kinesthetic tuning targets

These are studio targets, not unalterable universal constants. Deviations need a measured reason in the repo evidence notes.

| Dimension | Target |
|---|---|
| Input-to-first-visible-response | ≤1 rendered frame at target refresh (16.7 ms at 60 Hz) for movement start/stop, primary action feedback, and touch-stick motion. |
| Input buffering | 100–120 ms for discrete actions that are expected to become valid imminently. |
| Movement acceleration | ≥90% of target velocity within 80–120 ms for top-down puzzle movement; stop within 40–80 ms unless genre intentionally uses inertia. |
| Touch stick curve | No cross-frame EMA in command path. Normalize deadzone out, reach magnitude 1.0 at 85–100% of rim. A tiny one-frame visual smoothing may affect only the knob, never the movement intent. |
| Top-down walk speed | Roughly 0.22–0.30 room-widths/sec. Validate by playtest, not numerology. |
| Camera ownership | Exactly one smoothing owner. Either sim/controller emits final camera or renderer smooths it—not both. Camera must settle fast enough that normal movement does not feel rubber-banded. |
| Camera lookahead | Small and directionally meaningful; never strong enough to make the avatar feel late. Deadzone and exponential chase must not silently stack. |
| Corner/wall forgiveness | Corner assist remains active during ordinary wall/prop brushes. Pushable objects may create intentional resistance only after explicit alignment/commitment, not merely because the player grazed them. |
| Bump/push commitment | Incidental contact should slide/assist. If contact push remains, alignment threshold and hold time must be explicit and small; do not disable all corner forgiveness during the stall. |
| Frame budget | 60 FPS target. Total frame budget 16.7 ms; game logic + render submission should leave headroom for browser compositing/mobile GPUs. Lighting shadows must use the smallest pass count that preserves the art target; treat 16 passes per shadow-casting light as a regression unless measured and justified. |
| Touch targets | Interactive controls ≥48 CSS px; primary mobile controls ideally 56–64 px. Use `safe-area-inset-*`; in WeChat use measured capsule bounds plus at least 8 px clearance. |
| First-goal clarity | Player can infer the next physical action within ~2 seconds of entering a scene. Use object pulse/proximity/short diegetic labels/audio-visual feedback. |

## 6. Adaptive HUD rules

1. HUD derives labels from the active semantic action map, not hardcoded strings.
2. Keycap text must be real text available in bundled fonts or a guaranteed system fallback. Never render blank boxes, `-`, or untestable Unicode as the only explanation.
3. `Space` should be rendered as `Space`/`空格` or a tested platform keycap glyph with fallback text, not only `␣`.
4. Coarse-pointer mode must replace keyboard hints with touch verbs (`Tap`, `Hold`, `Drag`, `Stick`) rather than hiding all guidance.
5. In hybrid mode prefer concise dual hints: `Click / J` or `Click / Z` depending on keyboard family. Never stack five bindings on one action.
6. Cursor semantics must be visible: normal, move-target, interactable, blocked, drag. A crosshair is allowed only in genuine precision-shooter contexts.
7. Menus and HUD are navigable by keyboard and touch; pointer hover must not be the only discovery mechanism.

## 7. Anti-pattern ban list → mechanical CI gates

| Banned pattern | Mechanical gate |
|---|---|
| `Q/E/F` as sole or primary visible action hints while WASD is movement | Static input-map contract test parses key bindings and HUD label source; fails if Q/E/F is the only binding or only rendered hint for core actions. |
| Middle click required for any core action | Repo scan fails on `button === 1`, `button == 1`, `auxclick`, or `MMB` mappings unless explicitly whitelisted as optional shortcut. |
| Right click required for core progress | Input contract test requires every RMB action to have keyboard/touch/single-click equivalent. |
| Arrow-key page scroll | Static test verifies all Arrow keys and Space used by gameplay call `preventDefault()` when game input is active. |
| Cryptic/missing HUD glyphs | HUD snapshot/unit test rejects empty labels, `-`, and unsupported glyph-only keycaps for primary actions; font subset test includes every rendered glyph or uses plain text. |
| Circular/path drag with no single-click fallback | Interaction contract test proves each drag-driven sim intent can also be emitted by click/tap/keyboard with identical provenance. |
| Double camera smoothing | Architecture test allows only one camera-smoothing owner flag/path per repo; if controller deadzone+lookahead exists, renderer exponential camera chase must be disabled or vice versa. |
| Shooter crosshair in non-shooter puzzle mode | CSS/DOM scan fails `.cross`, `cursor: crosshair`, or hidden cursor + reticle in puzzle/topdown interaction modes unless genre exception file exists. |
| Pointer Lock trap in top-down/diorama puzzle | Static scan fails unconditional `requestPointerLock` in topdown/direct-manipulation modes; permitted only for explicit first-person/look modes. |
| Touch stick output below full magnitude due to curve cap | Unit test drives normalized rim input and requires command magnitude ≈1.0; test also proves no multi-frame EMA in command path. |
| Touch targets below 48 px | CSS/static contract test parses gameplay control sizes; runtime smoke checks bounding boxes where practical. |
| WeChat capsule overlap | Layout test uses measured `wx.getMenuButtonBoundingClientRect()` fixture and asserts controls stay outside bounds+8 px. |
| Device-blind hardcoded HUD | Snapshot/contract test simulates WASD key, Arrow key, pointer, touch, gamepad and expects distinct correct labels. |
| Frame-pacing regression from lighting/render passes | Budget script records pass counts/render config; values above budget fail unless a measured exception note is checked in. Bundle/size gates remain repo-specific. |

## 8. Adoption checklist for every game repo

1. Add failing contract/unit tests for the input map, HUD mode, banned patterns, and click/keyboard fallback.
2. Implement semantic input actions at the adapter boundary; do not scatter raw key strings through game logic.
3. Tune movement, camera (single smoothing owner), and touch stick feel (normalized rim magnitude `1.0`, zero command-path EMA).
4. Upgrade HUD labels and diegetic affordances so they react live to the active device mode.
5. Add CI gates and run the repo's full verification pipeline (`verify:all`).
6. Capture before/after evidence (commands, screenshots or Cold-Start Critic clips for mobile + desktop, and bundle/perf numbers).
