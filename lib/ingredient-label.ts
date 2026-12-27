// Only discard known instructions. A comma can also introduce a product detail.
const preparation = /^(?:(?:finely|roughly|coarsely|thinly|freshly|lightly|softly) )?(?:chopped|diced|minced|sliced|grated|shredded|peeled|crushed|melted|softened|beaten|rinsed|drained|trimmed|divided|halved|quartered|at room temperature|to taste|as needed|for serving|for garnish)$/i;
const optionalSuffix = /(?:,?\s+optional|,?\s*\(optional\))$/i;
const flexibleAmount = /(?:,?\s+(?:to taste|as needed)|,?\s*\((?:to taste|as needed)\))$/i;

// Leading modifiers can describe a different product (e.g. diced tomatoes).
// Limit removal to ordinary prep on whole ingredients.
const leadingPrep = /^(?:(?:finely|roughly|coarsely|thinly|freshly) )?(?:chopped|diced|sliced|minced|peeled) (?=(?:(?:red|white|yellow|green|sweet|baby|fresh) )?(?:onions?|carrots?|spinach|garlic|parsley|cilantro|basil|celery|bell peppers?)$)/i;

export function shoppingLabel(raw: string) {
  let name = raw.trim().replace(/\s+/g, " ");
  const optional = optionalSuffix.test(name);
  name = name.replace(optionalSuffix, "").replace(flexibleAmount, "");
  const parts = name.split(/,(?!\d)\s*/);
  while (parts.length > 1 && parts[parts.length - 1].split(/ and /i).every(
    (step) => preparation.test(step.trim())
  )) {
    parts.pop();
  }
  name = parts.join(", ").trim().replace(leadingPrep, "").replace(/^melted (?=(?:(?:un)?salted )?butter$)/i, "");
  if (!name) return raw;
  return optional ? name + " (optional)" : name;
}
