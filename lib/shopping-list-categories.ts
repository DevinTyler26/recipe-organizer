import type { ShoppingListItem } from "./shopping-list";

export const categories = [
  "Produce", "Meat & Seafood", "Dairy & Eggs", "Bakery", "Pantry", "Frozen", "Other",
] as const;

export type ShoppingCategory = typeof categories[number];

export function isCategory(value: unknown): value is ShoppingCategory {
  return categories.some(category => category === value);
}

// Earlier matches take priority, so frozen shrimp and tomato sauce stay together
// with other frozen and packaged foods.
const rules: [ShoppingCategory, RegExp[]][] = [
  ["Frozen", [/frozen|ice cream|popsicles?|sorbet|ice cubes?/]],
  ["Pantry", [
    /canned|tinned|dried|powder|sauce|paste|broth|stock|flour|sugar|salt|oil|vinegar/,
    /rice|pasta|noodles?|spaghetti|macaroni|oats?|oatmeal|cereal|granola|quinoa|lentils?|chickpeas?/,
    /nuts?|almonds?|walnuts?|peanuts?|seeds?|honey|syrup|jam|jelly|chocolate|cocoa|coffee|tea/,
    /crackers?|chips|spices?|cinnamon|paprika|cumin|mustard|ketchup|mayo|mayonnaise|soy|salsa/,
    /preserves?|marmalade|chutney|juice|nectar|puree|pickles?|olives?|capers|couscous|bulgur|farro|barley/,
    /tahini|miso|tamari|sriracha|molasses|vanilla extract|cornstarch|starch|cans? of/,
    /oat milk|rice milk|coconut cream|nut butter|cashew butter|coconut flakes/,
    /baking soda|yeast|nutella|peanut butter|almond butter|breadcrumbs?|coconut milk|condensed milk/,
  ]],
  ["Bakery", [
    /breads?|bagels?|buns?|rolls?|baguettes?|loaf|loaves|tortillas?|pita|croissants?|muffins?/,
    /naan|ciabatta|focaccia|challah|babka|pastries/,
    /sourdough|brioche|cakes?|cookies?|wraps?/,
  ]],
  ["Meat & Seafood", [
    /chicken|beef|pork|turkey|lamb|veal|steak|bacon|ham|sausages?|prosciutto|salami|meat|brisket/,
    /halibut|haddock|snapper|sardines?|mackerel|oysters?|squid|octopus|calamari|duck|venison|chorizo/,
    /fish|salmon|tuna|cod|tilapia|shrimp|prawns?|crab|lobster|scallops?|mussels?|clams?|seafood|anchovies|trout/,
  ]],
  ["Dairy & Eggs", [
    /milk|eggs?|butter|cream|cheeses?|yogurt|yoghurt|cheddar|mozzarella|parmesan|feta|ricotta/,
    /paneer|halloumi|skyr|buttermilk|quark|burrata/,
    /gouda|brie|mascarpone|kefir|ghee|half and half/,
  ]],
  ["Produce", [
    /apples?|bananas?|berries|berry|strawberr(?:y|ies)|blueberr(?:y|ies)|raspberr(?:y|ies)|grapes?/,
    /oranges?|lemons?|limes?|pears?|peach(?:es)?|mango(?:es|s)?|pineapples?|melons?|watermelons?|kiwis?|avocados?/,
    /mangosteens?|rambutans?|lychees?|litchis?|longans?|durians?|jackfruits?|guavas?|papayas?|pawpaws?/,
    /dragon fruits?|dragonfruits?|pitayas?|passion fruits?|passionfruits?|star fruits?|starfruits?|carambolas?/,
    /persimmons?|pomegranates?|figs?|plums?|nectarines?|apricots?|cherr(?:y|ies)|blackberr(?:y|ies)|cranberr(?:y|ies)/,
    /grapefruits?|tangerines?|clementines?|mandarins?|kumquats?|pomelos?|yuzu|coconuts?|cantaloupes?|honeydew/,
    /plantains?|prickly pears?|tamarillos?|quince|loquats?|soursop|cherimoyas?|feijoas?|currants?|mulberr(?:y|ies)/,
    /tomato(?:es)?|potato(?:es)?|onions?|garlic|shallots?|scallions?|leeks?|carrots?|celery|ginger|peppers?/,
    /lettuce|spinach|kale|arugula|cabbage|broccoli|cauliflower|cucumbers?|zucchini|squash|pumpkins?|mushrooms?/,
    /asparagus|corn|peas?|radishes?|beets?|eggplants?|basil|cilantro|parsley|mint|dill|rosemary|chives?/,
    /bok choy|pak choi|chard|collards?|watercress|endive|radicchio|fennel|artichokes?|brussels sprouts?/,
    /okra|jicama|yams?|taro|cassava|yucca|parsnips?|turnips?|rutabagas?|daikon|kohlrabi|tomatillos?/,
    /courgettes?|aubergines?|capsicums?|jalapenos?|serranos?|habaneros?|chillis?|chilies|coriander leaves/,
    /lemongrass|galangal|fresh turmeric|spring onions?|snap peas?|snow peas?|bean sprouts?/,
    /herbs?|greens|fruits?|vegetables?|veggies|green beans?|fresh (?:thyme|oregano)/,
  ]],
  ["Pantry", [/beans?|thyme|oregano/]],
];

const patterns = rules.map(([category, terms]) => ({
  category,
  pattern: new RegExp(String.raw`\b(?:${terms.map(term => term.source).join("|")})\b`),
}));

export function inferCategory(label: string): ShoppingCategory {
  const words = label.normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[^a-z]+/g, " ");
  return patterns.find(({ pattern }) => pattern.test(words))?.category ?? "Other";
}

export function restoreCategoryOrder(value: unknown): ShoppingCategory[] {
  const saved = Array.isArray(value) ? value.filter(isCategory) : [];
  return [...new Set([...saved, ...categories])];
}

export type CategoryItemOrder = Partial<Record<ShoppingCategory, string[]>>;

export function groupShoppingItems(
  items: ShoppingListItem[],
  order: readonly ShoppingCategory[] = categories,
  itemOrder: CategoryItemOrder = {}
) {
  const groups = new Map(order.map(category => [category, [] as ShoppingListItem[]]));
  const completed: ShoppingListItem[] = [];
  for (const item of items) {
    if (item.crossedOffAt) completed.push(item);
    else groups.get(item.category ?? inferCategory(item.label))!.push(item);
  }
  for (const [category, entries] of groups) {
    const saved = itemOrder[category];
    if (!Array.isArray(saved)) continue;
    const rank = new Map(saved.map((key, index) => [key, index]));
    entries.sort((a, b) =>
      (rank.get(a.storageKey) ?? saved.length) - (rank.get(b.storageKey) ?? saved.length)
    );
  }
  return { groups, completed };
}

export type CategoryPreferences = Partial<Record<string, ShoppingCategory>>;

export function readCategoryPreferences(value: unknown): CategoryPreferences {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value).filter(([, category]) => isCategory(category)));
}

export function setCategory(
  preferences: CategoryPreferences,
  key: string,
  category: ShoppingCategory | null
): CategoryPreferences {
  const next = { ...preferences };
  if (category === null) delete next[key];
  else next[key] = category;
  return next;
}
