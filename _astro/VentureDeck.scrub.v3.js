import { n as initDeck, t as makePlayer } from "./card-player.Brq6BNbH.js";

/*
 * Project deck, scroll-scrubbed.
 * Cards follow the scroll position directly (lightly smoothed) instead of
 * waiting for a threshold and playing a fixed transition. Only transform and
 * opacity change, cards far from the active one are not rendered, and layout
 * is read once per frame at most.
 */
const TAIL = 0.35; // extra scroll after the last card
const HOLD = 0.2; // share of each card's scroll where it holds still (each side)
const SMOOTH = 0.32; // per-frame catch-up (1 = no smoothing)

function run() {
  const deck = document.querySelector("[data-deck]");
  if (!deck) return;
  initDeck(deck);
  if (!matchMedia("(prefers-reduced-motion: no-preference)").matches) return;

  const cards = [...deck.querySelectorAll("[data-card]")];
  const texts = [...deck.querySelectorAll("[data-card-text]")];
  const rails = [...deck.querySelectorAll("[data-rail]")];
  const pin = deck.querySelector(".deck-pin");
  const stack = deck.querySelector(".deck-stack");
  const toggle = deck.querySelector("[data-deck-toggle]");
  const N = cards.length;
  const lite = matchMedia("(width < 64rem), (pointer: coarse)");
  const pinned = matchMedia(
    "(width >= 64rem) and (height >= 37.5rem), (width < 64rem) and (height >= 40rem)",
  );

  /* ---------- card players (the animated art inside each card) ---------- */
  let players = [];
  let active = -1;
  let elapsed = 0;
  let lastTs = 0;
  let loopRaf = 0;
  let paused = false;
  let onScreen = false;
  const seen = new Set();
  const elapsedMap = new Map();
  const canRun = () => !paused && onScreen && !document.hidden;

  const loop = (ts) => {
    loopRaf = 0;
    if (!canRun()) return;
    const dt = lastTs ? Math.min(100, ts - lastTs) : 0;
    lastTs = ts;
    const list = pinned.matches ? [active] : [...seen];
    for (const i of list) {
      if (i < 0) continue;
      const pl = players[i];
      if (pl.ready && !pl.ready()) continue;
      let t = (pinned.matches ? elapsed : elapsedMap.get(i) ?? 0) + dt;
      if (t >= pl.cycle) {
        t = 0;
        pl.start();
      }
      pinned.matches ? (elapsed = t) : elapsedMap.set(i, t);
      pl.tick(t);
    }
    loopRaf = requestAnimationFrame(loop);
  };
  const startLoop = () => {
    if (!loopRaf && canRun()) {
      lastTs = 0;
      loopRaf = requestAnimationFrame(loop);
    }
  };

  const setActive = (e) => {
    if (e === active) return;
    const prev = active;
    active = e;
    cards.forEach((c, n) => {
      c.dataset.pos = n === e ? "active" : n < e ? "past" : "future";
      c.dataset.depth = String(Math.max(0, e - n));
    });
    texts.forEach((t, n) => t.classList.toggle("is-active", n === e));
    rails.forEach((t, n) =>
      n === e ? t.setAttribute("aria-current", "true") : t.removeAttribute("aria-current"),
    );
    prev >= 0 ? players[prev].first() : players.slice(0, e).forEach((p) => p.first());
    elapsed = 0;
    players[e].start();
    if (paused) players[e].pause();
    players[e].tick(0);
    startLoop();
  };

  /* ---------- geometry (cached; refreshed on resize) ---------- */
  let geo = null;
  const readGeo = () => {
    if (geo) return geo;
    const pr = pin.getBoundingClientRect();
    const sr = stack.getBoundingClientRect();
    geo = {
      top: parseFloat(getComputedStyle(pin).top) || 0,
      pinH: pr.height,
      // how far a card must drop to sit fully below the visible pin
      enter: pr.bottom - sr.top + 48,
    };
    return geo;
  };
  const progress = () => {
    const g = readGeo();
    const b = deck.getBoundingClientRect();
    const range = Math.max(1, b.height - g.pinH);
    const r = Math.min(1, Math.max(0, -(b.top - g.top) / range));
    return r * (N - 1 + TAIL);
  };
  // hold on each card for a moment, ease between cards
  const shape = (raw) => {
    const i = Math.floor(raw);
    const t = Math.min(1, Math.max(0, (raw - i - HOLD) / (1 - 2 * HOLD)));
    return Math.min(N - 1, i + t * t * (3 - 2 * t));
  };
  const goTo = (i, behavior) => {
    const g = readGeo();
    const b = deck.getBoundingClientRect();
    const range = Math.max(1, b.height - g.pinH);
    const start = b.top + scrollY - g.top;
    scrollTo({ top: start + ((i + HOLD / 2) * range) / (N - 1 + TAIL), behavior });
  };

  /* ---------- the scrubbed animation ---------- */
  let P = -1;
  let target = 0;
  let scrubRaf = 0;
  let lastFrame = 0;
  const hidden = new Array(N).fill(false);
  const warmed = new Array(N).fill(false);
  const lastDim = new Array(N).fill(-1);
  // Start fetching/decoding a card's media just before it slides in.
  const warm = (i) => {
    if (warmed[i]) return;
    warmed[i] = true;
    const c = cards[i];
    for (const v of c.querySelectorAll("video")) if (v.preload !== "auto") v.preload = "auto";
    for (const im of c.querySelectorAll("img")) {
      im.loading = "eager";
      im.decode?.().catch(() => {});
    }
  };

  const place = () => {
    const { enter } = readGeo();
    const flat = lite.matches;
    for (let i = 0; i < N; i++) {
      const c = cards[i];
      const d = i - P;
      const off = d > 1.001 || d < -1.35; // incoming, active and one card behind
      if (off !== hidden[i]) {
        hidden[i] = off;
        c.style.visibility = off ? "hidden" : "";
      }
      if (off) continue;
      if (i - P < 2) warm(i);
      let tf;
      let dim;
      if (d >= 0) {
        // incoming: rises from below, tilted back, straightening as it lands
        const e = d;
        tf = flat
          ? `translate3d(0,${(e * enter).toFixed(1)}px,0) rotate(${(e * 7).toFixed(2)}deg) scale(${(1 - e * 0.08).toFixed(4)})`
          : `perspective(1400px) translate3d(0,${(e * enter).toFixed(1)}px,0) ` +
            `rotateX(${(-e * 32).toFixed(2)}deg) rotate(${(e * 7).toFixed(2)}deg) ` +
            `scale(${(1 - e * 0.08).toFixed(4)})`;
        dim = 0;
      } else {
        // outgoing: sinks back into the stack, alternating tilt, dimming
        const a = -d;
        const k = Math.min(a, 1);
        const side = i % 2 ? 1 : -1;
        const y = (-Math.min(a, 3) * 24).toFixed(1);
        const sc = (1 - Math.min(a, 3) * 0.03 - k * 0.02).toFixed(4);
        tf = flat
          ? `translate3d(0,${y}px,0) rotate(${(side * k * 5).toFixed(2)}deg) scale(${sc})`
          : `perspective(1400px) translate3d(0,${y}px,${(-k * 50).toFixed(1)}px) ` +
            `rotateX(${(k * 4).toFixed(2)}deg) rotate(${(side * k * 5).toFixed(2)}deg) scale(${sc})`;
        // 0→1: sink back to 70%; 1→1.35: fade out fast while the next card covers it
        dim = a <= 1 ? a * 0.3 : Math.min(1, 0.3 + ((a - 1) / 0.35) * 0.7);
      }
      c.style.transform = tf;
      // Dim by fading the card itself against the dark backdrop: a compositor-only
      // change, unlike an overlay whose opacity forces the card to repaint.
      const q = Math.round(dim * 100);
      if (q !== lastDim[i]) {
        lastDim[i] = q;
        c.style.opacity = q ? String(1 - q / 100) : "";
      }
    }
    setActive(Math.max(0, Math.min(N - 1, Math.round(P))));
  };

  const frame = (now) => {
    scrubRaf = 0;
    if (!pinned.matches) return;
    target = shape(progress());
    if (P < 0) {
      P = target;
    } else {
      const dt = lastFrame ? Math.min(64, now - lastFrame) : 16.67;
      const k = 1 - Math.pow(1 - SMOOTH, dt / 16.67);
      P += (target - P) * k;
      if (Math.abs(target - P) < 0.0008) P = target;
    }
    lastFrame = now;
    place();
    if (P !== target) scrubRaf = requestAnimationFrame(frame);
    else lastFrame = 0;
  };
  const schedule = () => {
    if (!scrubRaf && pinned.matches) scrubRaf = requestAnimationFrame(frame);
  };

  const enterScrub = () => {
    deck.classList.add("is-scrub");
    cards.forEach((c, i) => {
      c.style.transition = "none";
      c.style.willChange = "transform";
      c.style.overflow = "visible";
      lastDim[i] = -1;
    });
    P = -1;
    geo = null;
    schedule();
  };
  const exitScrub = () => {
    deck.classList.remove("is-scrub");
    cancelAnimationFrame(scrubRaf);
    scrubRaf = 0;
    cards.forEach((c, i) => {
      c.style.transform = "";
      c.style.visibility = "";
      c.style.transition = "";
      c.style.willChange = "";
      c.style.overflow = "";
      c.style.opacity = "";
      hidden[i] = false;
    });
  };

  const onResize = () => {
    geo = null;
    schedule();
  };

  /* ---------- start-up ---------- */
  const init = () => {
    players = cards.map(makePlayer);
    if (!pinned.matches) players.forEach((p) => p.first());
    deck.classList.add("is-live");
    toggle.hidden = false;
    if (pinned.matches) enterScrub();
    // Decode every card's images in idle time so first-time scrolling doesn't stall.
    const idle = window.requestIdleCallback ?? ((f) => setTimeout(f, 200));
    let w = 0;
    const warmNext = () => {
      if (w < N) {
        warm(w++);
        idle(warmNext, { timeout: 1500 });
      }
    };
    idle(warmNext, { timeout: 1500 });
    addEventListener("scroll", schedule, { passive: true });
    addEventListener("resize", onResize, { passive: true });
    new ResizeObserver(onResize).observe(pin);
    lite.addEventListener("change", () => {
      P = -1;
      schedule();
    });
    pinned.addEventListener("change", () => {
      active = -1;
      if (pinned.matches) enterScrub();
      else {
        exitScrub();
        players.forEach((p) => p.first());
      }
    });
  };
  let started = false;
  const initOnce = () => {
    if (!started) {
      started = true;
      init();
    }
  };
  (window.requestIdleCallback ?? setTimeout)(initOnce, { timeout: 2500 });
  new IntersectionObserver(
    (e, obs) => {
      if (e[0].isIntersecting) {
        obs.disconnect();
        initOnce();
      }
    },
    { rootMargin: "50% 0px" },
  ).observe(deck);
  new IntersectionObserver((e) => {
    onScreen = e[0].isIntersecting;
    startLoop();
  }).observe(deck);
  document.addEventListener("visibilitychange", startLoop);

  // short screens: cards are a plain list; run each card's art while it is half visible
  const io = new IntersectionObserver(
    (entries) => {
      if (pinned.matches || !players.length) return;
      for (const t of entries) {
        const i = cards.indexOf(t.target);
        if (t.isIntersecting && !seen.has(i)) {
          seen.add(i);
          elapsedMap.set(i, 0);
          players[i].start();
        } else if (!t.isIntersecting && seen.delete(i)) players[i].first();
      }
      startLoop();
    },
    { threshold: 0.5 },
  );
  cards.forEach((c) => io.observe(c));

  toggle.addEventListener("click", () => {
    paused = !paused;
    toggle.setAttribute("aria-label", paused ? toggle.dataset.play : toggle.dataset.pause);
    paused ? toggle.setAttribute("data-paused", "") : toggle.removeAttribute("data-paused");
    const list = pinned.matches ? [active] : [...seen];
    for (const i of list) if (i >= 0) paused ? players[i]?.pause() : players[i]?.resume();
    startLoop();
  });

  Object.assign(deck, {
    deck: {
      get active() {
        return active;
      },
      get elapsed() {
        return elapsed;
      },
      get paused() {
        return paused;
      },
      get position() {
        return P;
      },
      seek(t) {
        elapsed = t;
        players[active]?.tick(t);
      },
    },
  });
  rails.forEach((r, i) => r.addEventListener("click", () => goTo(i, "smooth")));
  texts.forEach((t, i) =>
    t.addEventListener("focusin", () => {
      if (pinned.matches && i !== active) goTo(i, "instant");
    }),
  );
}
run();
