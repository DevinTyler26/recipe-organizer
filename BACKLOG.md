# App backlog

## Shared shopping lists stay stale while open

**Reported** — A collaborator adds an item. It appears only after leaving the list and returning.

**Test evidence** — With synthetic users and an isolated PGlite database, the owner saw the collaborator's additions on a fresh GET. This verifies persistence and readback only. Live refresh with two signed-in devices still needs testing.

**Reproduce** — Open the same list on two signed-in devices. Keep the first device on the list while the second adds an item, then adds a quantity to an existing item. Repeat with the owner and collaborator reversed, and after reconnecting.

**Done when** — Both devices show the correct totals within one refresh cycle without navigation or manual reload. Pending local changes survive and no entries are duplicated.

**Investigation** — Compare the open client's `/api/live` events, periodic shopping-list GET responses, and rendered state. Check delayed refresh scheduling and pending mutations in `components/shopping-list-context.tsx`. Test the installed app as well as a browser.

## Recipe cards overflow mobile screens

**Reported** — Recipes extend past the edge of the screen on phones.

**Reproduced** — In the local production build, the starter library measured 364 px wide at 320 px. Adding a recipe tagged Dinner, Vegetarian, Weeknight, and Make-ahead widened the page to 538 px at all four phone widths. At 390 px, the recipe actions button extended to 488 px and the shopping-list button to 484 px. The page fit at 1280 px. Check the non-wrapping tag row and the minimum widths of its parent containers.

**Reproduce** — Open the recipe library at 320, 375, 390, and 430 CSS pixels wide. Check ordinary recipes and recipes with long titles, ingredient lines, tags, and notes.

**Done when** — The page fits without sideways scrolling. Recipe text remains readable, the actions menu opens inside the viewport, and the shopping-list button is fully reachable.
