# App backlog

## Shared shopping lists stay stale while open — Resolved

**Reported** — A collaborator adds an item. It appears only after leaving the list and returning.

**Fix** — Writes now run in order without the 7–9 second delay. Open lists refresh directly on each three-second `/api/live` pulse and on reconnect. Pending edits protect only the affected list. Older responses cannot overwrite newer totals, and retrying an addition does not duplicate it.

**Verified** — Two signed-in test accounts saw new items and quantity changes in both directions within one refresh cycle. In standalone Chrome with an active service worker, the collaborator added 4 cups offline while the owner added 1 cup to the same 5-cup item. Both screens showed 10 cups after reconnecting, with no duplicate entries. New rows and changed quantities highlighted for two seconds.

**Coverage** — The installed-app test used a phone-sized Chrome window on macOS. A physical iPhone installation remains unverified.

**Reproduce** — Open the same list on two signed-in devices. Keep the first device on the list while the second adds an item, then adds a quantity to an existing item. Repeat with the owner and collaborator reversed, and after reconnecting.

**Done when** — Both devices show the correct totals within one refresh cycle without navigation or manual reload. Pending local changes survive and no entries are duplicated.

## Recipe cards overflow mobile screens — Resolved

**Reported** — Recipes extend past the edge of the screen on phones.

**Reproduced** — In the local production build, the starter library measured 364 px wide at 320 px. Adding a recipe tagged Dinner, Vegetarian, Weeknight, and Make-ahead widened the page to 538 px at all four phone widths. At 390 px, the recipe actions button extended to 488 px and the shopping-list button to 484 px. The page fit at 1280 px.

**Fix** — The library uses one column on narrow screens. Tags and long text wrap within each card, and the action buttons keep their width. Shopping-list notifications wrap their message and controls within the viewport.

**Verified** — The Playwright test in `tests/recipe-layout.mjs` passed in Chrome at 320, 375, 390, 430, and 1280 CSS pixels for both starter recipes and a recipe with long titles, tags, ingredients, and notes. The pages fit without horizontal scrolling, and the actions menu, shopping-list button, and notification controls stayed within the viewport.

**Reproduce** — Open the recipe library at 320, 375, 390, and 430 CSS pixels wide. Check ordinary recipes and recipes with long titles, ingredient lines, tags, and notes.

**Done when** — The page fits without sideways scrolling. Recipe text remains readable, the actions menu opens inside the viewport, and the shopping-list button is fully reachable.
