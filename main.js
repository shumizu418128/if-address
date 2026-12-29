import L from "leaflet";
import "leaflet/dist/leaflet.css";
const samples = [
  "札幌市中央区大通西25丁目",
  "府中市宮西町2-24",
  "府中市府川町315",
  "東京都千代田区三番町6-2",
  "堺市北区新金岡町4-1-8",
  "愛媛県松山市北条辻甲123番地4",
  "東京都品川区東五反田2丁目22番9号",
  "浦安市舞浜2-11",
  "大阪市中央区上町A-12",
  "大阪市中央区久太郎町4丁目渡辺3",
];
const q = document.getElementById("q"),
  out = document.getElementById("out"),
  error = document.getElementById("error");
let latest = 0;
function show(data) {
  const section = document.createElement("section"),
    dl = document.createElement("dl");
  if (data["場所"]) {
    const h2 = document.createElement("h2");
    h2.textContent = data["場所"];
    section.append(h2);
  }
  for (const [k, v] of Object.entries(data)) {
    if (k === "場所" || k === "別の読み方") continue;
    const dt = document.createElement("dt"),
      dd = document.createElement("dd");
    dt.textContent = k;
    dd.textContent = v;
    if (k === "注意" || k === "町域の候補") dd.className = "note";
    dl.append(dt, dd);
  }
  section.append(dl);
  return section;
}
const place = document.getElementById("place"),
  where = document.getElementById("where"),
  mapBox = document.getElementById("mapBox");
const tiles = document.querySelector("#tiles");
const map = L.map("map", { maxZoom: 19 });
const markers = L.layerGroup().addTo(map);
L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
  maxZoom: 19,
  attribution:
    '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
})
  .on(
    "tileerror",
    () =>
      (tiles.textContent =
        "地図画像を取得できませんでした。接続を確認してください。"),
  )
  .on("tileload", () => (tiles.textContent = ""))
  .addTo(map);
new ResizeObserver(() => map.invalidateSize()).observe(mapBox);
function render(spots) {
  mapBox.hidden = !spots.length;
  where.textContent =
    spots.map((s) => s.text).join(" ／ ") || "場所を特定できませんでした";
  if (!spots.length) return;
  map.invalidateSize();
  markers.clearLayers();
  const bounds = L.latLngBounds([]);
  const point = (x, y) =>
    L.CRS.EPSG3857.pointToLatLng(L.point(x * 256, y * 256), 0);
  for (const {
    box: [x, y, u, v],
    text,
    pin,
  } of spots) {
    const start = point(x, y);
    bounds.extend(start).extend(point(u, v));
    const label = document.createElement("span");
    label.textContent = text;
    if (pin)
      L.circleMarker(start, {
        radius: 9,
        color: "white",
        weight: 3,
        fillColor: "#d6336c",
        fillOpacity: 1,
      })
        .bindTooltip(label)
        .addTo(markers);
  }
  map.fitBounds(bounds, { padding: [24, 24], maxZoom: 17, animate: false });
}
const worker = new Worker("./worker.js");
worker.onerror = () =>
  (error.textContent = "解析プログラムを読み込めませんでした。");
worker.onmessage = ({ data: { id, result, spots, message } }) => {
  if (id !== latest) return;
  if (message) {
    error.textContent = message;
    place.hidden = true;
    return;
  }
  if (result) {
    error.textContent = "";
    out.replaceChildren(
      ...[result, result["別の読み方"]].filter(Boolean).map(show),
    );
    place.hidden = !result["都道府県"];
    where.textContent = "位置を確認中…";
  } else render(spots);
};
let lastInput;
function run(force = false) {
  const typed = q.value.trim();
  if (!force && typed === lastInput) return;
  lastInput = typed;
  const id = ++latest;
  place.hidden = mapBox.hidden = true;
  out.replaceChildren();
  error.textContent = "";
  if (typed) worker.postMessage({ id, typed });
}
const picker = document.querySelector("#samples");
picker.append(...samples.map((s) => new Option(s, s)));
picker.onchange = () => {
  q.value = picker.value;
  picker.value = "";
  run();
};
// IME の変換途中も解析し、確定時に同じ値が届いたら重複を省く。
for (const event of ["input", "compositionend", "change", "keyup"]) {
  q.addEventListener(event, () => run());
}
q.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && !event.repeat) run(true);
});
window.addEventListener("pageshow", () => run());
q.value = samples[6];
run();
