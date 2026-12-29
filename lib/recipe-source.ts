export const sourceUrlError = "Enter a website address like food.com or a full HTTP(S) link.";

const bareDomain = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}(?::\d+)?(?:[/?#]|$)/i;

// Null clears the link. Undefined signals invalid input.
export function parseSourceUrl(value: unknown): string | null | undefined {
  if (value == null) return null;
  if (typeof value !== "string") return undefined;
  const input = value.trim();
  const text = bareDomain.test(input) ? `https://${input}` : input;
  if (!text) return null;
  if (!/^https?:\/\/[^/]/i.test(text) || /[\s\\\x00-\x1f\x7f]/.test(text)) {
    return undefined;
  }
  try {
    const url = new URL(text);
    if (url.username || url.password) return undefined;
    return url.href;
  } catch {
    return undefined;
  }
}

export type RecipeSource = { url: string; label: string };

export function parseSources(value: unknown, legacyUrl?: unknown): RecipeSource[] | undefined {
  const entries = value === undefined ? [{ url: legacyUrl }] : value;
  if (!Array.isArray(entries)) return undefined;

  const sources: RecipeSource[] = [];
  for (const entry of entries) {
    if (!entry || typeof entry !== "object" || !("url" in entry)) return undefined;
    const { url, label = "" } = entry;
    const parsed = parseSourceUrl(url);
    if (parsed === undefined || typeof label !== "string") return undefined;
    if (parsed) sources.push({ url: parsed, label: label.trim() });
  }
  return sources;
}

export function sourceNames(sources: RecipeSource[]) {
  const counts = new Map<string, number>();
  return sources.map(({ url, label }) => {
    const href = parseSourceUrl(url);
    if (!href) return null;
    const website = new URL(href).hostname.replace(/^www\./, "");
    const count = (counts.get(website) ?? 0) + 1;
    counts.set(website, count);
    const defaultName = count === 1 ? website : `${website} (${count})`;
    return { href, defaultName, name: label.trim() || defaultName };
  });
}
