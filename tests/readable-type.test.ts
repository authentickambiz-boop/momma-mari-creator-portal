import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";

function source(file: string) {
  return readFileSync(path.join(process.cwd(), file), "utf8");
}

describe("readable type", () => {
  test("portal text is not given a blur halo, and the viewport is device width at scale 1", () => {
    const css = source("src/app/seasonal-theme.css");
    const globals = source("src/app/globals.css");
    const layout = source("src/app/layout.tsx");
    assert.match(css, /text-shadow:\s*none/);
    assert.doesNotMatch(css, /0 0 2px/);
    assert.match(css, /-webkit-backdrop-filter:\s*none/);
    assert.doesNotMatch(globals, /html\s*\{[^}]*zoom\s*:/);
    assert.doesNotMatch(globals, /body\s*\{[^}]*zoom\s*:/);
    assert.doesNotMatch(globals, /html\s*\{[^}]*transform\s*:\s*scale/);
    assert.doesNotMatch(css, /html\s*\{[^}]*transform\s*:\s*scale/);
    assert.match(globals, /font-size:\s*16px/);
    assert.match(globals, /-webkit-text-size-adjust:\s*100%/);
    assert.match(globals, /text-size-adjust:\s*100%/);
    assert.match(layout, /width:\s*"device-width"/);
    assert.match(layout, /initialScale:\s*1/);
    assert.equal(layout.includes("maximumScale"), false);
    assert.equal(layout.includes("userScalable"), false);
    assert.match(globals, /data-tab="deals"\]\.wrap \{\s*max-width:\s*none/);
    assert.match(globals, /\.deal-search \{[^}]*font-size:\s*16px/);
  });
});
