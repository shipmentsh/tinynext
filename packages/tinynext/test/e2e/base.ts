import { test as base, expect } from "@playwright/test";
import type { Page } from "@playwright/test";

export { expect };

/** Fails a test on anything the page logs as an error. */
export const test = base.extend<{ dev: boolean; errors: string[] }>({
  dev: async ({}, use, info) => use(!!info.project.metadata.dev),
  errors: [
    async ({ page }, use) => {
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      page.on("console", (message) => {
        if (message.type() === "error" && !/status of 404/.test(message.text()))
          errors.push(message.text());
        if (/hydrat|mismatch/i.test(message.text())) errors.push(message.text());
      });
      await use(errors);
      expect(errors).toEqual([]);
    },
    { auto: true },
  ],
});

/** Counts the elements hydration adds or removes. It should be none. */
export async function watchElements(page: Page) {
  await page.addInitScript(() => {
    let count = 0;
    addEventListener("DOMContentLoaded", () => {
      new MutationObserver((records) => {
        for (const { addedNodes, removedNodes } of records)
          for (const node of [...addedNodes, ...removedNodes])
            if (node.nodeType === 1 && document.body.contains(node.parentNode)) count++;
      }).observe(document.body, { childList: true, subtree: true });
    });
    Object.assign(window, { changedElements: () => count });
  });
  return () =>
    page.evaluate(() => (window as unknown as { changedElements(): number }).changedElements());
}
