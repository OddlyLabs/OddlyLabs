import assert from "node:assert/strict";
import test from "node:test";
import { blackHoleSvg } from "./black-hole.mjs";
import { lens } from "./lensing.mjs";

test("the projected disk wraps around a circular shadow", () => {
  const radius = 103;
  const project = lens(.063, radius);
  for (const r of [2.86, 3.2, 6, 16, 26]) {
    // The near side is in front of the shadow. The far side is lensed
    // above it, then below it, then back towards the critical curve.
    const [, near] = project(r, 0);
    const [, top] = project(r, Math.PI);
    const [, bottom] = project(r, Math.PI, 1);
    const [, echo] = project(r, Math.PI, 2);
    assert.ok(near > 0 && near < radius);
    assert.ok(top < -radius && bottom > radius);
    assert.ok(echo < -radius && Math.abs(echo + radius) < 2);
    for (let i = 0; i <= 180; i++) {
      const angle = i * Math.PI / 180;
      for (const order of [0, 1, 2]) {
        const [x, y] = project(r, angle, order);
        const [mx, my] = project(r, -angle, order);
        assert.ok(Math.abs(mx + x) < 1e-8 && Math.abs(my - y) < 1e-8);
      }
    }
  }
});

test("the footer is deterministic, self-contained and static by default", () => {
  const svg = blackHoleSvg();
  assert.ok(svg === blackHoleSvg());
  assert.ok(!/NaN|Infinity|undefined|<image|<script|<animate|data:/.test(svg));
  assert.ok(svg.includes("@media (prefers-reduced-motion: no-preference)"));
  // Animated dashes add light only. Dark dashes read as black cuts when
  // the disk projects onto a narrow strip in front of the shadow.
  const streams = svg.match(/<(?:path|use) class="stream"[^>]+>/g);
  assert.ok(streams?.length);
  for (const stream of streams) {
    assert.match(stream, /stroke="(?:url\(#filament\)|#fff9e1)"/);
  }
  assert.ok(!/id="nebula"|class="scintillate"/.test(svg));
  const ids = Array.from(svg.matchAll(/\bid="([^"]+)"/g), m => m[1]);
  const unique = new Set(ids);
  assert.equal(ids.length, unique.size);
  for (const [, ref] of svg.matchAll(/(?:href="|url\()([^")]+)/g)) {
    assert.ok(ref.startsWith("#") && unique.has(ref.slice(1)), ref);
  }
});
