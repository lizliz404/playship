/**
 * Example card-game mobile/desktop Cold-Start Critic playthrough scenario (~25s):
 * Intro -> Start -> First-Run Guide -> Guided Card Play -> 3-Card Hand Hover & Play ->
 * Lock Shatter / Next Turn -> Settings Modal inspection.
 */
export async function run(page, helpers) {
  // 1. Intro first impression (2.5s)
  await helpers.mark("01-intro");
  await helpers.wait(2500);

  // 2. Click Start ("开始游戏" / "Start") to unlock Web Audio BGM and enter Act 1
  await helpers.clickFirstVisible([
    "button.v10-cta-primary",
    'button:has-text("开始")',
    'button:has-text("Start")',
  ]);
  await helpers.wait(2600);
  await helpers.mark("02-turn1-guide");

  // 3. Play guided Turn 1 card (hover first so targeting arc + lift animation are visible)
  const guided = page.locator(".v10-card-guided.card-playable").first();
  if (await guided.isVisible().catch(() => false)) {
    await helpers.hoverThenClick(guided, 900);
    await helpers.wait(1800);
  }

  // 4. Play cards down to 3 cards in hand, then deliberately hover a card in the 3-card hand
  //    to expose any hand-curve or VFX-anchor misalignment!
  for (let i = 0; i < 4; i++) {
    const playable = page.locator(".v10-card.card-playable");
    const count = await playable.count().catch(() => 0);
    if (count === 0) break;

    if (count === 3) {
      await helpers.mark("03-three-card-hand");
      // Hover middle card of 3-card hand for 1.1s before playing
      await helpers.hoverThenClick(playable.nth(1), 1100);
      await helpers.wait(2000);
      break;
    }

    // Prefer shatter or advance synergy card if visible
    const synergy = page.locator(".v10-card-shatter.card-playable, .v10-card-advance.card-playable").first();
    if (await synergy.isVisible().catch(() => false)) {
      await helpers.hoverThenClick(synergy, 750);
    } else {
      await helpers.hoverThenClick(playable.first(), 700);
    }
    await helpers.wait(1600);
  }

  // 5. Try to shatter lock or play remaining playable card, then end turn to see enemy action / next hand
  const morePlayable = page.locator(".v10-card.card-playable");
  if ((await morePlayable.count().catch(() => 0)) > 0) {
    await helpers.hoverThenClick(morePlayable.first(), 700);
    await helpers.wait(1800);
  }

  await helpers.mark("04-after-plays");

  const endedTurn = await helpers.clickFirstVisible([
    'button:has-text("结束回合")',
    'button:has-text("End Turn")',
  ]);
  if (endedTurn) {
    await helpers.wait(2400);
    const nextHand = page.locator(".v10-card.card-playable");
    if ((await nextHand.count().catch(() => 0)) > 0) {
      await helpers.hoverThenClick(nextHand.first(), 800);
      await helpers.wait(1800);
    }
  }

  // 6. Open Settings modal and inspect
  const openedSettings = await helpers.clickFirstVisible([
    'button[aria-label*="设置"]',
    'button[aria-label*="Settings"]',
    'button[title*="设置"]',
    'button[title*="Settings"]',
  ]);
  if (openedSettings) {
    await helpers.wait(2600);
    await helpers.mark("05-settings");
    await page.keyboard.press("Escape").catch(() => {});
    await helpers.wait(1200);
  }
}
