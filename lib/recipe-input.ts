const listMarker = /^(?:[-*+–—](?=\s|$)|[•‣◦▪●○□☐☑☒✓✔✅▫]\uFE0F?|\[\s*[x✓]?\s*\]|\d+[.)](?=\s))\s*/iu;

function cleanLine(line: string) {
  let text = line.trim().replace(/\s+/g, " ");
  // A copied Markdown task can have both a bullet and a checkbox.
  while (listMarker.test(text)) text = text.replace(listMarker, "");
  return text;
}

export function parseRecipeIngredients(text: string, original: string[] = []) {
  // Editing the title or notes alone must not reformat an older recipe.
  if (text === original.join("\n")) return original;
  return text.split(/[\r\n]/).map(cleanLine).filter(Boolean);
}

export function splitCommaPaste(text: string) {
  return parseRecipeIngredients(text.replaceAll(",", "\n")).join("\n");
}

export function isIngredientHeading(line: string) {
  const label = line.replace(/^#{1,6}\s+/, "").replace(/^\*\*(.+)\*\*$/, "$1");
  return (
    label.endsWith(":") ||
    /^(?:(?:wet|dry|main|optional) )?ingredients$/i.test(label) ||
    /^for (?:the .+|serving|garnish|sauce|dressing|filling|topping|marinade)$/i.test(label)
  );
}

export function shoppingIngredients(lines: string[]) {
  return lines.map(cleanLine).filter((line) => line && !isIngredientHeading(line));
}
