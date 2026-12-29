import { POST, PUT } from "@/app/api/recipes/route";
import { parseSourceUrl, sourceNames } from "@/lib/recipe-source";

jest.mock("@/lib/auth", () => ({ getCurrentUser: async () => ({ id: "user" }) }));
jest.mock("@/lib/collaboration", () => ({
  getRecipeAccessibleToUser: async () => ({ id: "recipe" }),
}));
jest.mock("@/lib/prisma", () => ({
  prisma: {
    recipe: {
      aggregate: async () => ({ _min: { sortOrder: null } }),
      create: ({ data }: { data: object }) => data,
      update: ({ data }: { data: object }) => data,
    },
  },
}));

function request(fields: object) {
  return new Request("http://localhost/api/recipes", {
    method: "POST",
    body: JSON.stringify({ id: "recipe", title: "Soup", ingredients: ["salt"], ...fields }),
  });
}

test("accepts absolute HTTP(S) links and preserves query and fragment", () => {
  expect(parseSourceUrl(" HTTPS://example.org/soup?a=1&b=2#steps ")).toBe(
    "https://example.org/soup?a=1&b=2#steps"
  );
  expect(parseSourceUrl("http://example.org")).toBe("http://example.org/");
});

test("defaults bare websites to HTTPS on both write paths", async () => {
  expect(parseSourceUrl(" food.com ")).toBe("https://food.com/");
  const url = "www.food.com/recipe?servings=2#steps";
  for (const save of [POST, PUT]) {
    const response = await save(request({ sources: [{ url }] }));
    expect((await response.json()).recipe.sources[0].url).toBe(`https://${url}`);
  }
});

test.each([
  "food", "food..com", "food.com:bad", "user@food.com", "ftp://food.com",
  "food.com:99999", "food.com\\recipe", "/food.com", "food.com recipe",
  "javascript:alert(1)", "data:text/html,test", "file:///tmp/test", "//example.org",
  "https:example.org", "https:///example.org", "https://", "https://bad host",
  "https://user:pass@example.org", "https://example.org/\nfoo", 42, {},
])("rejects invalid source %p on both write paths", async (sourceUrl) => {
  expect(parseSourceUrl(sourceUrl)).toBeUndefined();
  expect((await POST(request({ sourceUrl }))).status).toBe(400);
  expect((await PUT(request({ sourceUrl }))).status).toBe(400);
});

test("writes links on create and edit, clears blanks and preserves omitted updates", async () => {
  const sourceUrl = "https://example.org/soup";
  const created = await POST(request({ sourceUrl: ` ${sourceUrl} ` }));
  expect(created.status).toBe(201);
  expect((await created.json()).recipe.sourceUrl).toBe(sourceUrl);
  const edited = await PUT(request({ sourceUrl }));
  expect((await edited.json()).recipe.sourceUrl).toBe(sourceUrl);
  for (const blank of ["  ", null]) {
    const cleared = await PUT(request({ sourceUrl: blank }));
    expect((await cleared.json()).recipe.sourceUrl).toBeNull();
  }
  expect((await (await POST(request({}))).json()).recipe.sourceUrl).toBeNull();
  expect((await (await PUT(request({}))).json()).recipe).not.toHaveProperty("sourceUrl");
});

test("preserves source order and labels, skips empty rows and supports legacy URLs", async () => {
  const sources = [
    { url: "https://example.org/soup", label: " Original " },
    { url: "", label: "" },
    { url: "http://example.com/video" },
  ];
  const expected = [
    { url: "https://example.org/soup", label: "Original" },
    { url: "http://example.com/video", label: "" },
  ];
  for (const save of [POST, PUT]) {
    const response = await save(request({ sources }));
    expect((await response.json()).recipe).toMatchObject({
      sources: expected,
      sourceUrl: expected[0].url,
    });
  }
  const legacy = await POST(request({ sourceUrl: expected[0].url }));
  expect((await legacy.json()).recipe.sources).toEqual([{ url: expected[0].url, label: "" }]);
  const cleared = await PUT(request({ sources: [] }));
  expect((await cleared.json()).recipe).toMatchObject({ sources: [], sourceUrl: null });
  expect((await (await PUT(request({}))).json()).recipe).not.toHaveProperty("sources");
});

test.each([
  { url: "javascript:alert(1)" }, { url: "https://example.com", label: 42 }, null,
])("rejects the entire list if a later source is invalid: %p", async (invalid) => {
  const sources = [{ url: "https://example.org" }, invalid];
  expect((await POST(request({ sources }))).status).toBe(400);
  expect((await PUT(request({ sources }))).status).toBe(400);
});

test("uses website names, numbers repeated sites and honors custom names", () => {
  const sources = [
    { url: "https://www.food.com/soup", label: "" },
    { url: "https://food.com/bread", label: "" },
    { url: "https://example.org", label: " Video " },
    { url: "javascript:alert(1)", label: "Unsafe" },
  ];
  expect(sourceNames(sources).map((source) => source?.name)).toEqual([
    "food.com", "food.com (2)", "Video", undefined,
  ]);
});
