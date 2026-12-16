/* SO-ARM · animazioni fatte con Motion (motion.dev), caricate da main.js a pagina pronta.
   Due cose sole, tutte e due spiegano qualcosa:
   1. il grafico di un episodio vero nel passo "Registrare" (dati in assets/data/episodio.json);
   2. la linea del tempo del "Percorso" che si disegna fino a dove siamo arrivati.
   Se questo file non si carica la pagina resta completa: al posto del grafico c'è la tabella
   e la linea del tempo è già disegnata. */
import { animate, inView, stagger } from "./vendor/motion.min.js";

const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const EASE = [0.2, 0.7, 0.2, 1];      // la stessa curva di --ease nel CSS
const REVEAL = [0.85, 0, 0.15, 1];    // il grafico si scopre da sinistra a destra
const SVG = "http://www.w3.org/2000/svg";

export function init() {
  roadmap();
  document.querySelectorAll("[data-episode]").forEach(episode);
}

/* Percorso ---------------------------------------------------------------- */
function roadmap() {
  const ol = document.querySelector(".roadmap");
  if (!ol || reduce) return;
  ol.classList.add("is-anim");
  inView(ol, () => {
    const vertical = window.matchMedia("(max-width: 640px)").matches;
    const dots = ol.querySelectorAll(".phase-dot");
    const lines = ol.querySelectorAll(".phase-line");
    const a = animate(dots, { transform: ["scale(0)", "scale(1)"] },
      { duration: 0.35, ease: EASE, delay: stagger(0.18, { startDelay: 0.2 }) });
    const b = animate(lines, { transform: vertical ? ["scaleY(0)", "scaleY(1)"] : ["scaleX(0)", "scaleX(1)"] },
      { duration: 0.3, ease: "linear", delay: stagger(0.18, { startDelay: 0.35 }) });
    Promise.all([a.finished, b.finished]).then(() => ol.classList.remove("is-anim"), () => ol.classList.remove("is-anim"));
  }, { amount: 0.3 });
}

/* Grafico di un episodio -------------------------------------------------- */
// Cinque giunti in toni neutri, la pinza in arancione: è lei che racconta il gesto.
const TONI = ["#c3cce0", "#a3afca", "#8593b6", "#6b7aa1", "#56658d"];

function el(name, attrs, parent) {
  const n = document.createElementNS(SVG, name);
  for (const k in attrs) n.setAttribute(k, attrs[k]);
  if (parent) parent.appendChild(n);
  return n;
}

function episode(box) {
  const stepper = box.closest("[data-stepper]") || box;
  let avviato = false;
  // i dati (4 KB) si scaricano solo quando "Come funziona" si avvicina
  inView(stepper, () => {
    if (avviato) return;
    avviato = true;
    fetch(box.dataset.episode)
      .then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then((data) => {
        draw(box, data, true);
        // passando da schermo largo a stretto (o viceversa) si ridisegna con le proporzioni giuste
        window.matchMedia("(max-width: 640px)").addEventListener("change", () => {
          const vecchio = box.querySelector(".episode-chart");
          vecchio.replaceWith(vecchio.cloneNode(false)); // via anche i vecchi ascoltatori
          box.querySelector(".episode-legend").textContent = "";
          draw(box, data, false);
        });
      })
      .catch((err) => { if (window.console) console.warn("Grafico non disponibile:", err); });
  }, { margin: "0px 0px 600px 0px" });
}

function draw(box, data, anima) {
  const text = JSON.parse(box.dataset.text || "{}");
  const nomi = text.joints || data.giunti;
  const lang = document.documentElement.lang || "it";
  const fmt1 = new Intl.NumberFormat(lang, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const fmt0 = new Intl.NumberFormat(lang, { maximumFractionDigits: 0 });

  const pts = data.dati;
  const dt = data.passo / data.fps;
  const durata = (pts.length - 1) * dt;
  // su telefono un disegno più stretto, così le scritte restano leggibili
  const narrow = window.matchMedia("(max-width: 640px)").matches;
  const W = narrow ? 340 : 640, H = narrow ? 250 : 236, M = { l: 36, r: 10, t: 18, b: 28 };
  const x = (t) => M.l + (t / durata) * (W - M.l - M.r);
  const y = (v) => M.t + (1 - (v + 100) / 200) * (H - M.t - M.b);
  const KEY = pts[0].length - 1; // l'ultima colonna è la pinza

  const chart = box.querySelector(".episode-chart");
  const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": text.aria || "" });

  // griglia e assi
  const grid = el("g", { class: "episode-grid" }, svg);
  const axis = el("g", { class: "episode-axis", "aria-hidden": "true" }, svg);
  [-100, -50, 0, 50, 100].forEach((v) => {
    el("line", { x1: M.l, x2: W - M.r, y1: y(v), y2: y(v), class: v === 0 ? "is-zero" : "" }, grid);
    if (v % 100 === 0) {
      const t = el("text", { x: M.l - 8, y: y(v) + 4, "text-anchor": "end" }, axis);
      t.textContent = fmt0.format(v);
    }
  });
  for (let s = 0; s <= durata; s += 2) {
    const t = el("text", { x: x(s), y: H - 8, "text-anchor": s === 0 ? "start" : "middle" }, axis);
    t.textContent = s === 0 ? "0 s" : fmt0.format(s);
  }

  // le sei linee
  const series = el("g", { class: "episode-series" }, svg);
  const paths = nomi.map((_, j) => {
    let d = "";
    pts.forEach((p, i) => { d += (i ? "L" : "M") + x(i * dt).toFixed(1) + " " + y(p[j]).toFixed(1); });
    const path = el("path", { d, stroke: j === KEY ? "" : TONI[j % TONI.length] }, null);
    if (j === KEY) path.classList.add("is-key");
    return path;
  });
  // la pinza per ultima, così resta sopra le altre
  paths.forEach((p, j) => { if (j !== KEY) series.appendChild(p); });
  series.appendChild(paths[KEY]);

  // note sulla pinza: le stesse etichette tecniche del resto del sito
  const notes = el("g", { "aria-hidden": "true" }, svg);
  let fineSopra = -Infinity; // bordo destro dell'ultima etichetta messa sopra la linea
  const noteEls = (data.note_s || []).map((s, k) => {
    const i = Math.min(pts.length - 1, Math.round(s / dt));
    const px = x(i * dt), py = y(pts[i][KEY]);
    const label = (text.notes || [])[k] || "";
    const w = label.length * 6.7 + 14;
    const lx = Math.max(M.l, Math.min(W - M.r - w, px - w / 2));
    // se toccherebbe l'etichetta precedente, va sotto la linea
    const sotto = lx < fineSopra + 6;
    const ly = sotto ? py + 14 : py - 34;
    if (!sotto) fineSopra = lx + w;
    const g = el("g", { class: "episode-note" }, notes);
    el("line", { x1: px, x2: px, y1: sotto ? ly : ly + 20, y2: sotto ? py + 5 : py - 5, stroke: "rgba(255,255,255,0.35)", "stroke-width": 1 }, g);
    el("rect", { x: lx, y: ly, width: w, height: 20, rx: 5 }, g);
    const t = el("text", { x: lx + 7, y: ly + 14 }, g);
    t.textContent = label;
    el("circle", { cx: px, cy: py, r: 4.5 }, g);
    return g;
  });

  // cursore: linea verticale, un punto per linea, il tempo in alto
  const cursor = el("g", { class: "episode-cursor", "aria-hidden": "true" }, svg);
  const cLine = el("line", { y1: M.t - 6, y2: H - M.b }, cursor);
  const cTime = el("text", { y: M.t - 8, "text-anchor": "middle" }, cursor);
  const cDots = nomi.map((_, j) => el("circle", { r: j === KEY ? 4.5 : 3.5, fill: j === KEY ? "var(--orange)" : TONI[j % TONI.length] }, cursor));

  chart.appendChild(svg);

  // legenda: nome, colore e valore sotto il cursore; un clic mette in evidenza la linea
  const legend = box.querySelector(".episode-legend");
  const outs = nomi.map((nome, j) => {
    const li = document.createElement("li");
    const b = document.createElement("button");
    b.type = "button";
    b.setAttribute("aria-pressed", "false");
    if (j === KEY) b.classList.add("is-key");
    const sw = document.createElement("i");
    sw.style.background = j === KEY ? "var(--orange)" : TONI[j % TONI.length];
    const name = document.createElement("span");
    name.textContent = nome;
    const out = document.createElement("output");
    b.append(sw, name, out);
    b.addEventListener("click", () => {
      const on = b.getAttribute("aria-pressed") !== "true";
      legend.querySelectorAll("button").forEach((o) => o.setAttribute("aria-pressed", "false"));
      paths.forEach((p) => p.classList.remove("is-focus"));
      series.classList.toggle("has-focus", on);
      if (on) { b.setAttribute("aria-pressed", "true"); paths[j].classList.add("is-focus"); }
    });
    li.appendChild(b);
    legend.appendChild(li);
    return out;
  });

  function show(clientX) {
    const r = svg.getBoundingClientRect();
    const vx = ((clientX - r.left) / r.width) * W;
    const t = Math.max(0, Math.min(durata, ((vx - M.l) / (W - M.l - M.r)) * durata));
    const i = Math.round(t / dt);
    const cx = x(i * dt);
    cLine.setAttribute("x1", cx); cLine.setAttribute("x2", cx);
    cTime.setAttribute("x", Math.max(M.l + 16, Math.min(W - M.r - 16, cx)));
    cTime.textContent = fmt1.format(i * dt) + " s";
    pts[i].forEach((v, j) => {
      cDots[j].setAttribute("cx", cx);
      cDots[j].setAttribute("cy", y(v));
      outs[j].textContent = fmt0.format(v);
    });
    chart.classList.add("is-hover");
  }
  function hide() {
    chart.classList.remove("is-hover");
    outs.forEach((o) => { o.textContent = ""; });
  }
  chart.addEventListener("pointermove", (e) => show(e.clientX));
  chart.addEventListener("pointerdown", (e) => show(e.clientX));
  chart.addEventListener("pointerleave", hide);
  if (text.hint) chart.title = text.hint;

  box.classList.add("is-ready");

  // ingresso: le linee si scoprono da sinistra, poi compaiono le note
  if (reduce || !anima) return;
  series.style.clipPath = "inset(0 100% 0 0)";
  noteEls.forEach((g) => { g.style.opacity = "0"; });
  inView(chart, () => {
    animate(series, { clipPath: ["inset(0 100% 0 0)", "inset(0 0% 0 0)"] }, { duration: 1.1, ease: REVEAL })
      .finished.then(() => { series.style.clipPath = ""; }, () => {});
    noteEls.forEach((g, k) => {
      animate(g, { opacity: [0, 1], transform: ["translateY(4px)", "translateY(0)"] },
        { duration: 0.35, ease: EASE, delay: 0.35 + (data.note_s[k] / durata) * 0.9 })
        .finished.then(() => { g.style.opacity = ""; }, () => {});
    });
  }, { amount: 0.4 });
}
