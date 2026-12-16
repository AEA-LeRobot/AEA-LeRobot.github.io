/* SO-ARM · AEA Politecnico di Milano
   Tutto è facoltativo: senza JavaScript il sito resta completo e leggibile. */
(function () {
  "use strict";

  var root = document.documentElement;
  root.classList.remove("no-js");
  root.classList.add("js");

  var reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var scriptSrc = document.currentScript && document.currentScript.src;

  /* Header: trasparente in cima alla pagina, sfondo pieno appena si scorre - */
  // (prima restava trasparente per tutto l'hero: su telefono il testo gli passava sotto)
  // Si basa sulla posizione di scroll: funziona anche dopo un salto a un'ancora.
  var header = document.querySelector(".site-header");
  if (header) {
    var pendente = false;
    var aggiornaHeader = function () {
      pendente = false;
      header.classList.toggle("is-top", window.scrollY < 8);
    };
    var suScroll = function () {
      if (!pendente) { pendente = true; requestAnimationFrame(aggiornaHeader); }
    };
    window.addEventListener("scroll", suScroll, { passive: true });
    window.addEventListener("resize", suScroll);
    window.addEventListener("hashchange", aggiornaHeader);
    aggiornaHeader();
  }

  /* Menu su telefono ------------------------------------------------------ */
  var toggle = document.querySelector(".nav-toggle");
  var nav = document.getElementById("nav");
  function setMenu(open) {
    if (!toggle || !nav) return;
    toggle.setAttribute("aria-expanded", String(open));
    toggle.setAttribute("aria-label", open ? toggle.dataset.labelClose : toggle.dataset.labelOpen);
    nav.classList.toggle("is-open", open);
    header.classList.toggle("nav-open", open);
  }
  if (toggle && nav) {
    toggle.addEventListener("click", function () {
      setMenu(toggle.getAttribute("aria-expanded") !== "true");
    });
    nav.addEventListener("click", function (e) {
      if (e.target.closest("a")) setMenu(false);
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && nav.classList.contains("is-open")) {
        setMenu(false);
        toggle.focus();
      }
    });
    window.matchMedia("(min-width: 961px)").addEventListener("change", function (e) {
      if (e.matches) setMenu(false);
    });
  }

  /* Cambio lingua: si resta nella stessa sezione -------------------------- */
  var SEZIONI = [ // italiano, inglese
    ["top", "top"], ["progetto", "project"], ["oggi", "today"], ["come-funziona", "how-it-works"],
    ["tecnologie", "technology"], ["percorso", "journey"], ["eventi", "events"], ["partecipa", "get-involved"],
    ["unisciti", "join"], ["sponsor", "sponsor"], ["contatti", "contact"]
  ];
  document.querySelectorAll(".lang-switch a[hreflang]").forEach(function (a) {
    a.addEventListener("click", function () {
      var verso = a.getAttribute("hreflang") === "en" ? 1 : 0;
      var qui = null;
      // l'ultima sezione il cui inizio è sopra il 40% dello schermo
      SEZIONI.forEach(function (coppia) {
        var el = document.getElementById(coppia[1 - verso]);
        if (el && el.getBoundingClientRect().top < window.innerHeight * 0.4) qui = coppia[verso];
      });
      var base = a.getAttribute("href").split("#")[0];
      a.setAttribute("href", qui && qui !== "top" ? base + "#" + qui : base);
    });
  });

  /* Voce di menu attiva mentre si scorre ---------------------------------- */
  var links = Array.prototype.slice.call(document.querySelectorAll('.nav-list a[href^="#"]'));
  if (links.length && "IntersectionObserver" in window) {
    var byId = {};
    links.forEach(function (a) { byId[a.getAttribute("href").slice(1)] = a; });
    var spy = new IntersectionObserver(
      function (entries) {
        entries.forEach(function (entry) {
          if (!entry.isIntersecting) return;
          links.forEach(function (a) { a.removeAttribute("aria-current"); });
          var a = byId[entry.target.id];
          if (a) a.setAttribute("aria-current", "true");
        });
      },
      { rootMargin: "-45% 0px -50% 0px" }
    );
    Object.keys(byId).forEach(function (id) {
      var el = document.getElementById(id);
      if (el) spy.observe(el);
    });
    // sopra il titolo iniziale nessuna voce resta evidenziata
    var heroEl = document.querySelector(".hero");
    if (heroEl) spy.observe(heroEl);
  }

  /* Schede "Come funziona" (pattern ARIA tabs) ---------------------------- */
  document.querySelectorAll("[data-stepper]").forEach(function (stepper) {
    var tabs = Array.prototype.slice.call(stepper.querySelectorAll('[role="tab"]'));
    var panels = tabs.map(function (t) { return document.getElementById(t.getAttribute("aria-controls")); });

    function select(i, focus) {
      tabs.forEach(function (t, j) {
        var on = i === j;
        t.setAttribute("aria-selected", String(on));
        t.tabIndex = on ? 0 : -1;
        panels[j].hidden = !on;
      });
      if (focus) tabs[i].focus();
      // su telefono porta in vista la scheda scelta
      tabs[i].scrollIntoView({ block: "nearest", inline: "nearest", behavior: reduceMotion ? "auto" : "smooth" });
    }

    tabs.forEach(function (tab, i) {
      tab.addEventListener("click", function () { select(i, false); });
      tab.addEventListener("keydown", function (e) {
        var next = null;
        if (e.key === "ArrowDown" || e.key === "ArrowRight") next = (i + 1) % tabs.length;
        if (e.key === "ArrowUp" || e.key === "ArrowLeft") next = (i - 1 + tabs.length) % tabs.length;
        if (e.key === "Home") next = 0;
        if (e.key === "End") next = tabs.length - 1;
        if (next !== null) {
          e.preventDefault();
          select(next, true);
        }
      });
    });

    // pulsanti "passo successivo" dentro i pannelli
    stepper.querySelectorAll("[data-next]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var current = tabs.findIndex(function (t) { return t.getAttribute("aria-selected") === "true"; });
        select((current + 1) % tabs.length, true);
      });
    });
  });

  /* Video: parte solo quando è visibile, si ferma quando esce ------------ */
  document.querySelectorAll("video[data-autoplay]").forEach(function (video) {
    if (reduceMotion || !("IntersectionObserver" in window)) return; // restano i controlli normali
    var btn = video.parentNode.querySelector(".video-toggle");
    var userPaused = false;
    video.removeAttribute("controls");

    function setButton(paused) {
      if (!btn) return;
      btn.classList.toggle("is-paused", paused);
      btn.setAttribute("aria-label", paused ? btn.dataset.labelPlay : btn.dataset.labelPause);
    }
    function play() {
      var p = video.play();
      if (p && p.catch) p.catch(function (e) { if (e && e.name === "AbortError") return; /* fermato mentre partiva: riparte quando torna visibile */ video.setAttribute("controls", ""); if (btn) btn.hidden = true; });
    }
    if (btn) {
      btn.hidden = false;
      btn.addEventListener("click", function () {
        userPaused = !video.paused;
        if (video.paused) play(); else video.pause();
      });
      video.addEventListener("play", function () { setButton(false); });
      video.addEventListener("pause", function () { setButton(true); });
    }
    new IntersectionObserver(function (entries) {
      if (entries[0].isIntersecting) { if (!userPaused) play(); }
      else if (!video.paused) video.pause();
    }, { threshold: 0.35 }).observe(video);
  });

  /* Comparsa allo scroll -------------------------------------------------- */
  var reveals = document.querySelectorAll(".reveal");
  if (!reduceMotion && "IntersectionObserver" in window) {
    var io = new IntersectionObserver(
      function (entries) {
        entries.forEach(function (entry) {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-visible");
            io.unobserve(entry.target);
          }
        });
      },
      { rootMargin: "0px 0px -8% 0px", threshold: 0.08 }
    );
    reveals.forEach(function (el) { io.observe(el); });
  } else {
    reveals.forEach(function (el) { el.classList.add("is-visible"); });
  }

  /* Moduli caricati a pagina pronta (3D e animazioni) -------------------- */
  // Stessa versione di main.js, per non usare copie vecchie in cache.
  function caricaModulo(nome) {
    var u = new URL(nome, scriptSrc);
    u.search = new URL(scriptSrc).search;
    return new Function("u", "return import(u)")(u.href);
  }
  function aPaginaPronta(fn) {
    var quando = function () {
      if ("requestIdleCallback" in window) requestIdleCallback(fn, { timeout: 2000 });
      else setTimeout(fn, 300);
    };
    if (document.readyState === "complete") quando();
    else window.addEventListener("load", quando);
  }

  /* Grafico dell'episodio e linea del tempo (Motion) --------------------- */
  if (scriptSrc && "IntersectionObserver" in window && (document.querySelector("[data-episode]") || document.querySelector(".roadmap"))) {
    aPaginaPronta(function () {
      caricaModulo("anim.js")
        .then(function (m) { m.init(); })
        .catch(function (err) { if (window.console) console.warn("Animazioni non disponibili:", err); });
    });
  }

  /* Braccio 3D nella pagina iniziale ------------------------------------ */
  // Lo script in <head> aggiunge "arm3d-wait" quando il 3D può partire: la foto resta nascosta
  // e al suo posto c'è un segnaposto con l'avanzamento. Se il 3D non parte, compare la foto.
  // Senza WebGL, col risparmio dati o senza JavaScript si vede subito la foto.
  var stage = document.querySelector("[data-arm3d]");
  function webglOk() {
    try {
      var c = document.createElement("canvas");
      return !!(window.WebGLRenderingContext && (c.getContext("webgl2") || c.getContext("webgl")));
    } catch (e) { return false; }
  }
  function mostraFoto() { root.classList.remove("arm3d-wait"); }
  var saveData = navigator.connection && navigator.connection.saveData;
  if (stage && scriptSrc && !saveData && webglOk()) {
    var barra = stage.querySelector(".arm3d-loading");
    // se dopo 15 secondi non è ancora pronto, intanto si mostra la foto
    var scadenza = setTimeout(mostraFoto, 15000);
    caricaModulo("arm3d.js")
      .then(function (m) {
        return m.init(stage, {
          onProgress: function (p) { if (barra) barra.style.setProperty("--carico", p.toFixed(3)); }
        });
      })
      .then(function () { clearTimeout(scadenza); stage.classList.add("is-3d"); })
      .catch(function (err) {
        clearTimeout(scadenza);
        mostraFoto();
        if (window.console) console.warn("Braccio 3D non disponibile:", err);
      });
  } else {
    mostraFoto();
  }

  /* Anno nel footer ------------------------------------------------------- */
  document.querySelectorAll("[data-year]").forEach(function (el) {
    el.textContent = new Date().getFullYear();
  });
})();
