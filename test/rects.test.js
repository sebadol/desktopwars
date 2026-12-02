const { test } = require("node:test");
const assert = require("node:assert/strict");
const { toPlatformRects, sameRects, isMode } = require("../src/rects");

const display = { x: 0, y: 0, width: 1512, height: 982 };
const win = (id, x, y, width, height, owner = {}) => ({ id, bounds: { x, y, width, height }, owner });

test("keeps normal app windows in display coordinates", () => {
  const out = toPlatformRects([win(1, 100, 200, 600, 400, { name: "Safari", processId: 5 })], display);
  assert.deepEqual(out, [{ id: "1", x: 100, y: 200, w: 600, h: 400 }]);
});

test("skips our own overlay, system windows, tiny windows and bars", () => {
  const list = [
    win(1, 0, 0, 1512, 982, { name: "Electron", processId: 42 }), // overlay
    win(2, 0, 0, 1512, 33, { name: "Window Server", processId: 1 }), // menu bar
    win(3, 300, 900, 900, 70, { name: "Dock", processId: 2 }),
    win(4, 50, 50, 20, 20, { name: "Safari", processId: 5 }), // tiny
    win(5, 0, 934, 1512, 48, { name: "Windows Explorer", processId: 7 }), // taskbar
    win(6, 0, 0, 1512, 982, { name: "Finder", processId: 8 }), // desktop layer / maximised
  ];
  assert.deepEqual(toPlatformRects(list, display, { ownPids: [42] }), []);
});

test("uses the display's own coordinates on a second monitor", () => {
  const second = { x: 1512, y: 0, width: 1920, height: 1080 };
  const out = toPlatformRects([win(9, 1612, 100, 500, 300, { name: "Code" })], second);
  assert.deepEqual(out, [{ id: "9", x: 100, y: 100, w: 500, h: 300 }]);
});

test("drops windows that are fully off the display", () => {
  assert.deepEqual(toPlatformRects([win(1, 2000, 100, 400, 300)], display), []);
});

test("change check and mode validation", () => {
  const a = [{ id: "1", x: 1, y: 2, w: 3, h: 4 }];
  assert.equal(sameRects(a, [{ ...a[0] }]), true);
  assert.equal(sameRects(a, [{ ...a[0], x: 9 }]), false);
  assert.equal(sameRects(a, null), false);
  assert.equal(isMode("play"), true);
  assert.equal(isMode("desktop"), true);
  assert.equal(isMode("hack"), false);
});
