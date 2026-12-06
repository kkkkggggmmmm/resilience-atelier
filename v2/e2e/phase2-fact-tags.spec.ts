// The clinician fact tags (F01…) in a real browser: every tag is at least 44 x 44 px like the other controls, a tag
// never shrinks into the fact text beside it, and an opened fact appears below its whole row of tags instead of
// splitting the row. Checked at phone widths, where the tags used to shrink to 18px and overlap the text.
import { expect, test, type Locator, type Page } from "@playwright/test";

interface Box {
  readonly top: number;
  readonly bottom: number;
  readonly left: number;
  readonly right: number;
}

const boxOf = async (locator: Locator): Promise<Box> => {
  const box = await locator.boundingBox();
  if (box === null) {
    throw new Error("element is not rendered");
  }
  return { top: box.y, bottom: box.y + box.height, left: box.x, right: box.x + box.width };
};

const openStep = async (page: Page, step: number): Promise<void> => {
  await page
    .getByRole("navigation", { name: "学習の段階" })
    .getByRole("button", { name: new RegExp(`^${String(step)}\\.`, "u") })
    .click();
};

const expectEveryTagAtLeast44px = async (page: Page, label: string): Promise<void> => {
  const sizes = await page
    .locator("button.fact-tag--interactive")
    .evaluateAll((tags) =>
      tags.map((tag) => tag.getBoundingClientRect()).filter((rect) => rect.height > 0).map((rect) => [rect.width, rect.height]),
    );
  expect(sizes.length, label).toBeGreaterThan(0);
  for (const [width = 0, height = 0] of sizes) {
    expect(width, `${label} tag width`).toBeGreaterThanOrEqual(43.5);
    expect(height, `${label} tag height`).toBeGreaterThanOrEqual(43.5);
  }
};

for (const width of [390, 320]) {
  test(`fact tags stay 44px, clear of the text, and open below their row at ${String(width)}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto("/");
    await page.getByRole("banner").getByRole("button", { name: "医療者・支援者向け" }).click();
    await page.getByRole("region", { name: /V1 代表 10 症例/u }).getByRole("button", { name: /^C-01/u }).click();

    // Step 3: the lens card's grounded facts and the baseline card's tag rows.
    await openStep(page, 3);
    await expectEveryTagAtLeast44px(page, `${String(width)}px step 3`);
    const rows = page.locator("article.lens-card .grounded-facts li");
    const rowCount = await rows.count();
    expect(rowCount).toBeGreaterThan(0);
    for (let index = 0; index < rowCount; index += 1) {
      const row = rows.nth(index);
      const tag = await boxOf(row.locator("button.fact-tag--interactive"));
      const text = await boxOf(row.locator(":scope > span:not(.fact-tag-wrap)"));
      expect(tag.right, `${String(width)}px fact row ${String(index)}: tag overlaps its text`).toBeLessThanOrEqual(text.left);
    }

    const firstRow = rows.first();
    await firstRow.locator("button.fact-tag--interactive").click();
    const rowPopover = await boxOf(firstRow.locator(".fact-popover"));
    const rowText = await boxOf(firstRow.locator(":scope > span:not(.fact-tag-wrap)"));
    expect(rowPopover.top, "the opened fact sits below the fact text").toBeGreaterThanOrEqual(rowText.bottom - 1);

    const baselineTags = page.getByRole("region", { name: /基準軸/u }).locator(".fact-tags").first();
    await baselineTags.locator("button.fact-tag--interactive").first().click();
    const baselinePopover = await boxOf(baselineTags.locator(".fact-popover"));
    for (const tag of await baselineTags.locator("button.fact-tag--interactive").all()) {
      expect((await boxOf(tag)).bottom, "baseline tags stay above the opened fact").toBeLessThanOrEqual(baselinePopover.top + 1);
    }

    // Step 4: the conference's referenced facts.
    await openStep(page, 4);
    await expectEveryTagAtLeast44px(page, `${String(width)}px step 4`);
    const debateFacts = page.locator(".debate-turn__facts").first();
    await debateFacts.locator("button.fact-tag--interactive").first().click();
    const debatePopover = await boxOf(debateFacts.locator(".fact-popover"));
    for (const tag of await debateFacts.locator("button.fact-tag--interactive").all()) {
      expect((await boxOf(tag)).bottom, "conference tags stay above the opened fact").toBeLessThanOrEqual(debatePopover.top + 1);
    }

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, "no horizontal overflow").toBeLessThanOrEqual(0);
  });
}
