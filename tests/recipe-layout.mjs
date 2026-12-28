// With Playwright available and npm start running, run node tests/recipe-layout.mjs
// Pass a local URL as the first argument and set CHROME_CHANNEL=chrome for system Chrome.
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const { chromium } = createRequire(import.meta.url)("playwright");
const url = process.argv[2] ?? "http://127.0.0.1:3000";
const longRecipe = {
  id: "layout-test",
  title: "Slow roasted vegetable dinner with " + "squash".repeat(12),
  summary: "Prepare the vegetables ahead of time.\n".repeat(4) + "notes".repeat(16),
  tags: ["Dinner", "Vegetarian", "Weeknight", "Make-ahead", "seasonal".repeat(10)],
  ingredients: [
    "rice", "1 pound ground beef", "2 tablespoons red curry paste",
    "1 teaspoon yellow curry powder", "1 can (13.66 oz) coconut milk",
    "1 tablespoon soy sauce", "1 lime", "cilantro",
    "2 cups finely chopped fresh vegetables", "pepper".repeat(15),
  ],
};

async function checkIngredients(card, width) {
  const problems = await card.locator("li").evaluateAll((rows) => {
    const errors = [];
    const nameStart = rows[0].lastElementChild.getBoundingClientRect().left;
    for (const row of rows) {
      const [measure, name] = row.children;
      const bounds = row.getBoundingClientRect();
      const label = name.getBoundingClientRect();
      if (label.left !== nameStart || measure.getBoundingClientRect().right > label.left) {
        errors.push(row.innerText);
      }
      for (const field of [measure, name]) {
        const range = document.createRange();
        range.selectNodeContents(field);
        for (const line of range.getClientRects()) {
          if (line.right > field.getBoundingClientRect().right + 1 || line.left < bounds.left - 1 ||
              line.top < bounds.top - 1 || line.bottom > bounds.bottom + 1) {
            errors.push(field.innerText);
          }
        }
      }
      const unit = measure.lastElementChild;
      if (unit && /^(tablespoons?|teaspoons?)$/.test(unit.textContent)) {
        const range = document.createRange();
        range.selectNodeContents(unit);
        const lines = Array.from(range.getClientRects());
        if (lines.some(line => line.top !== lines[0].top)) errors.push(measure.innerText);
      }
    }
    return errors;
  });
  assert.deepEqual(problems, [], `Ingredient layout at ${width}px: ${problems.join(", ")}`);
}

async function checkBounds(locator, width) {
  const box = await locator.boundingBox();
  assert(box && box.width > 0 && box.height > 0);
  assert(box.x >= 0 && box.x + box.width <= width, JSON.stringify(box));
  assert(box.y >= 0 && box.y + box.height <= 800, JSON.stringify(box));
}

async function checkVisibleText(locator, title, width) {
  assert((await locator.innerText()).includes(title));
  await checkBounds(locator, width);
  // A fixed notification can clip text without increasing the page's scroll width.
  const fits = await locator.evaluate((element) => {
    const box = element.getBoundingClientRect();
    const range = document.createRange();
    range.selectNodeContents(element);
    const lines = Array.from(range.getClientRects());
    return lines.length > 0 && lines.every((line) =>
      line.left >= box.left - 1 && line.right <= box.right + 1 &&
      line.top >= box.top - 1 && line.bottom <= box.bottom + 1
    );
  });
  assert(fits, `Text exceeds its bounds at ${width}px: ${title}`);
}

const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL });
try {
  for (const width of [320, 375, 390, 430, 1280]) {
    for (const recipe of [null, longRecipe]) {
      const page = await browser.newPage({
        viewport: { width, height: 800 },
        serviceWorkers: "block",
      });
      if (recipe) {
        await page.addInitScript((value) => {
          localStorage.setItem("recipe-library-local", JSON.stringify([value]));
        }, recipe);
      }
      await page.goto(url);
      const cards = page.locator("article");
      const card = cards.first();
      // The starter cards can render before the saved library is hydrated.
      if (recipe) {
        await card.getByRole("heading", { name: recipe.title, exact: true }).waitFor();
      } else {
        await card.locator("h3").waitFor();
      }
      assert.equal(await cards.count(), recipe ? 1 : 3);
      await page.evaluate(() => document.fonts.ready);
      if (recipe) {
        for (const value of [recipe.title, recipe.summary, ...recipe.tags]) {
          assert((await card.textContent()).includes(value), value);
        }
        const rows = await card.locator("li").allInnerTexts();
        assert.deepEqual(rows.map((line) => line.trim().replace(/\s+/g, " ")), recipe.ingredients);
        const more = card.getByRole("button", { name: "Show more" });
        await more.waitFor();
        const directions = card.locator("p");
        const collapsedHeight = await directions.evaluate(node => node.parentElement.clientHeight);
        await more.click();
        assert.equal(await directions.innerText(), recipe.summary);
        assert(await directions.evaluate(node => node.parentElement.clientHeight) > collapsedHeight);
        await card.getByRole("button", { name: "Show less" }).click();
        assert.equal(await directions.evaluate(node => node.parentElement.clientHeight), collapsedHeight);
      }
      const overflow = await cards.evaluateAll((elements) =>
        elements.flatMap((element) =>
          [element, ...element.querySelectorAll("h3,p,li,span:not(.sr-only),button,div")]
            .filter((node) => {
              const rect = node.getBoundingClientRect();
              return rect.left < 0 || rect.right > window.innerWidth ||
                (node.clientWidth && node.scrollWidth > node.clientWidth + 1);
            })
            .map((node) => node.outerHTML.slice(0, 100))
        )
      );
      assert.deepEqual(overflow, []);
      const checkPage = async () =>
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
      await checkPage();
      const heading = card.locator("h3");
      const title = recipe?.title ?? await heading.innerText();
      await heading.evaluate((node) => node.scrollIntoView({ block: "center" }));
      await checkVisibleText(heading, title, width);
      const actions = card.getByTitle("Recipe actions");
      await actions.evaluate((node) => node.scrollIntoView({ block: "center" }));
      await actions.click();
      await checkBounds(actions, width);
      const menu = card.locator("[data-recipe-actions] > div");
      await menu.getByText("Delete").waitFor();
      await checkBounds(menu, width);
      await checkPage();
      await actions.click();
      const scale = card.getByRole("combobox", { name: "Batch size" });
      assert.equal(await scale.inputValue(), "1");
      if (recipe) {
        await checkIngredients(card, width);
        await scale.selectOption("0.5");
        await checkIngredients(card, width);
        await scale.selectOption("1.5");
        await checkIngredients(card, width);
        const vegetables = card.locator("li").filter({ hasText: "finely chopped fresh vegetables" });
        assert.equal(await vegetables.innerText(), "3 cups\nfinely chopped fresh vegetables");
        await checkPage();
      } else {
        await scale.selectOption("2");
        const other = cards.nth(1).getByRole("combobox", { name: "Batch size" });
        assert.equal(await other.inputValue(), "1");
        await scale.selectOption("1");
      }
      const send = card.getByRole("button", { name: "Send ingredients to shopping list" });
      // Let the card settle after its hover translation before measuring the button.
      await page.mouse.move(0, 0);
      await card.evaluate((node) => Promise.all(node.getAnimations().map((a) => a.finished)));
      await send.evaluate((node) => node.scrollIntoView({ block: "center" }));
      await checkBounds(send, width);
      await send.click();
      const message = page.getByText(/ingredients now live in/);
      await message.waitFor({ timeout: 3000 });
      if (recipe) {
        const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("recipe-library-local")));
        assert.deepEqual(saved[0].ingredients, recipe.ingredients);
        const list = await page.evaluate(() => JSON.parse(localStorage.getItem("recipe-organizer-shopping-list")));
        const vegetables = Object.values(list).find((item) => item.entries[0].measureText === "cup");
        assert.equal(vegetables.entries[0].amountValue, 3);
      }
      await checkVisibleText(message, title, width);
      const toast = message.locator("..");
      await checkBounds(toast, width);
      await checkBounds(toast.getByRole("button", { name: /view list/i }), width);
      await checkBounds(toast.getByRole("button", { name: "X" }), width);
      await checkPage();
      console.log(width, recipe ? "long" : "starter", "passed");
      await page.close();
    }
  }
} finally {
  await browser.close();
}
