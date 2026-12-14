// The three pets, as original SVG drawings. Each draw() takes an SVG
// element builder s(tag, attrs, ...children), so the same drawings work in
// the page, in the popup and in the Node tests.
// Drawn facing left; content.js mirrors them to face right.
// Parts the CSS animates: .leg-a/.leg-b (walking), .tail (wagging),
// .eyes-open/.eyes-shut (sleeping), .mouth/.mouth-happy (petting).

const CP_INK = "#2b2b2b";

function cpFace(s, { eyes = [[36, 44], [52, 44]], cheeks = [[30, 52], [58, 52]] } = {}) {
  return [
    s("g", { class: "eyes-open" },
      ...eyes.flatMap(([x, y]) => [
        s("circle", { cx: x, cy: y, r: 3.6, fill: CP_INK }),
        s("circle", { cx: x + 1.2, cy: y - 1.3, r: 1.1, fill: "#fff" })
      ])),
    s("g", { class: "eyes-shut" },
      ...eyes.map(([x, y]) => s("path", { d: `M${x - 4} ${y + 1} q4 3 8 0`, stroke: CP_INK, "stroke-width": 2.4, fill: "none", "stroke-linecap": "round" }))),
    ...cheeks.map(([x, y]) => s("ellipse", { cx: x, cy: y, rx: 4, ry: 2.5, fill: "#f28b96", opacity: 0.6 }))
  ];
}

function cpLegs(s, color) {
  return [30, 40, 56, 66].map((x, i) =>
    s("rect", { class: i % 2 ? "leg-b" : "leg-a", x, y: 78, width: 9, height: 15, rx: 4.5, fill: color }));
}

const CP_PETS = {
  billi: {
    name: "Billi",
    kind: "cat",
    emoji: "🐈",
    draw: (s) => s("svg", { viewBox: "0 0 100 100", class: "art", "aria-hidden": "true" },
      s("path", { class: "tail", d: "M74 72 C94 70 96 48 86 42", stroke: "#f4a259", "stroke-width": 8, fill: "none", "stroke-linecap": "round" }),
      ...cpLegs(s, "#e08a3c"),
      s("ellipse", { cx: 50, cy: 70, rx: 27, ry: 18, fill: "#f4a259" }),
      s("ellipse", { cx: 50, cy: 76, rx: 14, ry: 8, fill: "#fbd3a5" }),
      s("path", { d: "M26 34 L23 13 L41 26 Z", fill: "#f4a259" }),
      s("path", { d: "M62 34 L65 13 L47 26 Z", fill: "#f4a259" }),
      s("path", { d: "M28 29 L27 19 L35 25 Z", fill: "#f7a1a8" }),
      s("path", { d: "M60 29 L61 19 L53 25 Z", fill: "#f7a1a8" }),
      s("circle", { cx: 44, cy: 44, r: 22, fill: "#f4a259" }),
      s("path", { d: "M44 23 v6 M38 24 l1.5 5 M50 24 l-1.5 5", stroke: "#e08a3c", "stroke-width": 2.5, "stroke-linecap": "round" }),
      ...cpFace(s),
      s("path", { d: "M41.5 50 h5 l-2.5 3 Z", fill: "#e5737a" }),
      s("path", { class: "mouth", d: "M40 55 q2 3 4 0 q2 3 4 0", stroke: CP_INK, "stroke-width": 1.8, fill: "none", "stroke-linecap": "round" }),
      s("path", { class: "mouth-happy", d: "M39 54 q5 8 10 0 Z", fill: "#c2414b" }),
      s("path", { d: "M20 50 l11 1.5 M20 56 l11 -1 M57 51.5 l11 -1.5 M57 55 l11 1", stroke: CP_INK, "stroke-width": 1.2, opacity: 0.55, "stroke-linecap": "round" })
    )
  },

  moti: {
    name: "Moti",
    kind: "pup",
    emoji: "🐕",
    draw: (s) => s("svg", { viewBox: "0 0 100 100", class: "art", "aria-hidden": "true" },
      s("path", { class: "tail", d: "M74 64 q13 -8 9 -20", stroke: "#cfa56b", "stroke-width": 7, fill: "none", "stroke-linecap": "round" }),
      ...cpLegs(s, "#cfa56b"),
      s("ellipse", { cx: 50, cy: 70, rx: 27, ry: 18, fill: "#e9c891" }),
      s("ellipse", { cx: 63, cy: 66, rx: 9, ry: 6.5, fill: "#a9744f" }),
      s("circle", { cx: 44, cy: 44, r: 22, fill: "#e9c891" }),
      s("ellipse", { cx: 52, cy: 42, rx: 7.5, ry: 6.5, fill: "#a9744f" }),
      s("ellipse", { cx: 23, cy: 46, rx: 7, ry: 14, fill: "#8c5a3c", transform: "rotate(18 23 46)" }),
      s("ellipse", { cx: 65, cy: 46, rx: 7, ry: 14, fill: "#8c5a3c", transform: "rotate(-18 65 46)" }),
      ...cpFace(s),
      s("ellipse", { cx: 44, cy: 54, rx: 9, ry: 6, fill: "#f6e3bf" }),
      s("ellipse", { cx: 44, cy: 50.5, rx: 4, ry: 3, fill: CP_INK }),
      s("path", { class: "mouth", d: "M40 56 q2 2.5 4 0 q2 2.5 4 0", stroke: CP_INK, "stroke-width": 1.8, fill: "none", "stroke-linecap": "round" }),
      s("path", { class: "mouth-happy", d: "M40.5 56 q3.5 10 7 0 Z", fill: "#ef6f7b" })
    )
  },

  bhoot: {
    name: "Bhoot",
    kind: "ghost",
    emoji: "👻",
    draw: (s) => s("svg", { viewBox: "0 0 100 100", class: "art", "aria-hidden": "true" },
      s("ellipse", { cx: 19, cy: 60, rx: 5, ry: 8, fill: "#eef0ff", stroke: "#c9cbe8", "stroke-width": 2 }),
      s("ellipse", { cx: 81, cy: 60, rx: 5, ry: 8, fill: "#eef0ff", stroke: "#c9cbe8", "stroke-width": 2 }),
      s("path", { d: "M22 50 C22 20 78 20 78 50 L78 84 q-7 8 -14 0 q-7 8 -14 0 q-7 8 -14 0 q-7 8 -14 0 Z",
        fill: "#f6f7ff", stroke: "#c9cbe8", "stroke-width": 2, "stroke-linejoin": "round" }),
      ...cpFace(s, { eyes: [[40, 50], [58, 50]], cheeks: [[33, 58], [65, 58]] }),
      s("ellipse", { class: "mouth", cx: 49, cy: 63, rx: 3, ry: 4, fill: CP_INK }),
      s("path", { class: "mouth-happy", d: "M43 60 q6 9 12 0 Z", fill: "#c2414b" })
    )
  }
};

if (typeof module !== "undefined") module.exports = { CP_PETS };
