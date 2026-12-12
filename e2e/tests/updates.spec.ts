import { expect, test } from "@playwright/test";

import { expectAccessible } from "./helpers";

test("Admin › Updates shows this version and how to set up upgrades", async ({
  page,
}) => {
  await page.goto("/admin?tab=updates");
  await expect(page.getByRole("heading", { name: "Updates" })).toBeVisible();
  const version = await page.evaluate(
    async () => (await (await fetch("/api/v1/version")).json()).version,
  );
  await expect(
    page
      .getByText("This server", { exact: true })
      .locator("xpath=following-sibling::p[1]"),
  ).toContainText(version);
  await expect(page.getByRole("button", { name: "Check now" })).toBeVisible();
  await expectAccessible(page, "updates");
});

test("Admin › System status shows every check, the worker and the database working", async ({
  page,
}) => {
  await page.goto("/admin?tab=status");
  await expect(
    page.getByRole("heading", { name: "System status" }),
  ).toBeVisible();
  const checks = page.getByRole("list", { name: "Checks" });
  await expect(
    checks
      .getByRole("listitem")
      .filter({ has: page.getByText("Database", { exact: true }) }),
  ).toContainText("OK");
  await expect(
    checks
      .getByRole("listitem")
      .filter({ has: page.getByText("Background worker", { exact: true }) }),
  ).toContainText("OK");
  await expectAccessible(page, "system status");
});
