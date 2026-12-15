/* Custom-drawn US map. No tile servers.
   State outlines, highways and airports are bundled Natural Earth geometry. */
(() => {
  const W = 1000, H = 640;
  const reduce = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
  const $ = id => document.getElementById(id);

  const albers = (() => {
    const rad = Math.PI / 180;
    const phi1 = 29.5 * rad, phi2 = 45.5 * rad, phi0 = 37.5 * rad, lam0 = -96 * rad;
    const n = (Math.sin(phi1) + Math.sin(phi2)) / 2;
    const c = Math.cos(phi1) ** 2 + 2 * n * Math.sin(phi1);
    const rho0 = Math.sqrt(c - 2 * n * Math.sin(phi0)) / n;
    return (lon, lat) => {
      const rho = Math.sqrt(Math.max(0, c - 2 * n * Math.sin(lat * rad))) / n;
      const theta = n * (lon * rad - lam0);
      return [rho * Math.sin(theta), rho0 - rho * Math.cos(theta)];
    };
  })();

  let project = (lon, lat) => [lon, lat];
  let states = [], context = { roads: [], airports: [] }, zones = [];
  let svg, world, popup, view = { x: 0, y: 0, k: 1 };
  let home = { x: 0, y: 0, k: 1 };
  let filter = "all";
  let focused = null;
  let badges = [];
  let ready = false;
  let anim = 0;

  function visible(z) {
    if (filter === "all") return true;
    if (filter === "soon") return z.status === "announced";
    if (filter === "safe") return z.supervision === "safety_driver";
    if (filter === "unsupervised") return z.status === "live" && z.supervision !== "safety_driver";
    return true;
  }

  function kind(z) {
    if (z.status === "announced") return "soon";
    if (z.supervision === "safety_driver") return "safe";
    return "live";
  }

  function buildProjection(list) {
    const lower = [];
    const boxes = { AK: [], HI: [] };
    list.forEach(s => {
      const bucket = s.code === "AK" ? boxes.AK : s.code === "HI" ? boxes.HI : lower;
      s.rings.forEach(ring => ring.forEach(pt => {
        if (s.code === "AK" || s.code === "HI") bucket.push(pt);
        else lower.push(albers(pt[0], pt[1]));
      }));
    });
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    lower.forEach(([x, y]) => {
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      minY = Math.min(minY, y); maxY = Math.max(maxY, y);
    });
    const s = Math.min(940 / (maxX - minX), 500 / (maxY - minY));
    const fit = (x, y) => [(x - minX) * s + 30, (maxY - y) * s + 20];
    const inset = (pts, box) => {
      const [bx, by, bw, bh] = box;
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      pts.forEach(([lon, lat]) => {
        x0 = Math.min(x0, lon); x1 = Math.max(x1, lon);
        y0 = Math.min(y0, lat); y1 = Math.max(y1, lat);
      });
      const sc = Math.min(bw / (x1 - x0), bh / (y1 - y0)) * 0.9;
      const ox = bx + (bw - (x1 - x0) * sc) / 2;
      const oy = by + (bh - (y1 - y0) * sc) / 2;
      return (lon, lat) => [ox + (lon - x0) * sc, oy + (y1 - lat) * sc];
    };
    const ak = inset(boxes.AK, [36, 500, 210, 120]);
    const hi = inset(boxes.HI, [260, 545, 150, 75]);
    project = (lon, lat) => {
      if (lon < -130) return ak(lon, lat);
      if (lat < 24 && lon < -150) return hi(lon, lat);
      const [x, y] = albers(lon, lat);
      return fit(x, y);
    };
  }

  function pathOf(rings) {
    return rings.map(ring => {
      if (!ring.length) return "";
      return ring.map((pt, i) => {
        const [x, y] = project(pt[0], pt[1]);
        return (i ? "L" : "M") + x.toFixed(2) + " " + y.toFixed(2);
      }).join("") + "Z";
    }).join("");
  }

  function lineOf(pts) {
    return pts.map((pt, i) => {
      const [x, y] = project(pt[0], pt[1]);
      return (i ? "L" : "M") + x.toFixed(2) + " " + y.toFixed(2);
    }).join("");
  }

  function apply() {
    world.setAttribute("transform", `translate(${view.x.toFixed(2)} ${view.y.toFixed(2)}) scale(${view.k.toFixed(4)})`);
    const city = view.k > 2.4;
    svg.classList.toggle("is-city", city);
    placeOverlays();
    placePopup();
  }
  function placeOverlays() {
    const g = svg.querySelector("#radar-overlay");
    if (!g) return;
    if (view.k < 2.4) { g.innerHTML = ""; return; }
    const airs = (context.airports || []).filter(a => !focused || a.city === focused);
    g.innerHTML = airs.map(a => {
      const [x, y] = svgPoint(a.lon, a.lat);
      if (x < -30 || y < -30 || x > W + 30 || y > H + 30) return "";
      return `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)})"><rect x="-3" y="-3" width="6" height="6" transform="rotate(45)" fill="#f6d98a"></rect><text x="8" y="4" fill="#f8e7b0" font-size="12" font-family="Geist,sans-serif">${esc(a.code || a.name)}</text></g>`;
    }).join("");
  }

  function clampView(v) {
    const k = Math.max(0.85, Math.min(160, v.k));
    if (k === v.k) return v;
    const ratio = k / (v.k || 1);
    return { k, x: W / 2 - ratio * (W / 2 - v.x), y: H / 2 - ratio * (H / 2 - v.y) };
  }

  function flyTo(next) {
    clampView(next);
    cancelAnimationFrame(anim);
    if (reduce) { view = next; apply(); return; }
    const from = { ...view };
    const t0 = performance.now();
    const ease = t => 1 - Math.pow(1 - t, 3);
    const step = now => {
      const t = Math.min(1, (now - t0) / 560);
      const e = ease(t);
      view = {
        x: from.x + (next.x - from.x) * e,
        y: from.y + (next.y - from.y) * e,
        k: from.k + (next.k - from.k) * e,
      };
      apply();
      if (t < 1) anim = requestAnimationFrame(step);
    };
    anim = requestAnimationFrame(step);
  }

  function frameBBox(x0, y0, x1, y1, pad) {
    pad = pad || 1.15;
    const bw = Math.max(1.2, x1 - x0), bh = Math.max(1.2, y1 - y0);
    const k = Math.max(0.85, Math.min(160, Math.min(W / (bw * pad), H / (bh * pad))));
    return {
      k,
      x: W / 2 - k * (x0 + x1) / 2,
      y: H / 2 - k * (y0 + y1) / 2,
    };
  }

  function bboxOf(pts) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    pts.forEach(pt => {
      const [x, y] = project(pt[0], pt[1]);
      x0 = Math.min(x0, x); y0 = Math.min(y0, y);
      x1 = Math.max(x1, x); y1 = Math.max(y1, y);
    });
    return [x0, y0, x1, y1];
  }

  function zonePts(z) {
    const pts = [];
    (z._rings || []).forEach(r => pts.push(...r));
    if (!pts.length && z.center) pts.push([z.center[1], z.center[0]]);
    return pts;
  }

  function svgPoint(lon, lat) {
    const [x, y] = project(lon, lat);
    return [view.k * x + view.x, view.k * y + view.y];
  }

  let popAnchor = null;
  function placePopup() {
    if (!popup || popup.hidden || !popAnchor) return;
    const [x, y] = svgPoint(popAnchor[0], popAnchor[1]);
    const rect = svg.getBoundingClientRect();
    const px = x / W * rect.width;
    const py = y / H * rect.height;
    popup.style.left = Math.max(8, Math.min(rect.width - 220, px + 12)) + "px";
    popup.style.top = Math.max(8, Math.min(rect.height - 140, py - 12)) + "px";
  }

  function esc(s) {
    return String(s ?? "").replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
  }

  function showPopup(lon, lat, html) {
    popAnchor = [lon, lat];
    popup.innerHTML = html;
    popup.hidden = false;
    placePopup();
  }

  function zoneHtml(z) {
    const status = z.status === "announced" ? "Coming soon" : z.supervision === "safety_driver" ? "Live · safety driver" : "Live · unsupervised";
    const area = z.area_sq_mi != null ? `${Number(z.area_sq_mi).toLocaleString("en-US")} sq mi` : "Area not published";
    const launched = z.launched_label || (z.launched ? z.launched : "Launch date not published");
    const approx = z.geofence && (z.geofence.approximate || z.geofence.stale);
    const src = (z.area_source && z.area_source.url) || (z.announce_source && z.announce_source.url) || (z.cars && z.cars.source && z.cars.source.url) || z.page || "";
    const srcLabel = (z.area_source && z.area_source.label) || (z.announce_source && z.announce_source.label) || (z.cars && z.cars.source && z.cars.source.label) || "Source";
    return `<b>${esc(z.name)}, ${esc(z.state)}</b>
      <div>${esc(status)}</div>
      <div>${esc(area)}</div>
      <div>${esc(launched)}</div>
      ${approx ? `<div class="radar-approx">${esc(z.geofence.note || "Outline is approximate.")}</div>` : ""}
      ${src ? `<a href="${esc(src)}" target="_blank" rel="noopener">${esc(srcLabel)}</a>` : ""}`;
  }

  function paint() {
    const statesG = world.querySelector("#radar-states");
    const roadsG = world.querySelector("#radar-roads");
    const zonesG = world.querySelector("#radar-zones");
    const dotsG = world.querySelector("#radar-dots");
    const badgeG = world.querySelector("#radar-badges");
    const hot = { TX: 1, FL: 1, AZ: 1 };
    statesG.innerHTML = states.map(s => `<path data-code="${s.code}" class="st ${hot[s.code] ? "hot" : ""}" d="${pathOf(s.rings)}"><title>${esc(s.name)}</title></path>`).join("");
    roadsG.innerHTML = (context.roads || []).map(r => `<path class="hwy" data-city="${r.city}" d="${lineOf(r.pts)}"><title>${esc(r.name)}</title></path>`).join("");
    zonesG.innerHTML = zones.map(z => {
      if (!z._rings || !z._rings.length) return "";
      const approx = z.geofence && (z.geofence.approximate || z.geofence.stale);
      return `<path class="zone z-${kind(z)} ${approx ? "approx" : ""} ${visible(z) ? "" : "off"}" data-id="${z.id}" d="${pathOf(z._rings)}"></path>`;
    }).join("");
    dotsG.innerHTML = zones.map(z => {
      if (!z.center) return "";
      const [x, y] = project(z.center[1], z.center[0]);
      return `<g class="city-dot d-${kind(z)} ${visible(z) ? "" : "off"}" data-id="${z.id}" transform="translate(${x.toFixed(1)} ${y.toFixed(1)})">
        <circle class="pulse-ring" r="4.2"></circle>
        <circle class="pulse-core" r="2.3"></circle>
      </g>`;
    }).join("");
    (context.airports || []).forEach(a => {
      const [x, y] = project(a.lon, a.lat);
      roadsG.insertAdjacentHTML("beforeend", `<g class="apt" data-city="${a.city}" transform="translate(${x.toFixed(1)} ${y.toFixed(1)})"><rect x="-1.6" y="-1.6" width="3.2" height="3.2" transform="rotate(45)"></rect><text x="4" y="1.4" font-size="4">${esc(a.code || a.name)}</text></g>`);
    });
    paintBadges(badgeG);
    zonesG.querySelectorAll(".zone").forEach(p => p.addEventListener("click", ev => {
      ev.stopPropagation();
      openZone(p.dataset.id);
    }));
    dotsG.querySelectorAll(".city-dot").forEach(g => g.addEventListener("click", ev => {
      ev.stopPropagation();
      openZone(g.dataset.id);
    }));
  }

  function paintBadges(badgeG) {
    const g = badgeG || world.querySelector("#radar-badges");
    if (!g) return;
    const centers = { TX: [-99.3, 31.2], FL: [-81.6, 28.1], AZ: [-111.6, 34.2] };
    g.innerHTML = badges.map(b => {
      const c = centers[b.code];
      if (!c) return "";
      const [x, y] = project(c[0], c[1]);
      return `<g class="badge" data-code="${b.code}" transform="translate(${x.toFixed(1)} ${y.toFixed(1)})">
        <text class="badge-title" text-anchor="middle" font-size="15">${esc(b.title)}</text>
        <text class="badge-sub" y="16" text-anchor="middle" font-size="10">${esc(b.sub || "")}</text>
      </g>`;
    }).join("");
    g.querySelectorAll(".badge").forEach(node => node.addEventListener("click", ev => {
      ev.stopPropagation();
      const b = badges.find(x => x.code === node.dataset.code);
      if (!b) return;
      const c = centers[b.code];
      showPopup(c[0], c[1], b.popup || `<b>${esc(b.title)}</b><div>${esc(b.sub || "")}</div>`);
    }));
  }

  function openZone(id) {
    const z = zones.find(x => x.id === id);
    if (!z) return;
    focused = id;
    document.querySelectorAll(".city-chips button, .zone-card, .city-btn").forEach(el => el.classList.toggle("on", el.dataset.id === id));
    const pts = zonePts(z);
    if (pts.length) flyTo(frameBBox(...bboxOf(pts), z.status === "announced" ? 8 : 1.35));
    const [lon, lat] = pts[0] || [z.center[1], z.center[0]];
    showPopup(lon, lat, zoneHtml(z));
  }

  function homeView() {
    focused = null;
    popup.hidden = true;
    popAnchor = null;
    document.querySelectorAll(".city-chips button, .zone-card, .city-btn").forEach(el => el.classList.remove("on"));
    flyTo({ ...home });
  }

  function bindPointer() {
    const pointers = new Map();
    let last = null;
    svg.addEventListener("pointerdown", e => {
      svg.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      last = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y, k: view.k, dist: pinchDist() || 1 };
    });
    function pinchDist() {
      const pts = [...pointers.values()];
      if (pts.length < 2) return 0;
      return Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
    }
    svg.addEventListener("pointermove", e => {
      if (!pointers.has(e.pointerId)) return;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const rect = svg.getBoundingClientRect();
      if (pointers.size === 1 && last) {
        const dx = (e.clientX - last.x) / rect.width * W;
        const dy = (e.clientY - last.y) / rect.height * H;
        view.x = last.vx + dx;
        view.y = last.vy + dy;
        apply();
      } else if (pointers.size === 2 && last && last.dist) {
        const dist = pinchDist();
        const nk = clampView({ k: last.k * (dist / last.dist), x: view.x, y: view.y }).k;
        const ratio = nk / view.k;
        const mid = [...pointers.values()].reduce((a, p) => [a[0] + p.x, a[1] + p.y], [0, 0]).map(v => v / 2);
        const mx = (mid[0] - rect.left) / rect.width * W;
        const my = (mid[1] - rect.top) / rect.height * H;
        view.x = mx - ratio * (mx - view.x);
        view.y = my - ratio * (my - view.y);
        view.k = nk;
        apply();
      }
    });
    const end = e => { pointers.delete(e.pointerId); if (!pointers.size) last = null; };
    svg.addEventListener("pointerup", end);
    svg.addEventListener("pointercancel", end);
    svg.addEventListener("wheel", e => {
      e.preventDefault();
      const rect = svg.getBoundingClientRect();
      const mx = (e.clientX - rect.left) / rect.width * W;
      const my = (e.clientY - rect.top) / rect.height * H;
      const nk = clampView({ k: view.k * (e.deltaY < 0 ? 1.12 : 1 / 1.12), x: 0, y: 0 }).k;
      const ratio = nk / view.k;
      view.x = mx - ratio * (mx - view.x);
      view.y = my - ratio * (my - view.y);
      view.k = nk;
      apply();
    }, { passive: false });
    svg.addEventListener("click", () => { popup.hidden = true; popAnchor = null; });
  }

  function mount(el) {
    el.innerHTML = `<svg id="radar-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Drawn map of Tesla Robotaxi cities in the United States">
      <defs>
        <filter id="gold-glow" x="-30%" y="-30%" width="160%" height="160%">
          <feGaussianBlur stdDeviation="1.4" result="b"/>
          <feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge>
        </filter>
      </defs>
      <rect class="ocean" width="${W}" height="${H}"></rect>
      <g id="radar-world">
        <g id="radar-states"></g>
        <g id="radar-roads"></g>
        <g id="radar-zones"></g>
      <g id="radar-dots"></g>
      <g id="radar-badges"></g>
      </g>
      <g id="radar-overlay"></g>
    </svg>
    <div id="radar-pop" class="radar-pop" hidden></div>
    <div class="radar-tools">
      <button type="button" id="map-zin" aria-label="Zoom in">+</button>
      <button type="button" id="map-zout" aria-label="Zoom out">−</button>
      <button type="button" id="map-home" aria-label="Show the whole United States">US</button>
    </div>`;
    svg = el.querySelector("#radar-svg");
    world = el.querySelector("#radar-world");
    popup = el.querySelector("#radar-pop");
    popup.addEventListener("click", e => e.stopPropagation());
    bindPointer();
    const zoomBy = factor => {
      const nk = clampView({ k: view.k * factor, x: 0, y: 0 }).k;
      const ratio = nk / view.k;
      flyTo({ k: nk, x: W / 2 - ratio * (W / 2 - view.x), y: H / 2 - ratio * (H / 2 - view.y) });
    };
    el.querySelector("#map-zin").onclick = () => zoomBy(1.4);
    el.querySelector("#map-zout").onclick = () => zoomBy(1 / 1.4);
    el.querySelector("#map-home").onclick = homeView;
    const chips = $("city-chips");
    if (chips) {
      chips.innerHTML = zones.map(z => `<button type="button" data-id="${z.id}">${esc(z.name)}</button>`).join("");
      chips.querySelectorAll("button").forEach(btn => btn.onclick = () => {
        openZone(btn.dataset.id);
        const map = $("zone-map");
        if (map) {
          const top = map.getBoundingClientRect().top + window.scrollY - 108;
          window.scrollTo({ top: Math.max(0, top), behavior: reduce ? "auto" : "smooth" });
        }
      });
    }
    document.querySelectorAll("#map-legend button").forEach(btn => btn.onclick = () => {
      filter = btn.dataset.layer || "all";
      document.querySelectorAll("#map-legend button").forEach(b => b.classList.toggle("on", b === btn));
      paint();
      apply();
    });
  }

  async function load(zonesIn) {
    zones = zonesIn || [];
    const bust = "?v=" + Math.floor(Date.now() / 60000);
    const [st, ctx, fences] = await Promise.all([
      fetch("data/maps/us-states.json" + bust).then(r => r.json()),
      fetch("data/maps/city-context.json" + bust).then(r => r.json()).catch(() => ({ roads: [], airports: [] })),
      Promise.all(zones.map(async z => {
        if (!z.geofence || !z.geofence.file) return null;
        try {
          const r = await fetch(z.geofence.file + bust);
          if (!r.ok) return null;
          const gj = await r.json();
          const geom = gj.geometry || {};
          const rings = geom.type === "Polygon" ? [geom.coordinates[0]]
            : geom.type === "MultiPolygon" ? geom.coordinates.map(p => p[0]) : [];
          return rings;
        } catch (e) { return null; }
      })),
    ]);
    states = st.states || [];
    context = ctx || { roads: [], airports: [] };
    zones.forEach((z, i) => { z._rings = fences[i] || []; });
    buildProjection(states);
    const el = $("zone-map");
    mount(el);
    paint();
    const all = [];
    states.forEach(s => { if (s.code !== "AK" && s.code !== "HI") s.rings.forEach(r => all.push(...r)); });
    const bb = bboxOf(all);
    home = frameBBox(Math.min(bb[0], 16), Math.min(bb[1], 8), Math.max(bb[2], 440), Math.max(bb[3], 632), 1.02);
    view = { ...home };
    apply();
    ready = true;
    if (badges.length) paintBadges();
  }

  window.RadarMap = {
    ready: () => ready,
    load,
    focus: openZone,
    home: homeView,
    setBadges(list) {
      badges = list || [];
      if (ready) paintBadges();
    },
  };
})();
