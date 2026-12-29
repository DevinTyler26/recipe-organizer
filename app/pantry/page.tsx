"use client";

import { signIn, useSession } from "next-auth/react";
import { useCallback, useState, type FormEvent } from "react";
import { AppNav } from "@/components/app-nav";
import { useShoppingList } from "@/components/shopping-list-context";
import { useToast } from "@/components/toast-provider";

export default function PantryPage() {
  const { status } = useSession();
  const isAuthenticated = status === "authenticated";
  const { pantryItems, isPantrySyncing, addPantryItem, removePantryItem, refreshPantry } =
    useShoppingList();
  const { showToast } = useToast();
  const [pantryDraft, setPantryDraft] = useState("");
  const [pantryError, setPantryError] = useState<string | null>(null);
  const [isPantrySaving, setIsPantrySaving] = useState(false);
  const [removingPantryId, setRemovingPantryId] = useState<string | null>(null);

  const handlePantrySubmit = useCallback(
    async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      const trimmed = pantryDraft.trim();
      if (!trimmed) {
        setPantryError("Enter a pantry staple");
        return;
      }
      setIsPantrySaving(true);
      try {
        await addPantryItem({ label: trimmed });
        setPantryDraft("");
        setPantryError(null);
        showToast("Saved to pantry.");
      } catch (error) {
        const message =
          error instanceof Error
            ? error.message
            : "Unable to save pantry item.";
        setPantryError(message);
      } finally {
        setIsPantrySaving(false);
      }
    },
    [addPantryItem, pantryDraft, showToast]
  );

  const handlePantryRemove = useCallback(
    async (itemId: string, label: string) => {
      setRemovingPantryId(itemId);
      try {
        await removePantryItem(itemId);
        showToast(`${label} removed from pantry.`);
      } catch (error) {
        showToast(
          error instanceof Error
            ? error.message
            : "Unable to remove pantry item.",
          "error"
        );
      } finally {
        setRemovingPantryId(null);
      }
    },
    [removePantryItem, showToast]
  );

  const handleRefreshPantry = useCallback(async () => {
    if (!isAuthenticated) {
      return;
    }
    try {
      await refreshPantry();
      showToast("Pantry updated.");
    } catch (error) {
      showToast(
        error instanceof Error
          ? error.message
          : "Unable to refresh pantry right now.",
        "error"
      );
    }
  }, [isAuthenticated, refreshPantry, showToast]);

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 via-sky-50 to-white px-3 pb-6 text-slate-900 sm:px-4">
      <main className="mx-auto max-w-5xl space-y-3 pt-2 sm:pt-4">
        <AppNav className="!p-3" />
        <section className="mx-auto max-w-2xl rounded-3xl border border-slate-100 bg-white p-4 shadow-lg shadow-slate-200/50 sm:p-6">
          <div className="flex items-center justify-between gap-2">
            <h1 className="text-2xl font-semibold">Pantry</h1>
            {isAuthenticated && (
              <button
                type="button"
                onClick={handleRefreshPantry}
                disabled={isPantrySyncing}
                className="min-h-11 rounded-full border border-slate-200 px-4 text-sm font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-60"
              >
                {isPantrySyncing ? "Refreshing…" : "Refresh"}
              </button>
            )}
          </div>
          <p className="mt-2 text-sm text-slate-600">
            Save staples you have on hand so you can skip them when adding recipes to your shopping list.
          </p>
          {status === "loading" ? (
            <p role="status" className="mt-5">Loading pantry…</p>
          ) : !isAuthenticated ? (
            <button
              type="button"
              className="mt-5 min-h-11 rounded-xl bg-slate-900 px-4 text-sm font-semibold text-white"
              onClick={() => void signIn("google")}
            >
              Sign in to use Pantry
            </button>
          ) : (
            <>
              <form onSubmit={handlePantrySubmit} className="mt-5 flex gap-2">
                <label htmlFor="pantry-add-input" className="sr-only">Add pantry staple</label>
                <input
                  id="pantry-add-input"
                  className="min-w-0 flex-1 rounded-xl border border-slate-200 px-3 text-base focus:outline-rose-400"
                  placeholder="Add a staple"
                  value={pantryDraft}
                  disabled={isPantrySaving}
                  onChange={(event) => {
                    setPantryDraft(event.target.value);
                    setPantryError(null);
                  }}
                />
                <button
                  type="submit"
                  disabled={isPantrySaving || !pantryDraft.trim()}
                  className="min-h-11 rounded-xl bg-slate-900 px-4 text-sm font-semibold text-white disabled:opacity-60"
                >
                  {isPantrySaving ? "Saving…" : "Add"}
                </button>
              </form>
              {pantryError && <p role="alert" className="mt-2 text-sm text-rose-700">{pantryError}</p>}
              {pantryItems.length ? (
                <ul aria-label="Pantry staples" className="mt-4 divide-y divide-slate-100">
                  {pantryItems.map((item) => (
                    <li key={item.id} className="flex items-center justify-between gap-3 py-2">
                      <span className="min-w-0 font-medium [overflow-wrap:anywhere]">{item.label}</span>
                      <button
                        type="button"
                        aria-label={`Remove ${item.label}`}
                        onClick={() => handlePantryRemove(item.id, item.label)}
                        disabled={removingPantryId !== null}
                        className="min-h-11 shrink-0 rounded-xl px-2 text-sm font-semibold text-rose-600 hover:bg-rose-50 disabled:opacity-60"
                      >
                        {removingPantryId === item.id ? "Removing…" : "Remove"}
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p role="status" className="mt-5 text-sm text-slate-500">
                  {isPantrySyncing ? "Loading pantry…" : "No staples yet. Add one above or save an item as you check it off your list."}
                </p>
              )}
            </>
          )}
        </section>
      </main>
    </div>
  );
}
