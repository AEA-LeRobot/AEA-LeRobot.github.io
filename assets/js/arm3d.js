/* Braccio SO-101 in 3D per la pagina iniziale.
   - all'apertura si monta da solo, poi segue il puntatore (si muove "vivo")
   - trascinandolo ruota e, più lo trascini, più si smonta: i gruppi si staccano in cascata,
     dalla base verso la pinza, come in un disegno esploso
   - smontato, mostra i pezzi principali con un numero e una linea di richiamo;
     passando sopra un pezzo col mouse, il pezzo si illumina e la sua etichetta si accende
   - lasciato stare, si rimonta da solo; il pulsante "Smontalo" lo tiene smontato
   Geometria: assets/3d/so101.{json,bin}, ricavati dai file ufficiali dell'SO-101
   a partire dai file ufficiali di The Robot Studio (Apache-2.0). */

let THREE; // caricato insieme al modello, così libreria e modello scendono in parallelo

const COLORI = {
  stampato: { color: 0xeceae4, roughness: 0.62, metalness: 0.0 },
  servo: { color: 0x1a1d24, roughness: 0.38, metalness: 0.15 },
  accento: { color: 0xf47b20, roughness: 0.5, metalness: 0.0 },
  elettronica: { color: 0x2b303b, roughness: 0.35, metalness: 0.2 },
};

/* posa di partenza (radianti) */
const POSA = { shoulder_pan: 0.0, shoulder_lift: 0.6, elbow_flex: -0.5, wrist_flex: 1.3, wrist_roll: 0.0, gripper: 0.35 };

/* etichette: pezzo (nome STL) -> chiave del testo, nell'ordine in cui vengono numerate */
const ETICHETTE = {
  base_so101_v2: "base",
  sts3215_03a_v1: "servo",
  upper_arm_so101_v1: "upper",
  under_arm_so101_v1: "lower",
  wrist_roll_pitch_so101_v2: "wrist",
  moving_jaw_so101_v1: "gripper",
  wrist_camera_so101_v1: "camera",
};
const ORDINE = ["base", "servo", "upper", "lower", "wrist", "gripper", "camera"];
// a quale etichetta appartiene un pezzo quando ci passi sopra (anche i servo senza squadretta)
const chiaveDi = (nome) => ETICHETTE[nome] || (nome.startsWith("sts3215") ? "servo" : null);

const MONTAGGIO_S = 1.6;   // durata del montaggio iniziale
const CASCATA = 0.07;      // ritardo tra un gruppo e il successivo nello smontaggio

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const easeOut = (x) => 1 - Math.pow(1 - x, 3);

function eulerURDF(rpy) {
  // URDF: R = Rz(yaw) * Ry(pitch) * Rx(roll)  ->  three.js ordine "ZYX"
  return new THREE.Euler(rpy[0], rpy[1], rpy[2], "ZYX");
}

function geometria(m, buf) {
  const pos16 = new Int16Array(buf, m.pos, m.nv * 3);
  const pos = new Float32Array(m.nv * 3);
  for (let i = 0; i < m.nv; i++) {
    for (let k = 0; k < 3; k++) {
      pos[i * 3 + k] = m.min[k] + ((pos16[i * 3 + k] + 32768) / 65535) * m.scala[k];
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.BufferAttribute(new Int8Array(buf, m.nor, m.nv * 3), 3, true));
  g.setIndex(new THREE.BufferAttribute(new Uint16Array(buf, m.idx, m.nt * 3), 1));
  g.computeBoundingBox();
  return g;
}

function ombraTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const x = c.getContext("2d");
  const g = x.createRadialGradient(128, 128, 0, 128, 128, 128);
  g.addColorStop(0, "rgba(0,0,0,0.55)");
  g.addColorStop(0.45, "rgba(0,0,0,0.22)");
  g.addColorStop(1, "rgba(0,0,0,0)");
  x.fillStyle = g;
  x.fillRect(0, 0, 256, 256);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/* piatto girevole graduato: un cerchio con una tacca ogni 5°, più lunga ogni 30° */
function pianoTexture() {
  const S = 1024, c = document.createElement("canvas");
  c.width = c.height = S;
  const x = c.getContext("2d");
  const R = S * 0.45;
  x.translate(S / 2, S / 2);
  x.strokeStyle = "#f47b20";
  x.lineCap = "round";
  x.lineWidth = 3;
  x.beginPath(); x.arc(0, 0, R, 0, Math.PI * 2); x.stroke();
  for (let gradi = 0; gradi < 360; gradi += 5) {
    const a = (gradi * Math.PI) / 180;
    const lungo = gradi % 30 === 0;
    const r1 = R - (lungo ? 34 : 14);
    x.lineWidth = lungo ? 4 : 2.5;
    x.globalAlpha = lungo ? 1 : 0.6;
    x.beginPath();
    x.moveTo(Math.cos(a) * r1, Math.sin(a) * r1);
    x.lineTo(Math.cos(a) * R, Math.sin(a) * R);
    x.stroke();
  }
  // il segno dello zero: un piccolo triangolo pieno
  x.globalAlpha = 1;
  x.fillStyle = "#f47b20";
  x.beginPath(); x.moveTo(R + 10, 0); x.lineTo(R + 34, -12); x.lineTo(R + 34, 12); x.closePath(); x.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/* scarica il file del modello segnando l'avanzamento */
async function scaricaConAvanzamento(url, avanza) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(url);
  const totale = Number(r.headers.get("content-length")) || 0;
  if (!r.body || !totale) { const b = await r.arrayBuffer(); avanza(1); return b; }
  // se il server comprime, content-length è più piccolo dei byte letti: si limita a 1
  const reader = r.body.getReader();
  const pezzi = [];
  let letti = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    pezzi.push(value);
    letti += value.length;
    avanza(Math.min(1, letti / totale));
  }
  const out = new Uint8Array(letti);
  let i = 0;
  for (const p of pezzi) { out.set(p, i); i += p.length; }
  avanza(1);
  return out.buffer;
}

export async function init(stage, opzioni = {}) {
  const base = stage.dataset.model;
  const testi = JSON.parse(stage.dataset.labels || "{}");
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const P = Object.assign({}, POSA);
  if (stage.dataset.posa) {
    const v = stage.dataset.posa.split(",").map(Number);
    ["shoulder_lift", "elbow_flex", "wrist_flex"].forEach((k, i) => { if (!isNaN(v[i])) P[k] = v[i]; });
  }

  /* avanzamento: un quarto la libreria, tre quarti il modello */
  let pLib = 0, pBin = 0;
  const segna = () => { if (opzioni.onProgress) opzioni.onProgress(0.25 * pLib + 0.75 * pBin); };
  const urlLib = new URL("./vendor/three.module.min.js", import.meta.url).href;
  const [lib, info, buf] = await Promise.all([
    import(urlLib).then((m) => { pLib = 1; segna(); return m; }),
    fetch(base + "so101.json").then((r) => { if (!r.ok) throw new Error("json"); return r.json(); }),
    scaricaConAvanzamento(base + "so101.bin", (p) => { pBin = p; segna(); }),
  ]);
  THREE = lib;

  /* --- renderer, scena, camera ------------------------------------------ */
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "low-power" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  const canvas = renderer.domElement;
  canvas.className = "arm3d-canvas";
  canvas.setAttribute("aria-hidden", "true");
  stage.querySelector(".arm3d-view").appendChild(canvas);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(28, 1, 0.01, 10);

  scene.add(new THREE.HemisphereLight(0xe4ebff, 0x1b2440, 1.35));
  const key = new THREE.DirectionalLight(0xfff4e8, 2.4);
  key.position.set(0.6, 1.0, 0.8);
  scene.add(key);
  const rim = new THREE.DirectionalLight(0xff9a4d, 1.5);
  rim.position.set(-0.8, 0.5, -0.9);
  scene.add(rim);
  const fill = new THREE.DirectionalLight(0x9fb4ff, 0.6);
  fill.position.set(-0.9, 0.2, 0.6);
  scene.add(fill);

  /* --- materiali e geometrie ------------------------------------------- */
  const mat = {}, matAcceso = {};
  for (const k in COLORI) {
    mat[k] = new THREE.MeshStandardMaterial(COLORI[k]);
    matAcceso[k] = new THREE.MeshStandardMaterial(Object.assign({}, COLORI[k], { emissive: 0xf47b20, emissiveIntensity: k === "accento" ? 0.25 : 0.4 }));
  }
  const geos = info.meshes.map((m) => geometria(m, buf));

  /* --- albero cinematico dall'URDF -------------------------------------- */
  // robot: da z-su (URDF) a y-su (three.js)
  const turntable = new THREE.Group();
  scene.add(turntable);
  const robot = new THREE.Group();
  robot.rotation.x = -Math.PI / 2;
  turntable.add(robot);

  const linkGroup = {};
  const parti = []; // { mesh, wrap, dir, nome, link, ruolo }
  for (const l of info.links) {
    const g = new THREE.Group();
    g.name = l.nome;
    linkGroup[l.nome] = g;
    for (const v of l.visivi) {
      const wrap = new THREE.Group();
      const ruolo = mat[v.ruolo] ? v.ruolo : "stampato";
      const mesh = new THREE.Mesh(geos[v.mesh], mat[ruolo]);
      mesh.position.fromArray(v.xyz);
      mesh.rotation.copy(eulerURDF(v.rpy));
      wrap.add(mesh);
      g.add(wrap);
      const p = { mesh, wrap, link: l.nome, nome: v.nome, ruolo, dir: new THREE.Vector3() };
      mesh.userData.parte = p;
      parti.push(p);
    }
  }

  const giunti = {}; // nome -> { rot, asse, spread, dir, figlio }
  const figli = new Set(info.joints.map((j) => j.figlio));
  for (const j of info.joints) {
    const spread = new THREE.Group(); // spostamento della vista esplosa
    const frame = new THREE.Group();
    frame.position.fromArray(j.xyz);
    frame.rotation.copy(eulerURDF(j.rpy));
    const rot = new THREE.Group();
    linkGroup[j.padre].add(spread);
    spread.add(frame);
    frame.add(rot);
    rot.add(linkGroup[j.figlio]);
    const lungh = Math.hypot(...j.xyz);
    const dir = lungh > 1e-6 ? new THREE.Vector3().fromArray(j.xyz).divideScalar(lungh) : new THREE.Vector3(0, 0, 1);
    giunti[j.nome] = { rot, asse: new THREE.Vector3().fromArray(j.asse).normalize(), spread, dir, tipo: j.tipo, min: j.min, max: j.max, figlio: j.figlio, padre: j.padre };
  }
  for (const nome in linkGroup) if (!figli.has(nome)) robot.add(linkGroup[nome]);

  /* profondità di ogni gruppo lungo la catena: serve per smontare in cascata */
  const profondita = {};
  const radici = Object.keys(linkGroup).filter((n) => !figli.has(n));
  radici.forEach((n) => { profondita[n] = 0; });
  for (let giro = 0; giro < 12; giro++) {
    for (const nome in giunti) {
      const g = giunti[nome];
      if (profondita[g.padre] != null) profondita[g.figlio] = profondita[g.padre] + 1;
    }
  }
  const maxProf = Math.max(1, ...Object.values(profondita));
  const passoCascata = Math.min(CASCATA, 0.5 / maxProf);
  const eLivello = (e, d) => smooth(d * passoCascata, d * passoCascata + (1 - maxProf * passoCascata), e);

  function posa(angoli) {
    for (const nome in giunti) {
      const g = giunti[nome];
      if (g.tipo !== "revolute") continue;
      let a = angoli[nome] || 0;
      if (g.min != null) a = Math.max(g.min, Math.min(g.max, a));
      g.rot.quaternion.setFromAxisAngle(g.asse, a);
    }
  }

  /* direzioni di smontaggio dei singoli pezzi: dal centro del loro gruppo verso fuori */
  posa(P);
  robot.updateMatrixWorld(true);
  const tmp = new THREE.Vector3();
  const centroLink = {};
  for (const p of parti) {
    const c = new THREE.Box3().setFromObject(p.mesh).getCenter(new THREE.Vector3());
    p.centroMondo = c;
    (centroLink[p.link] = centroLink[p.link] || []).push(c);
  }
  for (const p of parti) {
    const lista = centroLink[p.link];
    const media = lista.reduce((s, v) => s.add(v), new THREE.Vector3()).divideScalar(lista.length);
    tmp.copy(p.centroMondo).sub(media);
    if (lista.length === 1 || tmp.length() < 0.004) tmp.set(0, 0, 0);
    // porta la direzione nel sistema del link
    const inv = new THREE.Matrix4().copy(linkGroup[p.link].matrixWorld).invert();
    const a = media.clone().applyMatrix4(inv);
    const b = media.clone().add(tmp).applyMatrix4(inv);
    p.dir.copy(b.sub(a));
    if (p.dir.length() > 0) p.dir.normalize();
    // il centro del pezzo nel suo sistema, per proiettare le etichette senza ricalcolare il box
    p.centroLocale = new THREE.Box3().setFromBufferAttribute(p.mesh.geometry.attributes.position).getCenter(new THREE.Vector3());
  }

  /* inquadratura: centra il braccio montato */
  const box = new THREE.Box3().setFromObject(robot);
  const centro = box.getCenter(new THREE.Vector3());
  const raggio = box.getSize(new THREE.Vector3()).length() / 2;
  robot.position.sub(new THREE.Vector3(centro.x, box.min.y, centro.z));

  const ombra = new THREE.Mesh(
    new THREE.PlaneGeometry(raggio * 1.9, raggio * 1.9),
    new THREE.MeshBasicMaterial({ map: ombraTexture(), transparent: true, depthWrite: false })
  );
  ombra.rotation.x = -Math.PI / 2;
  ombra.position.y = 0.0005;
  scene.add(ombra);

  const piano = new THREE.Mesh(
    new THREE.PlaneGeometry(raggio * 1.62, raggio * 1.62),
    new THREE.MeshBasicMaterial({ map: pianoTexture(), transparent: true, opacity: 0.3, depthWrite: false })
  );
  piano.rotation.x = -Math.PI / 2;
  piano.position.y = 0.001;
  scene.add(piano);

  /* vista esplosa: i gruppi si allontanano lungo la catena, i pezzi dal centro del gruppo.
     Ogni gruppo parte un attimo dopo quello prima, così si smonta in cascata. */
  function applicaEsplosione(e) {
    for (const nome in giunti) {
      const g = giunti[nome];
      g.spread.position.copy(g.dir).multiplyScalar(0.062 * eLivello(e, profondita[g.figlio] || 0));
    }
    for (const p of parti) p.wrap.position.copy(p.dir).multiplyScalar(0.046 * eLivello(e, profondita[p.link] || 0));
  }

  /* inquadratura: sfera che contiene il braccio montato (e=0) e smontato (e=1) */
  function sfera(e) {
    applicaEsplosione(e);
    turntable.updateMatrixWorld(true);
    return new THREE.Box3().setFromObject(robot).getBoundingSphere(new THREE.Sphere());
  }
  const s1 = sfera(1), s0 = sfera(0);
  const cTmp = new THREE.Vector3(), dirCam = new THREE.Vector3();
  const az = THREE.MathUtils.degToRad(32), el = THREE.MathUtils.degToRad(14);
  dirCam.set(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));

  let W = 1, H = 1;
  function ridimensiona() {
    W = stage.clientWidth || 1; H = stage.clientHeight || 1;
    renderer.setSize(W, H, false);
    camera.aspect = W / H;
    camera.updateProjectionMatrix();
    for (const l of etichette) l.larghezza = 0; // da rimisurare
  }
  function inquadra(e, yaw) {
    const tanV = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
    cTmp.lerpVectors(s0.center, s1.center, e).applyAxisAngle(THREE.Object3D.DEFAULT_UP, yaw);
    const r = THREE.MathUtils.lerp(s0.radius, s1.radius * 0.94, e);
    const dist = (r * 0.9) / (tanV * Math.min(1, camera.aspect));
    camera.position.copy(dirCam).multiplyScalar(dist).add(cTmp);
    camera.lookAt(cTmp);
  }

  /* --- etichette con numero e linea di richiamo ------------------------- */
  const strato = stage.querySelector(".arm3d-labels");
  strato.textContent = "";
  const svgNS = "http://www.w3.org/2000/svg";
  const linee = document.createElementNS(svgNS, "svg");
  linee.setAttribute("class", "arm3d-leaders");
  strato.appendChild(linee);
  const etichette = [];
  for (const chiave of ORDINE) {
    const parte = parti.find((p) => ETICHETTE[p.nome] === chiave);
    if (!parte || !testi[chiave]) continue;
    const num = String(etichette.length + 1).padStart(2, "0");
    const el = document.createElement("span");
    el.className = "arm3d-label";
    el.innerHTML = '<span class="arm3d-label-num"></span><span class="arm3d-label-text"></span>';
    el.firstChild.textContent = num;
    el.lastChild.textContent = testi[chiave];
    strato.appendChild(el);
    const path = document.createElementNS(svgNS, "path");
    const dot = document.createElementNS(svgNS, "circle");
    dot.setAttribute("r", "3.5");
    linee.append(path, dot);
    etichette.push({ el, path, dot, parte, chiave, lato: 0, y: null, larghezza: 0 });
  }

  ridimensiona();
  inquadra(0, 0);

  /* --- interazione ------------------------------------------------------ */
  const stato = {
    yaw: -0.35, yawVel: 0, trascinato: 0, giu: false, ultimoX: 0, ultimoY: 0, rilascio: 0,
    bloccato: false, esploso: reduce ? 0 : 0.85, px: 0, py: 0, pxS: 0, pyS: 0,
    montaggio: !reduce, // all'apertura si monta da solo
    t0Montaggio: 0, sopra: null, mouseX: -1, mouseY: -1,
  };
  if (/[?&]smonta\b/.test(location.search)) { stato.bloccato = true; stato.montaggio = false; }
  const btn = stage.querySelector(".arm3d-toggle");
  const hint = stage.querySelector(".arm3d-hint");

  function aggiornaBottone() {
    if (!btn) return;
    btn.setAttribute("aria-pressed", String(stato.bloccato));
    btn.querySelector("span").textContent = stato.bloccato ? btn.dataset.labelOn : btn.dataset.labelOff;
  }
  if (btn) {
    btn.addEventListener("click", () => {
      stato.montaggio = false;
      stato.bloccato = !stato.bloccato;
      if (!stato.bloccato) stato.trascinato = 0;
      aggiornaBottone(); sveglia();
    });
    aggiornaBottone();
  }

  canvas.addEventListener("pointerdown", (e) => {
    stato.giu = true; stato.montaggio = false; stato.ultimoX = e.clientX; stato.ultimoY = e.clientY;
    try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
    stage.classList.add("is-dragging");
    if (hint) hint.classList.add("is-hidden");
    sveglia();
  });
  canvas.addEventListener("pointermove", (e) => {
    if (e.pointerType === "mouse") {
      const r = canvas.getBoundingClientRect();
      stato.mouseX = e.clientX - r.left; stato.mouseY = e.clientY - r.top;
    }
    if (!stato.giu) return;
    const dx = e.clientX - stato.ultimoX, dy = e.clientY - stato.ultimoY;
    stato.ultimoX = e.clientX; stato.ultimoY = e.clientY;
    stato.yawVel = dx * 0.006;
    stato.yaw += dx * 0.006;
    stato.trascinato = Math.min(420, stato.trascinato + Math.hypot(dx, dy));
  });
  canvas.addEventListener("pointerleave", () => { stato.mouseX = -1; });
  const fine = (e) => {
    if (!stato.giu) return;
    stato.giu = false; stato.rilascio = performance.now();
    stage.classList.remove("is-dragging");
    try { canvas.releasePointerCapture(e.pointerId); } catch (_) {}
  };
  canvas.addEventListener("pointerup", fine);
  canvas.addEventListener("pointercancel", fine);

  // il braccio "guarda" il puntatore quando è sopra la pagina iniziale
  const hero = stage.closest(".hero") || document.body;
  hero.addEventListener("pointermove", (e) => {
    if (e.pointerType !== "mouse") return;
    const r = stage.getBoundingClientRect();
    stato.px = Math.max(-1, Math.min(1, (e.clientX - (r.left + r.width / 2)) / (r.width * 1.2)));
    stato.py = Math.max(-1, Math.min(1, (e.clientY - (r.top + r.height / 2)) / (r.height * 1.2)));
    sveglia();
  });

  /* pezzo sotto il mouse, solo da smontato */
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const meshes = parti.map((p) => p.mesh);
  function accendi(parte) {
    if (stato.sopra === parte) return;
    if (stato.sopra) stato.sopra.mesh.material = mat[stato.sopra.ruolo];
    stato.sopra = parte;
    if (parte) parte.mesh.material = matAcceso[parte.ruolo];
    const k = parte ? chiaveDi(parte.nome) : null;
    for (const l of etichette) l.el.classList.toggle("is-active", l.chiave === k);
    stage.classList.toggle("is-pointing", !!parte);
  }

  /* --- ciclo di disegno (solo quando visibile) --------------------------- */
  let visibile = true, ultimo = performance.now(), raf = 0;
  const t0 = performance.now();
  const v3 = new THREE.Vector3();
  const MARGINE = 10, PASSO_Y = 28;

  function disponiEtichette(op) {
    if (op < 0.01) {
      for (const l of etichette) { l.el.style.opacity = "0"; l.path.style.opacity = "0"; l.dot.style.opacity = "0"; }
      return;
    }
    const cx = W / 2;
    const yMax = H - 56; // sopra i pulsanti in basso
    const lati = [[], []];
    for (const l of etichette) {
      v3.copy(l.parte.centroLocale).applyMatrix4(l.parte.mesh.matrixWorld).project(camera);
      l.px = (v3.x * 0.5 + 0.5) * W;
      l.py = (-v3.y * 0.5 + 0.5) * H;
      // cambia lato solo con un po' di margine, così non salta avanti e indietro
      if (l.lato === 0) l.lato = l.px < cx ? -1 : 1;
      else if (l.lato === -1 && l.px > cx + W * 0.08) l.lato = 1;
      else if (l.lato === 1 && l.px < cx - W * 0.08) l.lato = -1;
      if (!l.larghezza) l.larghezza = l.el.offsetWidth || 100;
      lati[l.lato === -1 ? 0 : 1].push(l);
    }
    for (const gruppo of lati) {
      gruppo.sort((a, b) => a.py - b.py);
      let prec = -Infinity;
      for (const l of gruppo) { l.yObj = Math.max(l.py, prec + PASSO_Y, MARGINE + 11); prec = l.yObj; }
      const sfora = prec - yMax;
      if (sfora > 0) {
        let succ = Infinity;
        for (let i = gruppo.length - 1; i >= 0; i--) { const l = gruppo[i]; l.yObj = Math.min(l.yObj - sfora, succ - PASSO_Y); succ = l.yObj; }
      }
    }
    for (const l of etichette) {
      l.y = l.y == null ? l.yObj : l.y + (l.yObj - l.y) * 0.3;
      const sinistra = l.lato === -1;
      const lx = sinistra ? MARGINE : W - MARGINE - l.larghezza;
      const bordo = sinistra ? lx + l.larghezza : lx;
      const gomito = bordo + (sinistra ? 16 : -16);
      l.el.style.opacity = String(op);
      l.el.style.transform = `translate(${lx.toFixed(1)}px, ${(l.y - 11).toFixed(1)}px)`;
      l.path.setAttribute("d", `M${l.px.toFixed(1)} ${l.py.toFixed(1)}L${gomito.toFixed(1)} ${l.y.toFixed(1)}L${bordo.toFixed(1)} ${l.y.toFixed(1)}`);
      l.path.style.opacity = String(op);
      l.dot.setAttribute("cx", l.px.toFixed(1));
      l.dot.setAttribute("cy", l.py.toFixed(1));
      l.dot.style.opacity = String(op);
    }
  }

  function frame(now) {
    raf = 0;
    const dt = Math.min(0.05, (now - ultimo) / 1000);
    ultimo = now;
    const t = (now - t0) / 1000;

    let obiettivo;
    if (stato.montaggio) {
      // montaggio iniziale: da smontato a montato, rallentando alla fine
      if (!stato.t0Montaggio) stato.t0Montaggio = now;
      const k = Math.min(1, (now - stato.t0Montaggio) / (MONTAGGIO_S * 1000));
      stato.esploso = 0.85 * (1 - easeOut(k));
      obiettivo = stato.esploso;
      if (k >= 1) stato.montaggio = false;
    } else {
      // dopo un po' che lo hai lasciato, si rimonta
      if (!stato.giu && !stato.bloccato && now - stato.rilascio > 1800) stato.trascinato *= Math.pow(0.12, dt);
      obiettivo = stato.bloccato ? 1 : smooth(0, 320, stato.trascinato);
      stato.esploso += (obiettivo - stato.esploso) * (1 - Math.pow(0.004, dt));
    }
    if (!stato.giu) { stato.yaw += stato.yawVel; stato.yawVel *= Math.pow(0.02, dt); }
    const e = stato.esploso;

    // posa: respiro + sguardo verso il puntatore (meno quando è smontato)
    stato.pxS += (stato.px - stato.pxS) * (1 - Math.pow(0.02, dt));
    stato.pyS += (stato.py - stato.pyS) * (1 - Math.pow(0.02, dt));
    const vivo = reduce ? 0 : 1 - e * 0.7;
    posa({
      shoulder_pan: P.shoulder_pan + vivo * (0.1 * Math.sin(t * 0.45) - stato.pxS * 0.55),
      shoulder_lift: P.shoulder_lift + vivo * (0.05 * Math.sin(t * 0.6 + 1) + stato.pyS * 0.18),
      elbow_flex: P.elbow_flex + vivo * (0.06 * Math.sin(t * 0.6 + 2) - stato.pyS * 0.12),
      wrist_flex: P.wrist_flex + vivo * (0.08 * Math.sin(t * 0.7) + stato.pyS * 0.3),
      wrist_roll: P.wrist_roll + vivo * 0.25 * Math.sin(t * 0.35),
      gripper: P.gripper + vivo * 0.25 * (0.5 + 0.5 * Math.sin(t * 0.9)),
    });

    applicaEsplosione(e);

    turntable.rotation.y = stato.yaw + (reduce ? 0 : 0.06 * Math.sin(t * 0.25));
    inquadra(e, turntable.rotation.y);
    piano.rotation.z = turntable.rotation.y; // il piatto graduato gira col braccio
    piano.material.opacity = 0.22 + 0.3 * e;
    ombra.scale.setScalar(1 + 0.35 * e);
    scene.updateMatrixWorld();

    // pezzo sotto il mouse (solo da smontato e mentre non lo trascini)
    if (e > 0.5 && !stato.giu && !stato.montaggio && stato.mouseX >= 0) {
      ndc.set((stato.mouseX / W) * 2 - 1, -(stato.mouseY / H) * 2 + 1);
      raycaster.setFromCamera(ndc, camera);
      const hit = raycaster.intersectObjects(meshes, false)[0];
      accendi(hit ? hit.object.userData.parte : null);
    } else accendi(null);

    renderer.render(scene, camera);

    // etichette: compaiono da smontato, non durante il montaggio iniziale
    stage.classList.toggle("is-exploded", e > 0.5);
    disponiEtichette(stato.montaggio ? 0 : smooth(0.35, 0.85, e));

    const fermo = !stato.giu && !stato.montaggio && Math.abs(obiettivo - e) < 0.001 && Math.abs(stato.yawVel) < 0.0001;
    if (visibile && !document.hidden && !(reduce && fermo)) raf = requestAnimationFrame(frame);
  }
  function sveglia() {
    if (!raf && visibile && !document.hidden) { ultimo = performance.now(); raf = requestAnimationFrame(frame); }
  }

  new IntersectionObserver((entries) => { visibile = entries[0].isIntersecting; if (visibile) sveglia(); }).observe(stage);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) sveglia(); });
  new ResizeObserver(() => { ridimensiona(); sveglia(); }).observe(stage);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { for (const l of etichette) l.larghezza = 0; });

  applicaEsplosione(stato.esploso);
  renderer.render(scene, camera);
  sveglia();
  return { renderer };
}
