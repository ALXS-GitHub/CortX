/**
 * Tests for the surfaces' materials (`materials.ts`).
 *
 *     node src/lib/materials.test.ts
 */
import { describeMaterial, materialCss, readMaterial } from "./materials.ts";

let passed = 0;
const failures: string[] = [];
function equal(name: string, actual: unknown, expected: unknown) {
  if (JSON.stringify(actual) === JSON.stringify(expected)) passed++;
  else
    failures.push(
      `${name}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`,
    );
}

const base = "var(--card)";
equal(
  "theme leaves the element alone",
  materialCss(readMaterial({ kind: "theme" }), base),
  null,
);
equal(
  "transparent: no background, no blur",
  materialCss(readMaterial({ kind: "clear" }), base),
  {
    background: "transparent",
    filter: "none",
    shadow: "none",
  },
);
equal(
  "tinted: sharp behind",
  materialCss(readMaterial({ kind: "tint", opacity: 60 }), base)?.filter,
  "none",
);
equal(
  "tinted: the colour at its opacity",
  materialCss(
    readMaterial({ kind: "tint", opacity: 60, color: "#112233" }),
    base,
  )?.background,
  "color-mix(in srgb, #112233 60%, transparent)",
);
equal(
  "blurred: a blur",
  materialCss(readMaterial({ kind: "blur", opacity: 70, blur: 16 }), base)
    ?.filter,
  "blur(16px)",
);
equal(
  "frosted: blur, saturation, highlight",
  materialCss(
    readMaterial({ kind: "frosted", blur: 20 }),
    base,
  )?.filter.startsWith("blur(20px) saturate("),
  true,
);
equal(
  "solid: opaque, own colour",
  materialCss(readMaterial({ kind: "solid" }), base),
  { background: base, filter: "none", shadow: "none" },
);
equal(
  "a bad file is read safely",
  readMaterial({ kind: "lava", opacity: 900, blur: -4 }),
  { kind: "theme", color: null, opacity: 100, blur: 0 },
);
equal(
  "in words",
  describeMaterial(readMaterial({ kind: "blur", opacity: 70, blur: 12 })),
  "Blurred, 70 %, 12 px",
);
equal(
  "in words, only what matters",
  describeMaterial(readMaterial({ kind: "solid", opacity: 30 })),
  "Solid",
);

if (failures.length > 0) throw new Error(failures.join("\n"));
console.log(`materials: ${passed} passed`);
