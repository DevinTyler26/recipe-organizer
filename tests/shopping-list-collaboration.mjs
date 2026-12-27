// Run against a local production build and a disposable, initialized database.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { chromium } from "playwright";
import pg from "pg";

const { encode } = createRequire(import.meta.url)("next-auth/jwt");
const url = process.env.NEXTAUTH_URL;
const secret = process.env.AUTH_SECRET;
const database = process.env.DATABASE_URL;
assert(url && secret && database, "Set NEXTAUTH_URL, AUTH_SECRET and DATABASE_URL");
assert.equal(new URL(url).hostname, "127.0.0.1");
assert.equal(new URL(database).hostname, "127.0.0.1");

const owner = randomUUID();
const guest = randomUUID();
const email = (id) => id + "@example.test";
const db = new pg.Pool({ connectionString: database, idleTimeoutMillis: 100 });

let browser;

async function openList(id) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(6000);
  const value = await encode({ token: { sub: id, email: email(id) }, secret });
  await page.context().addCookies([{ name: "next-auth.session-token", value, url }]);
  const initialRead = page.waitForResponse(response =>
    response.url().endsWith("/api/shopping-list") && response.ok()
  );
  await page.goto(url + "/shopping-list");
  await initialRead;
  await page.getByText("Synced", { exact: true }).first().waitFor();
  if (id === guest) {
    await page.getByText("Your list", { exact: true }).first().click();
    await page.getByText("Shared list", { exact: true }).last().click();
    await page.getByText("Shared list", { exact: true }).first().waitFor();
  }
  return page;
}

async function add(page, value) {
  const input = page.getByPlaceholder("e.g. 2 cups baby spinach");
  if (!await input.isVisible()) {
    await page.getByText("+ Add ingredient", { exact: true }).click();
  }
  await input.fill(value);
  await page.getByText("Add item", { exact: true }).click();
}

async function expectTotal(page, item, cups) {
  // Allow the three-second live pulse plus time for the GET and rendering.
  await page.getByRole("button", {
    name: `Edit quantity and unit for ${item}, ${cups} cups`,
    exact: true,
  }).waitFor({ timeout: 4500 });
  assert.equal(await page.getByText(item, { exact: true }).count(), 1);
}

try {
  await db.query(
    'INSERT INTO "User" (id,email,"updatedAt") VALUES ($1,$2,now()),($3,$4,now())',
    [owner, email(owner), guest, email(guest)]
  );
  await db.query(
    `INSERT INTO "Collaboration" (id,"resourceType","resourceId","ownerId",
      "collaboratorId","invitedEmail","acceptedAt","updatedAt")
      VALUES ($1,'SHOPPING_LIST',$2,$2,$3,$4,now(),now())`,
    [randomUUID(), owner, guest, email(guest)]
  );
  browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL });
  const [a, b] = await Promise.all([openList(owner), openList(guest)]);
  const both = (item, cups) => Promise.all([a, b].map(page => expectTotal(page, item, cups)));
  for (const [writer, reader, item] of [[b, a, "Flour"], [a, b, "Milk"]]) {
    await add(writer, "2 cups " + item);
    await both(item, 2);
    await reader.locator(".shopping-item-highlight").waitFor();
    await add(writer, "3 cups " + item);
    await both(item, 5);
    await reader.locator(".shopping-quantity-highlight").waitFor();
  }

  await b.context().setOffline(true);
  await b.waitForFunction(() => !navigator.onLine);
  await add(b, "4 cups milk");
  await expectTotal(b, "Milk", 9);
  await add(a, "1 cup milk");
  await expectTotal(a, "Milk", 6);
  await b.context().setOffline(false);
  await both("Milk", 10);
  // Check again after the next pulse to catch delayed duplicate replays.
  await b.waitForResponse(response => response.url().endsWith("/api/shopping-list") && response.ok());
  await both("Milk", 10);
  const { rows } = await db.query(
    'SELECT count(*)::int AS count FROM "ShoppingListEntry" WHERE "ownerId"=$1 AND "normalizedLabel"=$2',
    [owner, "milk"]
  );
  assert.equal(rows[0].count, 4);
  console.log("Shared shopping list passed in both directions and after reconnect");
} finally {
  await browser?.close();
  await db.query('DELETE FROM "User" WHERE id IN ($1,$2)', [owner, guest]);
  await db.end();
}
