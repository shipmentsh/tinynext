// Writes what next/font/google knows about Google's fonts: node scripts/google-fonts.ts
import fs from "node:fs";

interface Family {
  family: string;
  category: string;
  fonts: Record<string, unknown>;
  axes: { tag: string; min: number; max: number }[];
}

const response = await fetch("https://fonts.google.com/metadata/fonts");
// It starts with )]}' to keep other sites from running it.
const text = (await response.text()).replace(/^[^{]*/, "");
const { familyMetadataList: families } = JSON.parse(text) as { familyMetadataList: Family[] };

/** Such as "Inter,123456789,123456789,opsz 14..32;wght 100..900,". */
const lines = families.map(({ family, category, fonts, axes }) => {
  const weights = (italic: boolean) =>
    Object.keys(fonts)
      .filter((name) => (italic ? /^[1-9]00i$/ : /^[1-9]00$/).test(name))
      .map((name) => name[0])
      .join("");
  const ranges = axes.map(({ tag, min, max }) => `${tag} ${min}..${max}`).join(";");
  const serif = category === "Serif" ? "serif" : "";
  return [family, weights(false), weights(true), ranges, serif].join(",");
});
fs.writeFileSync("types/google-fonts.csv", lines.join("\n") + "\n");

const names = families.map(({ family }) => `${family.replaceAll(" ", "_")}: Font`);
fs.writeFileSync(
  "types/google-fonts.d.ts",
  `declare module "next/font/google" {
  type Font = import("next/font").GoogleFont;
  export const ${names.join(", ")};
}
`,
);
