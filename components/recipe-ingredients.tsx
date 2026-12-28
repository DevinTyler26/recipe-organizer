import { useState } from "react";
import { isIngredientHeading, shoppingIngredients } from "@/lib/recipe-input";
import { ingredientRow, recipeScales, scaleIngredient, type RecipeScale } from "@/lib/recipe-scaling";

type Props = {
  ingredients: string[];
  onSend: (preview: string[]) => void;
};

export function RecipeIngredients({ ingredients, onSend }: Props) {
  const [scale, setScale] = useState<RecipeScale>(1);
  const count = shoppingIngredients(ingredients).length;
  const preview = ingredients.map((line) => scaleIngredient(line, scale));

  return (
    <>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm">
        <span className="font-semibold text-slate-800">
          {count} {count === 1 ? "ingredient" : "ingredients"}
        </span>
        <select
          aria-label="Batch size"
          title="Batch size"
          value={scale}
          onChange={(event) => setScale(Number(event.target.value) as RecipeScale)}
          className="cursor-pointer rounded-lg border border-slate-200 bg-white px-1 py-0.5 text-xs text-slate-600 focus-visible:outline-2 focus-visible:outline-rose-400"
        >
          {recipeScales.map(({ label, factor }) => (
            <option key={factor} value={factor}>{label}</option>
          ))}
        </select>
      </div>
      <ul className="mt-2 text-sm text-slate-700">
        {preview.map((ingredient, index) => {
          if (isIngredientHeading(ingredient)) {
            return <li key={index} className="py-2 font-semibold">{ingredient}</li>;
          }
          const { amount, unit, name } = ingredientRow(ingredient);
          return (
            <li key={index} className="grid min-h-11 grid-cols-[min(7.25rem,55%)_minmax(0,1fr)] items-baseline gap-2 border-t border-rose-100 py-2">
              <span className="[overflow-wrap:anywhere]">
                <span className="font-semibold tabular-nums text-slate-900">{amount}</span>
                {unit && <> <span className="text-slate-500">{unit}</span></>}
              </span>
              <span className="[overflow-wrap:anywhere]">{name}</span>
            </li>
          );
        })}
      </ul>
      <button
        type="button"
        onClick={() => onSend(preview)}
        className="mt-4 inline-flex w-full items-center justify-center rounded-xl bg-slate-900/90 px-4 py-2 text-sm font-semibold text-white transition hover:bg-slate-900"
      >
        Send ingredients to shopping list
      </button>
    </>
  );
}
