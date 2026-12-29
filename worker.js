importScripts("./parser.js");
async function get(path) {
  const response = await fetch(path);
  if (!response.ok) throw Error(path);
  return response;
}
const cache = new Map();
async function unpack(name) {
  const path = files[name];
  if (!path) return null;
  const response = await get("data/" + path);
  return decode(
    await new Response(
      response.body.pipeThrough(new DecompressionStream("deflate")),
    ).arrayBuffer(),
  );
}
function cached(name, make) {
  if (!cache.has(name)) {
    const job = unpack(name).then((d) => (d ? make(d) : null));
    cache.set(name, job);
    job.catch(() => cache.delete(name));
    if (cache.size > 12) cache.delete(cache.keys().next().value);
  }
  return cache.get(name);
}
const UNIT = 100000,
  KANJI = "一二三四五六七八九十";
const mx = (lng) => lng / UNIT / 360 + 0.5;
const my = (lat) =>
  0.5 - Math.asinh(Math.tan(((lat / UNIT) * Math.PI) / 180)) / (2 * Math.PI);
const metersToWorld = (m, y) =>
  (m / 40075017) * Math.cosh((0.5 - y) * 2 * Math.PI);
function decode(buf) {
  const bytes = new Uint8Array(buf),
    size = new DataView(buf),
    columns = [];
  let at = 4 + size.getUint32(0, true);
  const head = JSON.parse(new TextDecoder().decode(bytes.subarray(4, at)));
  while (at < bytes.length) {
    const end = at + 4 + size.getUint32(at, true),
      col = [];
    at += 4;
    for (let last = 0; at < end;) {
      let v = 0,
        scale = 1,
        b;
      do {
        b = bytes[at++];
        v += (b & 127) * scale;
        scale *= 128;
      } while (b > 127);
      last += v % 2 ? -(v + 1) / 2 : v / 2;
      col.push(last);
    }
    columns.push(col);
  }
  return { head, columns };
}

function boxOf(xs, ys) {
  const box = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i < xs.length; i++) {
    if (xs[i] < box[0]) box[0] = xs[i];
    if (ys[i] < box[1]) box[1] = ys[i];
    if (xs[i] > box[2]) box[2] = xs[i];
    if (ys[i] > box[3]) box[3] = ys[i];
  }
  return box;
}
const join = (boxes) =>
  boxOf(
    boxes.flatMap((b) => [b[0], b[2]]),
    boxes.flatMap((b) => [b[1], b[3]]),
  );

const loadHouses = (key) =>
  cached("h:" + key, ({ head, columns: [counts, main, sub, lats, lngs] }) => {
    let block = 0,
      at = 0;
    return head.map(([name, blocks, others]) => ({
      name,
      big: 正規化(name),
      key: 正規化(name),
      main,
      sub,
      lats,
      lngs,
      blocks: blocks.map((b) => {
        const from = at;
        at += counts[block++];
        return { name: String(b), from, to: at };
      }),
      others: (others ?? []).map(([name, lat, lng]) => ({
        name,
        x: mx(lng * 2),
        y: my(lat * 2),
      })),
    }));
  });

const JIKKAN = "甲乙丙丁戊己庚辛壬癸";
const MARK = `[${JIKKAN}又東西南北上中下A-Zア-ン]`;
function toNumber(kanji) {
  let sum = 0,
    low = 0;
  for (const c of kanji) {
    const d = "〇一二三四五六七八九".indexOf(c),
      unit = { 十: 10, 百: 100, 千: 1000, 万: 10000 }[c];
    if (d >= 0) low = low * 10 + d;
    else if (unit === 10000) {
      sum = (sum + low) * unit;
      low = 0;
    } else {
      sum += (low || 1) * unit;
      low = 0;
    }
  }
  return sum + low;
}
function core(text, bone = false) {
  const plain = text
    .normalize("NFKC")
    .replace(/[‐‑‒–—―−]/g, "-")
    .replace(/[〇一二三四五六七八九十百千万]+(?=丁目)/g, (run) => {
      const i = run.search(/(?:[二三四五六七八九]?十)?[一二三四五六七八九]?$/);
      return i > 0 && i < run.length
        ? run.slice(0, i) + "|" + run.slice(i)
        : run;
    })
    .replace(
      /(?<=[一二三四五六七八九十])字(?=[一二三四五六七八九十]+丁目)/g,
      "字|",
    );
  let out = "";
  for (const piece of plain.split(/(\d+)/)) {
    let s = piece;
    if (/^\d/.test(s)) s = s.replace(/^0+(?=\d)/, "");
    else {
      s = 正規化(s);
      if (bone) s = 骨にする(s, "");
      s = s.replace(/[〇一二三四五六七八九十百千万]+/g, toNumber);
    }
    out += (/\d$/.test(out) && /^\d/.test(s) ? "|" : "") + s;
  }
  return out
    .replace(/第(?=\d+地割)/g, "")
    .replace(
      /(?<=\d)番地?の?(?=[\d-]|耕地|$)|(?<=\d)番地の?|(?<=\d)号(?=[\d-]|$)|街区(?=\d)|(?<=\d)[のノ](?=\d)/g,
      "-",
    )
    .replace(new RegExp(`([${JIKKAN}ア-ン])部(?=[\\d-]|$)`, "g"), "$1")
    .replace(/号$/, "")
    .replace(/-+/g, "-")
    .replace(/(?<!\d)-|-(?!\d)/g, "");
}
const after = (text, head, at) =>
  text.startsWith(head, at) &&
  !(/\d$/.test(head) && /\d/.test(text[at + head.length] ?? ""))
    ? at + head.length
    : -1;
const skip = (text, at) => (text[at] === "-" || text[at] === "|" ? at + 1 : at);

function spell(t, bone) {
  const slot = bone ? "bone" : "plain";
  return (t[slot] ??= {
    heads: [
      ...new Set([core(t.name, bone), core(t.oaza ?? t.name, bone)]),
    ].filter((s) => s || !t.name),
    tags: (t.letters ?? []).map((s) => core(s, bone)),
    blocks: (t.blocks ?? []).map((b) => core(b.name, bone)),
    others: (t.others ?? []).map((o) => core(o.name, bone)),
  });
}
function longest(list, typed) {
  const end = Math.max(0, ...list.map((c) => c.end));
  let best = list.filter((c) => c.end === end);
  for (const better of [(c) => c.whole, (c) => c.t.name === typed])
    if (best.some(better)) best = best.filter(better);
  return best.length &&
    best.every(
      (c) =>
        Math.hypot(c.x - best[0].x, c.y - best[0].y) < metersToWorld(150, c.y),
    )
    ? best[0]
    : null;
}
function findBlock(towns, text, bone, typed, from = 0) {
  const found = [];
  for (const t of towns)
    for (const [i, head] of spell(t, bone).heads.entries()) {
      if (!head && typed) continue;
      const start = after(text, head, 0),
        whole = i === 0;
      if (start < 0) continue;
      const at = skip(text, start),
        n = text.slice(at).match(/^\d+/),
        k = n ? t.numbers.indexOf(Number(n[0])) : -1;
      if (k >= 0 && at >= from && text[at + n[0].length] !== "丁")
        found.push({
          t,
          whole,
          end: at + n[0].length,
          x: t.xs[k],
          y: t.ys[k],
          label: n[0],
        });
      spell(t, bone).tags.forEach((tag, i) => {
        const end = tag ? after(text, tag, at) : -1,
          p = t.numbers.length + i;
        if (end > 0)
          found.push({
            t,
            whole,
            end,
            x: t.xs[p],
            y: t.ys[p],
            label: t.letters[i].normalize("NFKC"),
          });
      });
    }
  return longest(found, typed);
}
function findHouse(houses, text, bone, typed) {
  const found = [];
  for (const t of houses)
    for (const head of spell(t, bone).heads) {
      const start = after(text, head, 0);
      if (start < 0) continue;
      const at = skip(text, start),
        s = spell(t, bone);
      s.others.forEach((other, i) => {
        const end = after(text, other, at);
        if (end > 0)
          found.push({
            t,
            end,
            x: t.others[i].x,
            y: t.others[i].y,
            label: t.others[i].name,
          });
      });
      s.blocks.forEach((name, i) => {
        const end = after(text, name, at);
        if (end < 0) return;
        const from = skip(text, end),
          m = text.slice(from).match(/^(\d+)(?:-(\d+))?/),
          b = t.blocks[i];
        if (!m) return;
        for (let k = b.from; k < b.to; k++)
          if (t.main[k] === Number(m[1])) {
            const exact = m[2] !== undefined && t.sub[k] === Number(m[2]) + 1;
            if (exact || t.sub[k] === 0)
              found.push({
                t,
                end: from + (exact ? m[0] : m[1]).length,
                x: mx(t.lngs[k] * 2),
                y: my(t.lats[k] * 2),
                label: b.name + "-" + (exact ? m[0] : m[1]),
              });
          }
      });
    }
  return longest(found, typed);
}
function pinOf(towns, houses, r, town) {
  const last = r["番地"] + (r["号"] ? "-" + r["号"] : ""),
    number =
      last + (/\d$/.test(last) && /^\d/.test(r["残り"]) ? "-" : "") + r["残り"],
    full = town + number;
  const ways = [full];
  if (/丁目$/.test(town)) ways.push(town.slice(0, -1) + number);
  if (/\d+丁目$/.test(town) && !townsNamed(towns, town, false).length)
    ways.push(town.replace(/丁目$/, "-") + number);
  const big = 正規化(r["町域"]),
    whole = 正規化(town),
    known = towns.some((t) => t.key === whole || t.big === whole),
    same = towns.filter((t) => t.big === big);
  for (const way of ways)
    for (const bone of known ? [false] : [false, true]) {
      const some = bone && same.length > 0,
        text = core(way, bone),
        block = findBlock(
          some ? same : towns,
          text,
          bone,
          town,
          way === full ? core(town, bone).length : 0,
        ),
        house =
          houses &&
          findHouse(
            some ? houses.filter((t) => t.key.startsWith(big)) : houses,
            text,
            bone,
            town,
          );
      if (house && !(block && block.end > house.end))
        return { ...house, town: block?.t, unsure: false };
      if (block) {
        const rest = text.slice(block.end),
          m = rest.match(
            new RegExp(
              `^-?(\\d+(?:-\\d+)*|[${JIKKAN}イロハニホヘト](?=$|\\d|第)\\d*(?:第\\d+)?|(?:内|続|第)+\\d*)`,
            ),
          );
        return { ...block, town: block.t, unsure: !!m };
      }
    }
  const tail = (r["小字・丁目"] + number).normalize("NFKC"),
    mark = tail.match(new RegExp(`^(.*?)(${MARK})-?(?=\\d)`)),
    aza = r["小字・丁目"];
  let named = [],
    rest = "";
  if (mark) {
    named = townsNamed(towns, r["町域"] + mark[1], false);
    if (JIKKAN.includes(mark[2]))
      named = named.filter(
        (t) => t.key === named[0].key || t.key === 正規化(r["町域"] + mark[1]),
      );
    if (
      new Set(named.map((t) => t.key)).size > 1 ||
      (named[0]?.koaza && !JIKKAN.includes(mark[2]))
    )
      named = [];
    if (
      named.some((t) =>
        t.letters.some((s) => new RegExp("^" + MARK).test(s.normalize("NFKC"))),
      )
    )
      named = [];
    rest = mark[1] + tail.slice(mark[0].length);
  }
  if (!named.length && aza && !/\d(丁目|地割|条|線|区)?$/.test(aza)) {
    named = townsNamed(towns, r["町域"], false);
    if (
      named.some(
        (t) =>
          t.koaza || t.letters.some((s) => 正規化(s).startsWith(正規化(aza))),
      )
    )
      named = [];
    rest = number;
  }
  if (named.length) {
    const text = core(r["町域"] + rest),
      block = findBlock(named, text, false, r["町域"]);
    if (block) {
      return { ...block, town: block.t, unsure: true };
    }
  }
  return null;
}
function loadCity(key) {
  return cached("c:" + key, (d) => {
    const [tlat, tlng, numbers, lats, lngs] = d.columns;
    let n = 0,
      p = 0;
    const xs = Float64Array.from(lngs, mx),
      ys = Float64Array.from(lats, my);
    const towns = d.head.map(([oaza, koaza, count, letters], i) => {
      const t = {
        oaza,
        koaza,
        name: oaza + koaza,
        big: 正規化(oaza),
        key: 正規化(oaza + koaza),
        x: mx(tlng[i]),
        y: my(tlat[i]),
        numbers: numbers.slice(n, n + count),
        letters,
        xs: xs.subarray(p, p + count + letters.length),
        ys: ys.subarray(p, p + count + letters.length),
      };
      n += count;
      p += count + letters.length;
      return t;
    });
    return towns;
  });
}
function withoutStreet(town) {
  const ends = [
    "上る",
    "下る",
    "上ル",
    "下ル",
    "東入る",
    "西入る",
    "東入",
    "西入",
  ].map((s) => (town.lastIndexOf(s) < 0 ? 0 : town.lastIndexOf(s) + s.length));
  return town.slice(Math.max(...ends));
}

function townsNamed(towns, name, loose = true) {
  if (!name) return [];
  const key = 正規化(name),
    bone = 骨にする(key, "");
  const isChome = (rest) => {
    let i = 0;
    while (KANJI.includes(rest[i] ?? "?")) i++;
    return i > 0 && ["丁目", "丁"].includes(rest.slice(i));
  };
  const ways = [
    (t) => t.key === key || t.big === key,
    (t) => t.big.startsWith(key) && isChome(t.big.slice(key.length)),
    (t) => 骨にする(t.key, "") === bone || 骨にする(t.big, "") === bone,
    (t) => t.big.startsWith(key + "第") && t.big.endsWith("地割"),
    (t) => /丁目$/.test(name) && core(t.name) === core(name),
  ];
  for (const way of ways) {
    const hit = towns.filter(way);
    if (hit.length) return hit;
  }
  if (!loose) return [];
  let best = 1;
  for (const t of towns)
    if (t.big.length > best && key.startsWith(t.big)) best = t.big.length;
  return best > 1
    ? towns.filter((t) => t.big.length === best && key.startsWith(t.big))
    : [];
}

const flat = (list, k) => list.flatMap((t) => Array.from(t[k]));
function townArea(towns, all, text) {
  const xs = flat(towns, "xs"),
    ys = flat(towns, "ys");
  if (xs.length >= 3) {
    const box = boxOf(xs, ys),
      seen = new Set(xs.map((x, i) => x + "," + ys[i])).size;
    const step =
      Math.sqrt(((box[2] - box[0]) * (box[3] - box[1])) / seen) * 1.1;
    const r = Math.min(
      Math.max(step, metersToWorld(30, ys[0])),
      metersToWorld(300, ys[0]),
    );
    return {
      xs,
      ys,
      r,
      box: [box[0] - r, box[1] - r, box[2] + r, box[3] + r],
      text: text + " のだいたいの範囲",
    };
  }
  const { x, y } = towns[0];
  const near = Math.min(
    ...all
      .filter((t) => !towns.includes(t))
      .map((t) => Math.hypot(t.x - x, t.y - y)),
  );
  const r = Math.min(
    Math.max(near / 2, metersToWorld(100, y)),
    metersToWorld(2000, y),
  );
  return {
    xs: towns.map((t) => t.x),
    ys: towns.map((t) => t.y),
    r,
    dashed: true,
    box: join(towns.map((t) => [t.x - r, t.y - r, t.x + r, t.y + r])),
    text: text + " の代表地点",
  };
}

function mainBox(shapes) {
  const parts = shapes.flatMap((s) => s.polygons.map((p) => p.box)),
    area = (b) => (b[2] - b[0]) * (b[3] - b[1]);
  const most = Math.max(...parts.map(area));
  return join(parts.filter((b) => area(b) > most * 0.05));
}
async function locate(r) {
  const pref = r["都道府県"],
    city = pref + r["市区町村"].replace(/^(八丈島|三宅島)(?=.)/, "");
  if (!pref) return null;
  const wanted = 正規化(city),
    whole = r["市区町村"]
      ? base.shapes.filter(
          (s) =>
            s.key === wanted ||
            (r["市区町村"].endsWith("市") &&
              s.key.startsWith(wanted) &&
              s.key.endsWith("区")),
        )
      : base.shapes.filter((s) => s.pref === pref);
  const mainland =
    pref === "東京都" && !r["市区町村"]
      ? whole.filter((s) => /[区市]$|^西多摩郡/.test(s.city))
      : whole;
  if (whole.length > 1 && r["市区町村"] && r["町域"]) {
    const found = (
        await Promise.all(whole.map((s) => locate({ ...r, 市区町村: s.city })))
      ).filter((s) => s?.pin || s?.named),
      pins = found.filter((s) => s.pin);
    if (pins.length === 1 || (!pins.length && found.length === 1))
      return pins[0] ?? found[0];
  }
  const towns = r["市区町村"] ? await loadCity(wanted) : null;
  const street = r["市区町村"].startsWith("京都市")
    ? withoutStreet(r["町域"])
    : r["町域"];
  const town = street + r["小字・丁目"];
  if (towns && town + r["番地"]) {
    const p = pinOf(towns, await loadHouses(wanted), r, town);
    if (p)
      return {
        pin: true,
        unsure: p.unsure,
        x: p.x,
        y: p.y,
        box: [p.x, p.y, p.x, p.y],
        town: p.town,
        text:
          city + p.t.name + " " + p.label + (p.unsure ? "（代表地点）" : ""),
      };
  }
  if (towns) {
    const names = town ? [town] : (r["町域の候補"] ?? "").split("、");
    const label =
      city + (town || "の候補の町") + (r["番地"] ? "（番地は特定できず）" : "");

    const hits = [...new Set(names.flatMap((n) => townsNamed(towns, n)))];

    if (hits.length) return { named: true, ...townArea(hits, towns, label) };
  }
  const lost = town ? "（町の場所は特定できず）" : "";
  if (whole.length)
    return {
      shapes: whole,
      box: mainBox(mainland),
      text: city + " のエリア" + lost,
    };
  return towns?.length ? townArea(towns, [], city + lost) : null;
}
async function findSpots(data, typed) {
  const readings = [data, data["別の読み方"]].filter(Boolean),
    chome = data["小字・丁目"].match(/^(\d+)丁目$/);
  if (chome && !/丁/.test(data["町域"] + typed))
    readings.push({
      ...data,
      "小字・丁目": "",
      番地: chome[1],
      号: [data["番地"], data["号"]].filter(Boolean).join("-"),
      second: true,
    });
  const found = (
    await Promise.all(
      readings.map(async (r) => {
        const s = await locate(r);
        return (
          s && {
            ...s,
            second: r.second,
            key: 正規化(r["都道府県"] + r["市区町村"]),
          }
        );
      }),
    )
  ).filter(Boolean);
  const first = found[0],
    sure = first?.pin && !first.unsure && data["号"],
    kept = [];
  for (const s of found) {
    if (
      s.second &&
      (!s.pin ||
        (s.unsure && sure) ||
        kept.some(
          (k) =>
            k.pin && Math.hypot(s.x - k.x, s.y - k.y) < metersToWorld(200, s.y),
        ))
    )
      continue;
    if (s.second && data["町域"].startsWith("大字")) kept.unshift(s);
    else kept.push(s);
  }
  return kept;
}
let files, base, initializing;
async function setup() {
  const [index, areas] = await Promise.all(
    ["files.json", "areas.json"].map(async (path) => (await get(path)).json()),
  );
  files = index;
  base = {
    shapes: areas.map(([pref, city, boxes]) => ({
      pref,
      city,
      key: 正規化(pref + city),
      polygons: boxes.map((box) => ({ box })),
    })),
  };
}
self.onmessage = async ({ data: { id, typed } }) => {
  try {
    const result = 解析(typed);
    postMessage({ id, result });
    if (!result["都道府県"]) return;
    try {
      await (initializing ??= setup());
    } catch (e) {
      initializing = null;
      throw e;
    }
    const spots = await findSpots(result, typed);
    postMessage({
      id,
      spots: spots.map(({ box, text, pin }) => ({ box, text, pin })),
    });
  } catch (e) {
    console.error(e);
    postMessage({
      id,
      message: "住所の解析または位置データの読み込みに失敗しました。",
    });
  }
};
