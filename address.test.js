import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";

const read = (path) =>
  readFileSync(new URL("./public/" + path, import.meta.url));
const messages = [];
const ctx = vm.createContext({
  console,
  TextDecoder,
  Response,
  DecompressionStream,
  self: {},
  fetch: async (path) => new Response(read(path)),
  importScripts: (path) => vm.runInContext(read(path).toString(), ctx),
  postMessage: (m) => messages.push(m),
});
vm.runInContext(read("worker.js").toString(), ctx);
for (const [typed, pref, label, area = false] of [
  ["府中市宮西町2-24", "東京都", "宮西町"],
  ["府中市府川町315", "広島県", "府川町"],
  ["東京都品川区東五反田2丁目22番9号", "東京都", "22-9"],
  ["100-0001", "東京都", "千代田区", true],
  ["札幌市中央区大通西25丁目", "北海道", "大通西", true],
  ["東京都品川区", "東京都", "東京都品川区エリア", true],
  ["東京都千代田区三番町6-2", "東京都", "6エリア", true],
  ["京都市", "京都府", "京都市", true],
]) {
  test(typed, async () => {
    messages.length = 0;
    await ctx.self.onmessage({ data: { typed, id: 1 } });
    assert.equal(messages[0].result.都道府県, pref);
    const spot = messages[1].spots[0];
    assert.ok(spot.text.includes(label));
    assert.equal(spot.text.endsWith("エリア"), area);
    assert.ok(spot.box.every((n) => Number.isFinite(n) && n > 0 && n < 1));
  });
}
