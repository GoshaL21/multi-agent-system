import { expect, test } from "@playwright/test";

test("submitting an empty title shows the server's error message", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Add" }).click();
  await expect(page.getByTestId("form-error")).toContainText("Title is required");
});
