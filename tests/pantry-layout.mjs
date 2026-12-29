// Run against a local build. Session, shopping list and pantry data are fixtures.
import assert from "node:assert/strict";
import { chromium } from "playwright";

const url = process.argv[2] ?? "http://127.0.0.1:3000";
assert.equal(new URL(url).hostname, "127.0.0.1");
const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL });
try {
  const page = await browser.newPage({ serviceWorkers: "block" });
  page.setDefaultTimeout(5000);
  let signedIn = false;
  const user = { id: "owner", name: "Alex Example" };
  const list = { ownerId: user.id, ownerLabel: "Your list", isSelf: true, state: {} };
  const staple = label => ({ label, id: label, normalizedLabel: label.toLowerCase() });
  let items = ["Cayenne", "Cinnamon", "Dill", "Garlic Powder", "Olive Oil",
    "Pepper".repeat(20), ...Array.from({ length: 24 }, (_, i) => "Staple " + i)].map(staple);
  await page.route("**/api/**", async route => {
    const request = route.request();
    const { pathname, searchParams } = new URL(request.url());
    let json = {};
    if (pathname === "/api/auth/session" && signedIn) json = { user };
    if (pathname === "/api/shopping-list") json = { lists: [list] };
    if (pathname === "/api/pantry") {
      if (request.method() === "POST") {
        const item = staple(request.postDataJSON().label);
        items.push(item);
        json = { item };
      } else if (request.method() === "DELETE") {
        items = items.filter(item => item.id !== searchParams.get("id"));
      } else json = { items };
    }
    await route.fulfill({ json });
  });
  await page.goto(url + "/pantry");
  await page.getByRole("button", { name: "Sign in to use Pantry" }).waitFor();
  signedIn = true;
  await page.goto(url + "/shopping-list");
  await page.getByText("Synced", { exact: true }).first().waitFor();
  const pantry = page.getByRole("link", { name: "Pantry", exact: true });
  await pantry.click();
  await page.getByText("Cayenne", { exact: true }).waitFor();
  for (const width of [320, 375, 390, 402, 430, 1280]) {
    await page.setViewportSize({ width, height: 850 });
    assert.equal(await pantry.getAttribute("aria-current"), "page");
    assert(await page.evaluate(() => {
      const footer = document.querySelector("footer").getBoundingClientRect();
      const list = document.querySelector('ul[aria-label="Pantry staples"]');
      return document.documentElement.scrollWidth <= innerWidth &&
        list.getBoundingClientRect().bottom <= footer.top &&
        [...list.querySelectorAll("button")].every(button => button.getBoundingClientRect().right <= innerWidth);
    }), "Pantry overflow at " + width);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByLabel("Add pantry staple").fill("Ginger");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  const remove = page.getByRole("button", { name: "Remove Ginger" });
  await remove.waitFor();
  await page.getByRole("button", { name: "Refresh", exact: true }).click();
  await remove.click();
  await remove.waitFor({ state: "detached" });
  assert(!items.some(item => item.label === "Ginger"));
  await page.getByRole("link", { name: /Shopping list/ }).click();
  await page.getByRole("heading", { name: "Shopping list" }).waitFor();
  assert.equal(await page.getByText("Cayenne", { exact: true }).count(), 0);
  console.log("Pantry layout, navigation, guest state and controls passed");
} finally {
  await browser.close();
}
