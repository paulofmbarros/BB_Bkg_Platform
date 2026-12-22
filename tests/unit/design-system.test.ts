import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { contrastRatio } from "../../src/lib/format";

const sheets = ["tokens", "globals", "patterns"].map((name) =>
  readFileSync(`src/app/${name}.css`, "utf8"),
);
it("defines every custom property used by shared styles", () => {
  const css = sheets.join("\n");
  const defined = new Set(
    Array.from(css.matchAll(/(--[\w-]+)\s*:/g), (match) => match[1]),
  );
  const used = new Set(
    Array.from(css.matchAll(/var\((--[\w-]+)/g), (match) => match[1]),
  );
  expect([...used].filter((name) => !defined.has(name))).toEqual([]);
});

it.each([
  ["warning", "warning-bg"],
  ["success", "success-bg"],
  ["danger", "danger-bg"],
  ["ink", "neutral-bg"],
  ["muted", "paper"],
])("keeps %s text readable on %s", (foreground, background) => {
  const palette = Object.fromEntries(
    Array.from(
      sheets[0].matchAll(/--([\w-]+):\s*(#[\da-f]{6});/gi),
      ([, name, value]) => [name, value],
    ),
  );
  expect(
    contrastRatio(palette[foreground], palette[background]),
  ).toBeGreaterThanOrEqual(4.5);
});
