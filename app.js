(() => {
  const TZ = "America/Chicago";
  const $ = id => document.getElementById(id);
  const fmt = n => n == null ? "—" : n.toLocaleString("en-US");
  const esc = s => String(s ?? "").replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
  const sgn = v => v == null ? "—" : (v > 0 ? "+" : "") + fmt(v);
  const bust = "?v=" + Math.floor(Date.now() / 60000);

  const fmtCT = (iso, opts) => new Date(iso).toLocaleString("en-US", { timeZone: TZ, ...opts });
  const checkedStr = iso => fmtCT(iso, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) + " CT";
  const dayKey = iso => fmtCT(iso, { year: "numeric", month: "2-digit", day: "2-digit" });
  const css = name => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

  let state = null; // { latest, hist, rows }
  const charts = {};

  const reduceMotion = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
  function countUp(el, to, ms = 1500) {
    if (reduceMotion) { el.textContent = fmt(to); return; }
    const start = performance.now();
    const ease = t => 1 - Math.pow(1 - t, 4);
    const step = now => {
      const t = Math.min(1, (now - start) / ms);
      el.textContent = fmt(Math.round(to * ease(t)));
      if (t < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  // net change vs the newest history point at least `hours` old
  function deltaSince(hist, now, cur, hours, key = "cybercab") {
    const cutoff = now - hours * 3600e3;
    const base = [...hist].reverse().find(h => Date.parse(h.t) <= cutoff);
    if (!base) return null;
    return { d: cur - base[key], base };
  }

  // net change since the start of today (Central time): newest history point from an earlier Central day
  function deltaToday(hist, nowIso, counts, key) {
    const today = dayKey(nowIso);
    const base = [...hist].reverse().find(h => dayKey(h.t) < today && dayKey(h.t) !== today);
    if (!base) return null;
    return counts[key] - base[key];
  }

  function buildRows(hist) {
    const rows = [];
    for (let i = 1; i < hist.length; i++) {
      const a = hist[i - 1], b = hist[i];
      const k = dayKey(b.t);
      const gapDays = (Date.parse(b.t) - Date.parse(a.t)) / 86400e3;
      let r = rows[rows.length - 1];
      if (!r || r.k !== k) { r = { k, t: b.t, cc: 0, my: 0, since: gapDays > 1.5 ? a.t : null }; rows.push(r); }
      r.cc += b.cybercab - a.cybercab; r.my += b.modely - a.modely;
      r.endCc = b.cybercab; r.endTotal = b.total;
    }
    return rows;
  }

  // On GitHub Pages the JSON sits next to the page (data/...). When this mockup runs from anywhere else it
  // falls back to the live site's copy. Same files, never invented numbers.
  const LIVE = "https://hesscone.github.io/cybercab-tracker/data/";
  let dataBase = "data/";
  async function getJSON(name) {
    for (const base of [dataBase, LIVE]) {
      try {
        const r = await fetch(base + name + bust);
        if (r.ok) { dataBase = base; return await r.json(); }
      } catch (e) {}
    }
    throw new Error("Could not load " + name);
  }

  const ago = iso => {
    const m = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));
    if (m < 1) return "just now"; if (m < 60) return m + " min ago";
    const h = Math.round(m / 60); if (h < 48) return h + " h ago";
    return Math.round(h / 24) + " days ago";
  };

  async function load() {
    const [latest, history] = await Promise.all([getJSON("latest.json"), getJSON("history.json").catch(() => [])]);
    const c = latest.counts, now = Date.parse(latest.checked_at);
    const hist = history.slice().sort((a, b) => a.t.localeCompare(b.t));
    const rows = buildRows(hist);
    state = { latest, hist, rows };

    countUp($("cc-count"), c.cybercab);
    countUp($("st-cc"), c.cybercab, 1200);
    countUp($("my-count"), c.modely, 1200);
    countUp($("total-count"), c.total, 1300);
    const share = c.total ? (c.cybercab / c.total) * 100 : 0;
    $("share").textContent = share.toFixed(1) + "%";
    $("sp-c").textContent = fmt(c.cybercab) + " · " + share.toFixed(0) + "%";
    $("sp-y").textContent = fmt(c.modely) + " · " + (c.total ? (c.modely / c.total * 100).toFixed(0) : 0) + "%";
    requestAnimationFrame(() => setTimeout(() => {
      $("sp-c-bar").style.width = share + "%";
      $("sp-y-bar").style.width = (c.total ? c.modely / c.total * 100 : 0) + "%";
    }, 100));
    $("checked").textContent = checkedStr(latest.checked_at);
    $("api-link").href = latest.source + "?limit=100&offset=0";

    const d24 = deltaSince(hist, now, c.cybercab, 24);
    const d30 = deltaSince(hist, now, c.cybercab, 24 * 30);
    const m30 = deltaSince(hist, now, c.modely, 24 * 30, "modely");
    $("st-cc-sub").textContent = d30 ? sgn(d30.d) + " in the last 30 days" : "On the Texas DMV roster";
    $("st-my-sub").textContent = m30 ? sgn(m30.d) + " in the last 30 days" : "On the Texas DMV roster";

    // today (Central time)
    const tc = deltaToday(hist, latest.checked_at, c, "cybercab");
    const tm = deltaToday(hist, latest.checked_at, c, "modely");
    const tt = tc == null || tm == null ? null : tc + tm;
    $("today-total").textContent = tt == null ? "—" : sgn(tt);
    if (!tt) $("today-total").classList.add("zero");
    $("today-cc").textContent = sgn(tc);
    $("today-my").textContent = sgn(tm);

    const chip = $("cc-delta");
    if (d24 && d24.d > 0) chip.textContent = "▲ " + fmt(d24.d) + " in the last 24 h";
    else if (d30 && d30.d > 0) chip.textContent = "▲ " + fmt(d30.d) + " in the last 30 days";
    else { chip.textContent = "No new Cybercabs in the last 24 h"; chip.classList.add("flat"); }

    // delta chips: 24 h / 7 d / 30 d for each counter
    const chips = (key, cur) => [["24h", 24], ["7d", 24 * 7], ["30d", 24 * 30]].map(([lab, h]) => {
      const d = deltaSince(hist, now, cur, h, key);
      if (!d) return `<span class="dchip flat">${lab} —</span>`;
      const cls = d.d > 0 ? "up" : d.d < 0 ? "down" : "flat";
      return `<span class="dchip ${cls}">${d.d > 0 ? "▲" : d.d < 0 ? "▼" : "•"} ${fmt(Math.abs(d.d))} <i>${lab}</i></span>`;
    }).join("");
    $("dl-cc").innerHTML = chips("cybercab", c.cybercab);
    $("dl-my").innerHTML = chips("modely", c.modely);
    $("dl-tot").innerHTML = chips("total", c.total);
    $("dl-day").innerHTML = `<span class="dchip flat">${tt ? "New on the Texas roster" : "Nothing new on the Texas roster yet"}</span>`;
    const stamp = checkedStr(latest.checked_at);
    $("asof").textContent = "As of " + stamp + " · " + ago(latest.checked_at);
    $("json-latest").href = dataBase + "latest.json"; $("json-history").href = dataBase + "history.json";
    $("st-tot-sub").textContent = share.toFixed(1) + "% of the Texas roster are Cybercabs";

    // share on X
    const url = location.protocol.startsWith("http") && !/localhost|127\.0\.0\.1/.test(location.host) ? location.origin + location.pathname : "";
    const text = `Cybercab Radar: ${fmt(c.cybercab)} Cybercabs and ${fmt(c.modely)} Model Ys on the Texas DMV roster (${fmt(c.total)} registered in Texas)` + (url ? ` via ${url}` : "") + " by @HessCone";
    $("share-x").href = "https://x.com/intent/post?text=" + encodeURIComponent(text);

    drawCharts();
    daily(rows);
    vinGrid(latest);
    yearsAndBatches(latest);
    timeline(hist);
    explorer(latest);
    renderRecordDay(rows, latest);
    renderTexasMilestone(c.cybercab, hist);
    refreshTracked();
    renderYearReview();
  }

  function nextMultiple(n, step) {
    return (Math.floor(n / step) + 1) * step;
  }
  function renderTexasMilestone(count, hist) {
    const title = $("tx-mile-title");
    const line = $("tx-mile-line");
    const paceEl = $("tx-mile-pace");
    const bar = $("tx-mile-bar");
    if (!title || typeof count !== "number") return;
    const next = nextMultiple(count, 500);
    const remain = next - count;
    const pct = Math.max(0, Math.min(100, (count / next) * 100));
    title.textContent = fmt(count) + " → " + fmt(next);
    line.textContent = fmt(remain) + " more to " + fmt(next) + " · " + pct.toFixed(1) + "% of the way there";
    if (bar) bar.style.width = pct + "%";
    if (!paceEl) return;
    const end = hist && hist.length ? hist[hist.length - 1] : null;
    if (!end) { paceEl.textContent = ""; return; }
    const cutoff = Date.parse(end.t) - 7 * 86400e3;
    const start = [...hist].reverse().find(h => Date.parse(h.t) <= cutoff);
    if (!start) { paceEl.textContent = "Not enough history yet for a 7-day pace."; return; }
    const days = (Date.parse(end.t) - Date.parse(start.t)) / 86400e3;
    const pace = days > 0 ? (end.cybercab - start.cybercab) / days : 0;
    if (!(pace > 0)) {
      paceEl.textContent = "Waiting for next DMV batch";
      return;
    }
    const eta = new Date(Date.parse(end.t) + (remain / pace) * 86400e3);
    const when = eta.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: TZ });
    paceEl.textContent = "7-day pace: " + pace.toFixed(1) + " Cybercabs a day. At that pace, " + fmt(next) + " lands around " + when + " CT.";
  }
  function renderUsaMilestone(total) {
    const title = $("us-mile-title");
    const line = $("us-mile-line");
    const bar = $("us-mile-bar");
    if (!title || typeof total !== "number") return;
    const next = nextMultiple(total, 1000);
    const remain = next - total;
    const pct = Math.max(0, Math.min(100, (total / next) * 100));
    title.textContent = fmt(total) + " → " + fmt(next);
    line.textContent = fmt(remain) + " more to " + fmt(next) + " · " + pct.toFixed(1) + "% of the way there";
    if (bar) bar.style.width = pct + "%";
  }
  function renderRecordDay(rows, latest) {
    const el = $("record-day");
    if (!el) return;
    if (!rows || !rows.length) { el.hidden = true; return; }
    let best = rows[0];
    rows.forEach(r => { if (r.cc > best.cc) best = r; });
    const last = rows[rows.length - 1];
    const bits = [];
    const dayLabel = iso => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: TZ });
    if (best && best.cc > 0) {
      bits.push(`<p class="record-pill">Biggest day <span>+${fmt(best.cc)}</span> Cybercabs · ${esc(dayLabel(best.t))}</p>`);
    }
    if (last && last.cc > 0) {
      bits.push(`<p class="record-pill">Latest day <span>+${fmt(last.cc)}</span> Cybercabs · ${esc(dayLabel(last.t))}</p>`);
    }
    if (best && best.cc > 0) {
      const text = "Biggest Texas Cybercab day: +" + fmt(best.cc) + " on " + dayLabel(best.t) + ". @robotaxi https://hesscone.github.io/cybercab-tracker/";
      bits.push(`<a class="btn btn-ghost" id="share-record" target="_blank" rel="noopener" href="${esc(tweetUrl(text))}">Share on X</a>`);
    }
    el.innerHTML = bits.join("");
    el.hidden = !bits.length;
  }
  function updateFleetShare() {
    const btn = $("share-fleet");
    if (!btn || !state || !state.latest) return;
    const rows = currentRows();
    if (!rows) return;
    const usa = usTracked(rows).total;
    const tx = state.latest.counts.cybercab;
    const text = "Texas Cybercabs: " + fmt(tx) + ". USA total tracked: " + fmt(usa) + ". @robotaxi https://hesscone.github.io/cybercab-tracker/";
    btn.href = "https://x.com/intent/tweet?text=" + encodeURIComponent(text);
  }

  // ---------- charts ----------
  let rangeDays = 0;
  const readout = (pt, label) => {
    $("ro-date").textContent = label;
    $("ro-t").textContent = fmt(pt.total);
    $("ro-c").textContent = fmt(pt.cybercab);
    $("ro-y").textContent = fmt(pt.modely);
    $("ro-cp").textContent = pt.total ? (pt.cybercab / pt.total * 100).toFixed(0) + "%" : "";
    $("ro-yp").textContent = pt.total ? (pt.modely / pt.total * 100).toFixed(0) + "%" : "";
    $("ro-ratio").textContent = pt.modely ? (pt.cybercab / pt.modely).toFixed(1) + "×" : "—";
  };
  const resetReadout = () => {
    const { latest } = state;
    readout(latest.counts, "Now · " + fmtCT(latest.checked_at, { month: "short", day: "numeric", year: "numeric" }));
  };

  const crosshair = {
    id: "crosshair",
    afterDatasetsDraw(chart) {
      const a = chart.tooltip && chart.tooltip._active && chart.tooltip._active[0];
      if (!a) return;
      const { ctx, chartArea } = chart;
      ctx.save();
      ctx.strokeStyle = css("--faint"); ctx.setLineDash([4, 4]); ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(a.element.x, chartArea.top); ctx.lineTo(a.element.x, chartArea.bottom); ctx.stroke();
      ctx.restore();
    },
  };

  function drawCharts() {
    if (!window.Chart) return;
    const { hist, rows } = state;
    const cC = css("--c"), cY = css("--y"), bg = css("--card"), grid = css("--grid"), muted = css("--muted");
    Object.values(charts).forEach(ch => ch.destroy());
    Chart.defaults.font.family = "Geist, system-ui, sans-serif";
    Chart.defaults.color = muted;

    const mk = key => hist.map(h => ({ x: Date.parse(h.t), y: h[key], bf: !!h.backfilled, p: h }));
    const styleFor = color => ({
      pointBackgroundColor: c => c.raw && c.raw.bf ? bg : color,
      pointBorderColor: color, pointBorderWidth: 2,
      pointRadius: c => c.raw && c.raw.bf ? 3 : 3.5, pointHoverRadius: 6,
    });
    const rgba = (hex, a) => { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; };
    const xMin = rangeDays ? Date.parse(state.latest.checked_at) - rangeDays * 86400e3 : undefined;

    const lastByDay = new Map();
    hist.forEach(h => lastByDay.set(dayKey(h.t), h));
    const bigJumps = rows.filter(r => r.cc >= 200).sort((a, b) => b.cc - a.cc);
    const jumpPoints = bigJumps.map(r => {
      const h = lastByDay.get(r.k);
      if (!h) return null;
      return { x: Date.parse(h.t), y: h.cybercab + h.modely, p: h, jump: r.cc };
    }).filter(Boolean);
    const jumpNote = $("growth-jump");
    if (jumpNote) {
      const ratio = state.latest.counts.modely ? (state.latest.counts.cybercab / state.latest.counts.modely).toFixed(1) : "—";
      const jumpBits = bigJumps.slice(0, 3).map(r => "+" + fmt(r.cc) + " on " + fmtCT(r.t, { month: "short", day: "numeric", year: "numeric" }));
      jumpNote.textContent = jumpBits.length
        ? "Cybercabs are " + ratio + "× the Model Y count on the Texas roster. Gold markers flag the big Cybercab days: " + jumpBits.join(", ") + "."
        : "Cybercabs are " + ratio + "× the Model Y count on the Texas roster.";
    }
    charts.growth = new Chart($("chart").getContext("2d"), {
      type: "line",
      data: { datasets: [
        { label: "Model Y", data: mk("modely"), borderColor: cY, backgroundColor: rgba(cY, .28), fill: "origin", borderWidth: 2, tension: 0, ...styleFor(cY) },
        { label: "Cybercab", data: mk("cybercab"), borderColor: cC, backgroundColor: rgba(cC, .38), fill: "-1", borderWidth: 2, tension: 0, ...styleFor(cC) },
        { label: "Big jump", data: jumpPoints, borderColor: "#f6d98a", backgroundColor: "#f6d98a", pointRadius: 7, pointHoverRadius: 9, showLine: false, fill: false, stack: "jump" },
      ]},
      options: {
        maintainAspectRatio: false, animation: { duration: 500 },
        interaction: { mode: "index", intersect: false },
        onHover: (e, els) => {
          if (els && els.length) {
            const raw = els[0].element.$context.raw;
            const p = raw.p;
            if (!p) return;
            readout(p, fmtCT(p.t, { month: "short", day: "numeric", year: "numeric" }) + (p.backfilled ? " · from an @fsd_database post" : ""));
          }
        },
        plugins: { legend: { display: false }, tooltip: {
          enabled: true,
          backgroundColor: css("--tip"), titleColor: css("--text"), bodyColor: css("--muted"), borderColor: css("--line"), borderWidth: 1, padding: 10,
          callbacks: {
            title: items => {
              const p = items[0] && items[0].raw && items[0].raw.p;
              return p ? fmtCT(p.t, { month: "short", day: "numeric", year: "numeric" }) : "";
            },
            label: item => {
              const p = item.raw && item.raw.p;
              if (!p) return "";
              if (item.dataset.label === "Big jump") return " Cybercab jump: +" + fmt(item.raw.jump);
              const ratio = p.modely ? (p.cybercab / p.modely).toFixed(1) + "×" : "—";
              if (item.dataset.label === "Cybercab") return " Cybercab: " + fmt(p.cybercab) + " · ratio " + ratio;
              if (item.dataset.label === "Model Y") return " Model Y: " + fmt(p.modely);
              return " " + item.dataset.label + ": " + fmt(item.parsed.y);
            },
          },
        } },
        scales: {
          x: { type: "time", min: xMin, time: { tooltipFormat: "PP" }, grid: { display: false }, border: { color: grid }, ticks: { maxRotation: 0, autoSkipPadding: 24 } },
          y: { stacked: true, beginAtZero: true, grid: { color: grid }, border: { display: false }, ticks: { callback: v => fmt(v), maxTicksLimit: 6 } },
        },
      },
      plugins: [crosshair],
    });
    $("chart").onmouseleave = resetReadout;
    $("chart").ontouchend = () => setTimeout(resetReadout, 2500);

    // daily adds bars, newest 30 rows with data (chronological)
    const last = rows.slice(-30);
    charts.bars = new Chart($("bars").getContext("2d"), {
      type: "bar",
      data: {
        labels: last.map(r => fmtCT(r.t, { month: "short", day: "numeric" })),
        datasets: [
          { label: "Cybercab", data: last.map(r => r.cc), backgroundColor: cC, borderRadius: 3, stack: "s" },
          { label: "Model Y", data: last.map(r => r.my), backgroundColor: cY, borderRadius: 3, stack: "s" },
        ],
      },
      options: {
        maintainAspectRatio: false, animation: { duration: 500 },
        interaction: { mode: "index", intersect: false },
        plugins: { legend: { display: false }, tooltip: {
          backgroundColor: css("--tip"), titleColor: css("--text"), bodyColor: css("--muted"), borderColor: css("--line"), borderWidth: 1, padding: 10,
          callbacks: { label: i => ` ${i.dataset.label}: ${sgn(i.parsed.y)}` },
        } },
        scales: {
          x: { stacked: true, grid: { display: false }, border: { color: grid }, ticks: { maxRotation: 0, autoSkipPadding: 14 } },
          y: { stacked: true, beginAtZero: true, grid: { color: grid }, border: { display: false }, ticks: { callback: v => fmt(v), maxTicksLimit: 5 } },
        },
      },
    });
    resetReadout();
  }

  // ---------- daily table ----------
  function daily(rowsChrono) {
    const rows = rowsChrono.slice().reverse();
    let shown = 10;
    const cell = v => `<td class="r ${v > 0 ? "pos" : v === 0 ? "zero" : ""}">${sgn(v)}</td>`;
    const render = () => {
      $("days").innerHTML = rows.slice(0, shown).map(r => {
        const date = fmtCT(r.t, { weekday: "short", month: "short", day: "numeric" });
        const note = r.since ? `<span class="since">since ${fmtCT(r.since, { month: "short", day: "numeric" })}</span>` : "";
        return `<tr><td>${date}${note}</td>${cell(r.cc)}${cell(r.my)}${cell(r.cc + r.my)}<td class="r hide-sm">${fmt(r.endCc)}</td><td class="r hide-sm">${fmt(r.endTotal)}</td></tr>`;
      }).join("");
      $("days-more").style.display = rows.length > shown ? "flex" : "none";
    };
    $("days-more").onclick = () => { shown += 20; render(); };
    render();
  }

  // ---------- shared VIN helpers ----------
  const YEARS = { P: 2023, R: 2024, S: 2025, T: 2026, V: 2027, W: 2028, X: 2029, Y: 2030 };
  const modelYear = vin => YEARS[vin[9]] || "?";
  const serialOf = vin => vin.slice(-6);
  const TYPE = { cybercab: "Cybercab", modely: "Model Y" };
  const PALETTE = ["#f0d48a", "#7ddea0", "#ff9f43", "#f0a3c2", "#9ad7ff", "#e0b04a", "#c4b5fd", "#f5f0e6"];
  const dayLabel = k => { // "MM/DD/YYYY" key -> "Nov 26"
    const [m, d, y] = k.split("/").map(Number);
    return new Date(Date.UTC(y, m - 1, d, 12)).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric" });
  };
  const batchOf = v => v.initial ? "launch" : dayKey(v.first_seen);
  const batchName = k => k === "launch" ? "On roster when tracking began" : "Listed " + dayLabel(k);
  // batch colors, one per listing day, oldest first (launch = a muted base)
  function batchColors(vehicles) {
    const keys = [...new Set(vehicles.map(batchOf))].filter(k => k !== "launch")
      .sort((a, b) => a.slice(6).localeCompare(b.slice(6)) || a.localeCompare(b));
    const m = { launch: css("--launch") };
    keys.forEach((k, i) => m[k] = PALETTE[i % PALETTE.length]);
    return m;
  }

  // ---------- every-VIN grid (production order) ----------
  function vinGrid(latest) {
    let type = "cybercab";
    const colors = batchColors(latest.vehicles);
    const draw = () => {
      const list = latest.vehicles.filter(v => v.type === type).sort((a, b) => serialOf(a.vin).localeCompare(serialOf(b.vin)));
      $("vgrid").innerHTML = list.map((v, i) => `<i data-i="${i}" style="background:${colors[batchOf(v)]}"></i>`).join("");
      $("vgrid").onclick = $("vgrid").onmouseover = e => {
        const el = e.target.closest("i"); if (!el) return;
        const v = list[+el.dataset.i];
        $("vin-read").innerHTML = `<b class="mono">${v.vin}</b> · ${TYPE[v.type]} · model year ${modelYear(v.vin)} · serial ${serialOf(v.vin)} · ` +
          (v.initial ? "on roster when tracking began" : "first listed " + fmtCT(v.first_seen, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) + " CT");
      };
      $("vgrid").onmouseleave = () => { $("vin-read").textContent = "Hover or tap a square to see its VIN."; };
      const counts = {}; list.forEach(v => counts[batchOf(v)] = (counts[batchOf(v)] || 0) + 1);
      $("vlegend").innerHTML = Object.keys(counts).sort((a, b) => (a === "launch" ? -1 : b === "launch" ? 1 : 0) || a.slice(6).localeCompare(b.slice(6)) || a.localeCompare(b))
        .map(k => `<span><i class="sw" style="background:${colors[k]}"></i>${batchName(k)} <b>${fmt(counts[k])}</b></span>`).join("");
      const lo = serialOf(list[0].vin), hi = serialOf(list[list.length - 1].vin);
      $("grid-note").textContent = `${fmt(list.length)} ${TYPE[type]} VINs, serials ${lo} to ${hi}. Gaps in the serial numbers are cars that aren't on the roster (yet).`;
    };
    document.querySelectorAll("#grid-type button").forEach(b => b.onclick = () => {
      document.querySelectorAll("#grid-type button").forEach(x => x.classList.toggle("on", x === b));
      type = b.dataset.t; draw();
    });
    draw();
  }

  // ---------- model years + batches ----------
  function yearsAndBatches(latest) {
    const by = {};
    latest.vehicles.forEach(v => { const y = modelYear(v.vin); (by[v.type] = by[v.type] || {})[y] = ((by[v.type] || {})[y] || 0) + 1; });
    const ycol = { 2026: css("--c"), 2027: css("--c2"), "?": css("--faint") };
    $("years-bars").innerHTML = ["cybercab", "modely"].map(t => {
      const tot = Object.values(by[t] || {}).reduce((a, b) => a + b, 0) || 1;
      const segs = Object.entries(by[t] || {}).sort().map(([y, n]) =>
        `<span class="seg-b" style="width:${n / tot * 100}%;background:${t === "modely" ? (y == 2026 ? css("--y") : css("--y2")) : (ycol[y] || css("--faint"))}" title="${y}: ${fmt(n)}"></span>`).join("");
      const lab = Object.entries(by[t] || {}).sort().map(([y, n]) => `<span><b>${fmt(n)}</b> model year ${y}</span>`).join("");
      return `<div class="yrow"><div class="yhead"><span class="split-name"><i class="sw sw-${t === "modely" ? "y" : "c"}"></i>${TYPE[t]}</span><span class="muted">${fmt(tot)} total</span></div><div class="ybar">${segs}</div><div class="ylab">${lab}</div></div>`;
    }).join("");

    const groups = {};
    latest.vehicles.forEach(v => { const k = batchOf(v); const g = groups[k] = groups[k] || { cybercab: 0, modely: 0 }; g[v.type]++; });
    const keys = Object.keys(groups).filter(k => k !== "launch").sort((a, b) => b.slice(6).localeCompare(a.slice(6)) || b.localeCompare(a));
    const max = Math.max(1, ...keys.map(k => groups[k].cybercab + groups[k].modely));
    const row = (name, g, cls = "") => `<div class="brow ${cls}"><span class="bname">${name}</span><span class="btrack"><span style="width:${g.cybercab / max * 100}%;background:${css("--c")}"></span><span style="width:${g.modely / max * 100}%;background:${css("--y")}"></span></span><span class="bnum">${g.cybercab ? `<b class="cc">+${fmt(g.cybercab)}</b>` : ""}${g.modely ? `<b class="my">+${fmt(g.modely)}</b>` : ""}</span></div>`;
    $("batches").innerHTML = `<h3>Listed per day <span class="muted tiny">(since tracking began)</span></h3>` +
      keys.map(k => row(dayLabel(k), groups[k])).join("") +
      (groups.launch ? `<div class="brow base"><span class="bname">Launch roster</span><span class="bnote">${fmt(groups.launch.cybercab)} Cybercab · ${fmt(groups.launch.modely)} Model Y already listed when tracking began</span></div>` : "");
  }

  // ---------- what changed (from history.json) ----------
  function timeline(hist) {
    const ev = [];
    for (let i = 1; i < hist.length; i++) {
      const a = hist[i - 1], b = hist[i];
      const dc = b.cybercab - a.cybercab, dm = b.modely - a.modely;
      if (!dc && !dm) continue;
      ev.push({ t: b.t, dc, dm, total: b.total, cc: b.cybercab, gap: (Date.parse(b.t) - Date.parse(a.t)) / 86400e3, prev: a.t, bf: !!b.backfilled, src: b.source });
    }
    ev.reverse();
    let shown = 6;
    const base = hist[0];
    const render = () => {
      const items = ev.slice(0, shown).map(e => {
        const badges = [e.dc ? `<span class="bdg cc">${sgn(e.dc)} Cybercab</span>` : "", e.dm ? `<span class="bdg my">${sgn(e.dm)} Model Y</span>` : ""].join("");
        const meta = [
          `Texas roster ${fmt(e.total)}`,
          e.gap > 1.5 ? `since ${fmtCT(e.prev, { month: "short", day: "numeric" })} (no checks in between)` : "",
          e.bf && e.src ? `<a href="${e.src}" target="_blank" rel="noopener">source post on X</a>` : (e.bf ? "from an X post" : "tracked by this site"),
        ].filter(Boolean).join(" · ");
        return `<li><span class="dot ${e.bf ? "bf" : ""}"></span><div><div class="tl-top"><b>${fmtCT(e.t, { weekday: "short", month: "short", day: "numeric", year: "numeric" })}</b>${badges}</div><div class="tl-meta">${meta}</div></div></li>`;
      }).join("");
      const end = shown >= ev.length && base ? `<li><span class="dot bf"></span><div><div class="tl-top"><b>${fmtCT(base.t, { month: "short", day: "numeric", year: "numeric" })}</b><span class="bdg flat">First data point</span></div><div class="tl-meta">${fmt(base.cybercab)} Cybercab · ${fmt(base.modely)} Model Y${base.source ? ` · <a href="${base.source}" target="_blank" rel="noopener">source post on X</a>` : ""}</div></div></li>` : "";
      $("timeline").innerHTML = items + end;
      $("tl-more").style.display = ev.length > shown ? "flex" : "none";
    };
    $("tl-more").onclick = () => { shown += 8; render(); };
    render();
  }

  // ---------- vehicle explorer ----------
  function explorer(latest) {
    const all = latest.vehicles;
    const years = [...new Set(all.map(v => modelYear(v.vin)))].sort();
    $("f-year").innerHTML += years.map(y => `<option value="${y}">${y}</option>`).join("");
    const bkeys = [...new Set(all.map(batchOf))].sort((a, b) => (a === "launch" ? -1 : b === "launch" ? 1 : 0) || a.slice(6).localeCompare(b.slice(6)) || a.localeCompare(b));
    $("f-batch").innerHTML += bkeys.map(k => `<option value="${k}">${k === "launch" ? "Launch roster (before tracking)" : dayLabel(k)}</option>`).join("");
    let shown = 25, list = [];
    const sorters = {
      new: (a, b) => b.first_seen.localeCompare(a.first_seen) || serialOf(b.vin).localeCompare(serialOf(a.vin)),
      "serial-d": (a, b) => serialOf(b.vin).localeCompare(serialOf(a.vin)),
      "serial-a": (a, b) => serialOf(a.vin).localeCompare(serialOf(b.vin)),
    };
    const apply = () => {
      const q = $("vin-search").value.trim().toUpperCase(), t = $("f-type").value, y = $("f-year").value, bt = $("f-batch").value;
      list = all.filter(v => (!q || v.vin.includes(q)) && (!t || v.type === t) && (!y || String(modelYear(v.vin)) === y) && (!bt || batchOf(v) === bt)).sort(sorters[$("f-sort").value]);
      render();
    };
    const render = () => {
      $("vrows").innerHTML = list.slice(0, shown).map(v => {
        const isNew = !v.initial && (Date.parse(latest.checked_at) - Date.parse(v.first_seen) < 86400e3);
        const when = v.initial ? "Launch roster" : fmtCT(v.first_seen, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
        return `<tr class="${isNew ? "new" : ""}"><td class="mono"><i class="sw sw-${v.type === "modely" ? "y" : "c"} show-sm"></i>${v.vin.slice(0, 8)}<em>${v.vin.slice(8)}</em></td><td class="hide-sm"><span class="pill ${v.type}">${TYPE[v.type]}</span></td><td class="hide-sm">${modelYear(v.vin)}</td><td class="hide-sm mono">${serialOf(v.vin)}</td><td class="r muted">${when}</td></tr>`;
      }).join("") || `<tr><td colspan="5" class="muted">No vehicles match.</td></tr>`;
      $("vcount").textContent = `Showing ${fmt(Math.min(shown, list.length))} of ${fmt(list.length)} vehicles`;
      $("more").style.display = list.length > shown ? "inline-flex" : "none";
    };
    $("more").onclick = () => { shown += 50; render(); };
    ["vin-search", "f-type", "f-year", "f-batch", "f-sort"].forEach(id => $(id).addEventListener(id === "vin-search" ? "input" : "change", () => { shown = 25; apply(); }));
    $("csv").onclick = () => {
      const rows = [["vin", "type", "model_year", "serial", "first_seen_utc", "on_roster_when_tracking_began"], ...list.map(v => [v.vin, v.type, modelYear(v.vin), serialOf(v.vin), v.first_seen, v.initial])];
      const blob = new Blob([rows.map(r => r.join(",")).join("\n")], { type: "text/csv" });
      const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "cybercab-radar-vehicles.csv"; a.click();
    };
    apply();
  }


  // ---------- robotaxi zones ----------
  let zonesData = null, zoneMap = null, zoneTiles = null, zoneLayers = {}, zoneFilter = "all", selectedZone = null;
  let statesFile = null, stateLabelLayer = null, stateLabelControl = null, usShown = null, stateLabelResize = false;
  const STATE_NAMES = { TX: "Texas", FL: "Florida", CA: "California", AZ: "Arizona", NV: "Nevada" };
  const TESLA_ORDER = ["austin", "dallas", "houston", "san-antonio", "fort-worth", "miami", "tampa", "orlando", "las-vegas", "jacksonville", "phoenix", "bay-area"];

  function setZoneTiles() {
    if (!zoneMap || !window.L) return;
    if (zoneTiles) return;
    // Standard OSM raster tiles — free, no API key. Dark mode inverts only the tile pane (see CSS).
    zoneTiles = L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> · Outlines traced by Cybercab Radar from Tesla\'s official maps, except the Bay Area (Robotaxi Tracker, CC BY 4.0). Houston keeps its earlier outline.',
      maxZoom: 19,
    }).addTo(zoneMap);
  }

  const statusLabel = z => z.status === "announced" ? "Coming soon"
    : z.supervision === "safety_driver" ? "Safety driver"
    : z.supervision === "unsupervised" ? "Unsupervised"
    : "Live";
  const statusClass = z => z.status === "announced" ? "wait"
    : z.supervision === "safety_driver" ? "safe"
    : "go";

  function vehicleLine(z) {
    const v = z.vehicles || {};
    if (typeof v.cybercab === "number" && typeof v.modely === "number") {
      return fmt(v.cybercab) + " Cybercab · " + fmt(v.modely) + " Model Y";
    }
    if (z.cybercab_rides) return "Cybercab and Model Y — split not reported";
    if (z.supervision === "safety_driver") return "Model Y with a safety driver — Cybercab count not reported";
    return "Vehicle mix not reported";
  }

  function zonePopup(z) {
    const cars = z.cars || {};
    const n = cars.in_service == null ? "Car count not reported" : fmt(cars.in_service) + " cars · Robotaxi Tracker";
    const area = z.area_sq_mi != null ? fmt(z.area_sq_mi) + " sq mi" : "Area not reported";
    const stale = z.geofence && z.geofence.stale ? `<div class="tl-meta">Map outline is older (${z.geofence.as_of}): ${z.geofence.note}</div>` : (z.geofence_note ? `<div class="tl-meta">${z.geofence_note}</div>` : "");
    return `<b>${z.name}, ${z.state}</b><div>${n} · ${area}</div><div class="tl-meta">${statusLabel(z)}${cars.as_of_label ? " · as of " + cars.as_of_label : ""}</div>${stale}`;
  }

  function visibleZones() {
    const all = (zonesData && zonesData.zones) || [];
    if (zoneFilter === "all") return all;
    return all.filter(z => z.status === zoneFilter);
  }

  function paintZoneCards() {
    const grid = $("zone-grid");
    if (!grid || !zonesData) return;
    const zones = visibleZones();
    grid.innerHTML = zones.map(z => {
      const cars = z.cars || {};
      const known = cars.in_service != null;
      const conf = cars.confidence ? cars.confidence + " confidence" : "";
      const lookup = z.tesla_lookup
        ? (z.tesla_lookup.combined_with
            ? `Tesla lookup, via Robotaxi Tracker: ${fmt(z.tesla_lookup.count)} (Dallas–Fort Worth combined)`
            : `Tesla lookup, via Robotaxi Tracker: ${fmt(z.tesla_lookup.count)}`)
        : "";
      const est = z.estimated_active && z.estimated_active.count
        ? `Robotaxi Tracker estimate ~${fmt(z.estimated_active.count)}` + (z.estimated_active.range ? ` (likely ${fmt(z.estimated_active.range[0])}–${fmt(z.estimated_active.range[1])})` : "")
        : (z.estimated_active && z.estimated_active.floor != null ? `Robotaxi Tracker estimate ${fmt(z.estimated_active.floor)}+` : "");
      const area = z.area_sq_mi != null ? `<span><b>${fmt(z.area_sq_mi)} sq mi</b> service area${z.area_as_of ? " · as of " + z.area_as_of.slice(5).replace("-", "/") : ""}</span>` : (z.status === "announced" ? `<span>Service area not reported</span>` : "");
      const launched = z.launched_label ? `<span>Launched <b>${z.launched_label}</b></span>` : "";
      const src = (cars.source && cars.source.url) || z.page || (z.announce_source && z.announce_source.url);
      const srcLabel = src && /robotaxitracker\.com/.test(src) ? "Source: Robotaxi Tracker"
        : src && /tesla\.com/.test(src) ? "Source: tesla.com/robotaxi"
        : (cars.source && cars.source.label) || (z.announce_source && z.announce_source.label) || "Source";
      const note = z.note ? `<span>${z.note}</span>` : "";
      return `<button type="button" class="zone-card ${z.status === "announced" ? "soon" : ""}" data-id="${z.id}" id="zcard-${z.id}">
        <div class="zone-card-top"><div class="zone-name">${z.name}<span>${z.state}</span></div><span class="zpill ${statusClass(z)}">${statusLabel(z)}</span></div>
        <div class="zone-count ${known ? "" : "unknown"}">${known ? fmt(cars.in_service) : "Not reported"}</div>
        <div class="zone-count-sub">${known ? "Robotaxi Tracker count" + (cars.as_of_label ? " · as of " + cars.as_of_label : "") + (conf ? " · " + conf : "") : "No public car count"}</div>
        <div class="zone-meta">
          <span>${vehicleLine(z)}</span>
          ${area}${launched}
          ${lookup ? `<span>${lookup}</span>` : ""}
          ${est ? `<span>${est}</span>` : ""}
          ${note}
        </div>
        ${src ? `<div class="zone-src"><a href="${src}" target="_blank" rel="noopener" onclick="event.stopPropagation()">${srcLabel}</a></div>` : ""}
      </button>`;
    }).join("");
    grid.querySelectorAll(".zone-card").forEach(btn => {
      btn.addEventListener("click", () => focusZone(btn.dataset.id, { scroll: true }));
    });
    if (selectedZone) {
      const on = grid.querySelector('.zone-card[data-id="' + selectedZone + '"]');
      if (on) on.classList.add("on");
    }
  }

  // US total tracked = Texas roster (latest.json) + states.json rows with in_total true.
  // When data/x_count.json has florida.enabled true, Florida's registered count is included too.
  // Florida sightings (that override off) and city zone counts (including Austin) are never added here.
  const num = v => typeof v === "number" && Number.isFinite(v) ? v : null;
  function linkLabel(label, url) {
    if (!label) return "";
    let html = esc(label);
    if (!url) return html;
    const href = esc(url);
    if (label.includes("robotaxitracker.com/permits/arizona")) {
      html = html.replace("robotaxitracker.com/permits/arizona", `<a href="${href}" target="_blank" rel="noopener">robotaxitracker.com/permits/arizona</a>`);
    } else if (label.includes("robotaxitracker.com")) {
      html = html.replace("robotaxitracker.com", `<a href="${href}" target="_blank" rel="noopener">robotaxitracker.com</a>`);
    } else {
      const m = label.match(/@[A-Za-z0-9_]+/);
      if (m) html = html.replace(m[0], `<a href="${href}" target="_blank" rel="noopener">${m[0]}</a>`);
    }
    return html;
  }
  function texasRow(counts) {
    return {
      code: "TX",
      name: "Texas",
      in_total: true,
      cybercab: counts.cybercab,
      modely: counts.modely,
      total: counts.total,
      label: "Texas DMV roster",
      note: "Live roster. City sightings, including Austin, are not added again. This is not a nationwide fleet.",
    };
  }
  function currentRows() {
    if (!state || !state.latest || !statesFile || statesFile.error) return null;
    const rest = (statesFile.states || []).filter(s => s && s.code && s.code !== "TX");
    return [texasRow(state.latest.counts), ...rest].map(applyXOverride);
  }
  // Manual X-reported override (data/x_count.json). Florida only.
  // Enabled: those registered counts are part of the US total. Disabled: sightings stay out of it.
  let xCount = null;
  function xFlorida() {
    const f = xCount && xCount.florida;
    if (!f || f.enabled !== true) return null;
    const cc = num(f.cybercab), my = num(f.modely), tot = num(f.total);
    if (cc == null || my == null || tot == null) return null;
    return f;
  }
  function applyXOverride(s) {
    if (!s || s.code !== "FL" || s.in_total === true) return s;
    const f = xFlorida();
    if (!f) return s;
    return {
      ...s,
      kind: "x_reported",
      in_total: true,
      cybercab: num(f.cybercab),
      modely: num(f.modely),
      total: num(f.total),
      x: f,
      label: f.label,
      source: f.source,
      note: f.note,
    };
  }
  function xMix(f) {
    return `${fmt(f.cybercab)} Cybercabs · ${fmt(f.modely)} Model Ys`;
  }
  function rowParts(s) {
    const cybercab = num(s.cybercab);
    const modely = num(s.modely);
    if (cybercab == null || modely == null) return null;
    const listed = num(s.total);
    return { cybercab, modely, total: listed == null ? cybercab + modely : listed };
  }
  function registryRows(rows) {
    return rows.filter(s => s.in_total === true && s.kind !== "sightings");
  }
  function usTracked(rows) {
    const parts = registryRows(rows).map(rowParts).filter(Boolean);
    return {
      cybercab: parts.reduce((a, p) => a + p.cybercab, 0),
      modely: parts.reduce((a, p) => a + p.modely, 0),
      total: parts.reduce((a, p) => a + p.total, 0),
    };
  }
  function sightingCount(s) {
    if (!s || s.kind !== "sightings") return null;
    const cities = Array.isArray(s.cities) ? s.cities.filter(c => c && typeof c.vehicles === "number") : [];
    if (!cities.length) return null;
    return { vehicles: cities.reduce((a, c) => a + c.vehicles, 0), cities };
  }
  function stateCountHtml(s) {
    if (!s) return "";
    if (s.kind === "x_reported" && s.x) {
      const f = s.x;
      return `<p class="state-kicker">Registered · reported on X</p>
        <p class="state-count"><b>${fmt(f.total)}</b> robotaxis</p>
        <p class="state-src">${xMix(f)}</p>
        <p class="state-src">${linkLabel(s.label, s.source && s.source.url)}</p>
        ${s.note ? `<p class="state-src">${esc(s.note)}</p>` : ""}
        ${f.previous ? `<p class="state-src">${esc(f.previous)}</p>` : ""}`;
    }
    const sightings = sightingCount(s);
    if (sightings) {
      const bits = sightings.cities.map(c => esc(c.name) + " " + fmt(c.vehicles)).join(" · ");
      return `<p class="state-kicker">Reported sightings</p>
        <p class="state-count sightings"><b>${fmt(sightings.vehicles)}</b> vehicles</p>
        <p class="state-src">${bits}</p>
        <p class="state-src">${linkLabel(s.label, s.source && s.source.url)}</p>
        ${s.note ? `<p class="state-src">${esc(s.note)}</p>` : ""}`;
    }
    if (s.in_total === true) {
      const p = rowParts(s);
      if (!p) return "";
      return `<p class="state-kicker">Registry</p>
        <p class="state-count"><b>${fmt(p.cybercab)}</b> Cybercabs · <b>${fmt(p.modely)}</b> Model Ys · <b>${fmt(p.total)}</b> total</p>
        <p class="state-src">${linkLabel(s.label, s.source && s.source.url)}</p>
        ${s.note ? `<p class="state-src">${esc(s.note)}</p>` : ""}`;
    }
    if (s.label || s.note) {
      return `<p class="state-count none">${linkLabel(s.label || "No public per-vehicle roster", s.source && s.source.url)}</p>${s.note ? `<p class="state-src">${esc(s.note)}</p>` : ""}`;
    }
    return "";
  }
  function paintUsTotal(rows) {
    const t = usTracked(rows);
    const key = t.cybercab + ":" + t.modely + ":" + t.total;
    if (usShown !== key) {
      usShown = key;
      countUp($("us-cc"), t.cybercab);
      countUp($("us-my"), t.modely);
      countUp($("us-tot"), t.total);
    }
    const flIn = rows.find(s => s.code === "FL" && s.kind === "x_reported" && s.in_total === true && s.x);
    const flOut = rows.find(s => s.code === "FL" && s.in_total !== true);
    const seen = sightingCount(flOut);
    const call = $("us-florida-call");
    if (flIn) {
      const f = flIn.x;
      if (call) call.hidden = false;
      $("us-florida").textContent = "includes " + fmt(f.total) + " registered in Florida";
      $("us-florida-sub").textContent = xMix(f);
      $("us-florida-label").innerHTML = linkLabel(flIn.label, flIn.source && flIn.source.url);
      $("us-florida-note").textContent = [flIn.note, f.previous].filter(Boolean).join(" ");
    } else if (seen) {
      if (call) call.hidden = false;
      $("us-florida").textContent = "plus " + fmt(seen.vehicles) + " reported in Florida";
      $("us-florida-sub").textContent = seen.cities.map(c => c.name + " " + fmt(c.vehicles)).join(" · ");
      $("us-florida-label").innerHTML = linkLabel(flOut.label, flOut.source && flOut.source.url);
      $("us-florida-note").textContent = flOut.note || "";
    } else if (call) {
      call.hidden = true;
    }
    $("us-breakdown").innerHTML = registryRows(rows).map(s => {
      const p = rowParts(s);
      if (!p) return "";
      const label = linkLabel(s.label, s.source && s.source.url);
      return `<li><b>${esc(s.name)}</b> ${fmt(p.cybercab)} Cybercabs · ${fmt(p.modely)} Model Ys · ${fmt(p.total)} total${label ? `<span>${label}</span>` : ""}${s.note ? `<span>${esc(s.note)}</span>` : ""}</li>`;
    }).join("");
    const note = $("us-total-note");
    if (note) {
      note.textContent = flIn
        ? "Sum of those registries, including Florida. Not a nationwide fleet. VIN overlap across states is not verified. Registered is not the same as giving rides."
        : "Sum of those registries. Not a nationwide fleet. The Florida sightings line is not included.";
    }
  }
  function refreshTracked() {
    const rows = currentRows();
    if (!rows) {
      if (statesFile && statesFile.error && $("us-total-note")) {
        $("us-cc").textContent = "—";
        $("us-my").textContent = "—";
        $("us-tot").textContent = "—";
        $("us-total-note").textContent = "Other state registries could not be loaded, so the US total is not shown.";
        const call = $("us-florida-call");
        if (call) call.hidden = true;
      }
      return;
    }
    paintUsTotal(rows);
    renderUsaMilestone(usTracked(rows).total);
    updateFleetShare();
    if (zonesData) paintStates();
    if (zoneMap) drawStateLabels();
  }
  async function loadXCount() {
    try { xCount = await getJSON("x_count.json"); } catch (err) { xCount = null; }
  }
  async function loadStates() {
    await loadXCount();
    try {
      const file = await getJSON("states.json");
      if (!file || !Array.isArray(file.states)) throw new Error("states.json");
      statesFile = file;
    } catch (err) {
      console.error(err);
      statesFile = { states: [], error: true };
    }
    refreshTracked();
  }
  function labelBits(rows) {
    const out = [];
    rows.forEach(s => {
      const seen = sightingCount(s);
      if (s.kind === "x_reported" && s.x) {
        const f = s.x;
        out.push({
          code: "FL",
          cls: "fl",
          html: `<strong>Florida · ${fmt(f.total)} registered</strong><em>${fmt(f.cybercab)} CC · ${fmt(f.modely)} MY · reported on X</em>`,
          popup: `<b>Florida</b><div>${fmt(f.total)} registered robotaxis</div><div class="tl-meta">${xMix(f)}</div><div class="tl-meta">${linkLabel(s.label, s.source && s.source.url)}</div>${s.note ? `<div class="tl-meta">${esc(s.note)}</div>` : ""}`,
          size: [176, 54],
        });
      } else if (s.in_total === true && rowParts(s)) {
        const parts = rowParts(s);
        out.push({
          code: s.code,
          cls: s.code === "TX" ? "tx" : "az",
          html: `<strong>${esc(s.name)} · ${fmt(parts.total)}</strong><em>${fmt(parts.cybercab)} CC · ${fmt(parts.modely)} MY</em>`,
          popup: `<b>${esc(s.name)}</b><div>${fmt(parts.cybercab)} Cybercabs · ${fmt(parts.modely)} Model Ys · ${fmt(parts.total)} total</div><div class="tl-meta">${esc(s.label || "")}</div>${s.note ? `<div class="tl-meta">${esc(s.note)}</div>` : ""}`,
          size: [150, 42],
        });
      } else if (seen) {
        const bits = seen.cities.map(c => esc(c.name) + " " + fmt(c.vehicles)).join(" · ");
        out.push({
          code: "FL",
          cls: "fl",
          html: `<strong>Florida · ${fmt(seen.vehicles)} reported</strong><em>reported sightings, not a registry count</em>`,
          popup: `<b>Florida</b><div>plus ${fmt(seen.vehicles)} reported</div><div class="tl-meta">${bits}</div><div class="tl-meta">${esc(s.label || "")}</div>${s.note ? `<div class="tl-meta">${esc(s.note)}</div>` : ""}`,
          size: [176, 54],
        });
      }
    });
    const order = { TX: 0, FL: 1, AZ: 2 };
    out.sort((a, b) => (order[a.code] ?? 9) - (order[b.code] ?? 9));
    return out;
  }
  function clearStateLabels() {
    if (stateLabelLayer && zoneMap) zoneMap.removeLayer(stateLabelLayer);
    stateLabelLayer = null;
    if (stateLabelControl && zoneMap) zoneMap.removeControl(stateLabelControl);
    stateLabelControl = null;
  }
  function drawStateLabels() {
    if (!zoneMap || !window.L) return;
    const rows = currentRows();
    if (!rows) return;
    if (!stateLabelResize) {
      stateLabelResize = true;
      zoneMap.on("resize", () => drawStateLabels());
    }
    clearStateLabels();
    const bits = labelBits(rows);
    const Stack = L.Control.extend({
      onAdd() {
        const div = L.DomUtil.create("div", "map-count-stack");
        div.innerHTML = bits.map(b => `<button type="button" class="map-count ${b.cls}">${b.html}</button>`).join("");
        L.DomEvent.disableClickPropagation(div);
        div.querySelectorAll(".map-count").forEach((btn, i) => {
          L.DomEvent.on(btn, "click", () => {
            const at = { TX: [31.0, -99.0], FL: [28.1, -81.6], AZ: [34.3, -111.7] }[bits[i].code];
            if (at) L.popup({ maxWidth: 280 }).setLatLng(at).setContent(bits[i].popup).openOn(zoneMap);
          });
        });
        return div;
      },
    });
    stateLabelControl = new Stack({ position: "topright" });
    stateLabelControl.addTo(zoneMap);
  }

  function paintStates() {
    const grid = $("state-grid");
    if (!grid || !zonesData) return;
    const groups = new Map();
    (zonesData.zones || []).forEach(z => {
      const list = groups.get(z.state) || [];
      list.push(z);
      groups.set(z.state, list);
    });
    const tracked = new Map((currentRows() || []).map(s => [s.code, s]));
    const rankState = zones => {
      const live = zones.filter(z => z.status === "live" && z.supervision !== "safety_driver").length;
      const any = zones.filter(z => z.status === "live").length;
      return live * 100 + any;
    };
    const rankCity = z => z.status === "announced" ? 2 : z.supervision === "safety_driver" ? 1 : 0;
    const lead = { TX: 0, FL: 1, AZ: 2 };
    const states = [...groups.entries()].sort((a, b) => {
      const la = lead[a[0]], lb = lead[b[0]];
      if (la != null || lb != null) {
        if (la == null) return 1;
        if (lb == null) return -1;
        if (la !== lb) return la - lb;
      }
      const d = rankState(b[1]) - rankState(a[1]);
      if (d) return d;
      return (STATE_NAMES[a[0]] || a[0]).localeCompare(STATE_NAMES[b[0]] || b[0]);
    });
    grid.innerHTML = states.map(([code, zones]) => {
      const sorted = zones.slice().sort((a, b) => {
        const d = rankCity(a) - rankCity(b);
        if (d) return d;
        const ia = TESLA_ORDER.indexOf(a.id), ib = TESLA_ORDER.indexOf(b.id);
        return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
      });
      const nLive = zones.filter(z => z.status === "live" && z.supervision !== "safety_driver").length;
      const nSafe = zones.filter(z => z.status === "live" && z.supervision === "safety_driver").length;
      const nSoon = zones.filter(z => z.status === "announced").length;
      const bits = [];
      if (nLive) bits.push(nLive + " live");
      if (nSafe) bits.push(nSafe + " supervised");
      if (nSoon) bits.push(nSoon + " coming soon");
      const rows = sorted.map(z => `<button type="button" class="city-btn" data-id="${z.id}"><span class="city-name">${z.name}</span><span class="zpill ${statusClass(z)}">${statusLabel(z)}</span></button>`).join("");
      const feat = code === "TX" ? " tx" : code === "FL" ? " fl" : "";
      return `<section class="state-block${feat}"><div class="state-head"><h3>${STATE_NAMES[code] || code}</h3><span>${bits.join(" · ")}</span></div>${stateCountHtml(tracked.get(code))}<div class="city-list">${rows}</div></section>`;
    }).join("");
    grid.querySelectorAll(".city-btn").forEach(btn => {
      btn.addEventListener("click", () => focusZone(btn.dataset.id));
    });
    if (selectedZone) {
      const on = grid.querySelector('.city-btn[data-id="' + selectedZone + '"]');
      if (on) on.classList.add("on");
    }
  }

  function styleFor(z) {
    const stale = z.geofence && z.geofence.stale;
    const color = z.supervision === "safety_driver" ? css("--warn") : css("--c");
    return {
      color, weight: stale ? 2 : 2, dashArray: stale ? "6 5" : null,
      fillColor: color, fillOpacity: stale ? 0.12 : 0.22, opacity: 0.95,
    };
  }

  async function drawZoneMap() {
    if (!window.L || !zonesData) return;
    const el = $("zone-map");
    if (!el) return;
    if (!zoneMap) {
      zoneMap = L.map(el, {
        scrollWheelZoom: true,
        dragging: true,
        touchZoom: true,
        attributionControl: true,
      });
      setZoneTiles();
    }
    Object.values(zoneLayers).forEach(l => zoneMap.removeLayer(l));
    zoneLayers = {};
    const bounds = [];
    const shown = (zonesData && zonesData.zones) || [];
    for (const z of shown) {
      const group = L.layerGroup().addTo(zoneMap);
      zoneLayers[z.id] = group;
      let added = false;
      if (z.geofence && z.geofence.file) {
        try {
          const r = await fetch(z.geofence.file + bust);
          if (r.ok) {
            const gj = await r.json();
            const layer = L.geoJSON(gj, { style: () => styleFor(z) }).bindPopup(zonePopup(z));
            layer.addTo(group);
            const b = layer.getBounds();
            if (b.isValid()) { bounds.push(b); added = true; }
          }
        } catch (e) {}
      }
      if (z.center) {
        const color = z.status === "announced" ? css("--faint") : (z.supervision === "safety_driver" ? css("--warn") : css("--c"));
        const m = L.circleMarker(z.center, {
          radius: z.status === "announced" ? 7 : 8,
          color, weight: 2, fillColor: z.status === "announced" ? css("--card") : color,
          fillOpacity: z.status === "announced" ? 0.15 : 0.9,
        }).bindPopup(zonePopup(z));
        m.addTo(group);
        if (!added) bounds.push(L.latLng(z.center[0], z.center[1]));
      }
    }
    if (bounds.length) {
      const b = bounds[0];
      bounds.slice(1).forEach(x => x.extend ? b.extend(x) : b.extend(x));
      // mix of LatLngBounds and LatLng
      let all = null;
      bounds.forEach(x => {
        if (x && x.extend && x.isValid && x.isValid()) {
          all = all ? all.extend(x) : x;
        } else {
          all = all ? all.extend(x) : L.latLngBounds([x, x]);
        }
      });
      if (all && all.isValid()) zoneMap.fitBounds(all.pad(0.08), { padding: [28, 28], maxZoom: 5, animate: false });
      else zoneMap.setView([39.5, -98.35], 4);
    } else {
      zoneMap.setView([39.5, -98.35], 4);
    }
    setTimeout(() => zoneMap.invalidateSize(), 80);
    drawStateLabels();
  }

  function mapInView() {
    const map = $("zone-map");
    if (!map) return false;
    const r = map.getBoundingClientRect();
    return r.width > 0 && r.top < window.innerHeight * 0.55 && r.bottom > 160;
  }

  function focusZone(id, opts) {
    selectedZone = id;
    document.querySelectorAll(".zone-card, .city-btn").forEach(c => c.classList.toggle("on", c.dataset.id === id));
    const z = (zonesData.zones || []).find(x => x.id === id);
    if (!z || !zoneMap) return;
    const layer = zoneLayers[id];
    let b = null;
    if (layer) layer.eachLayer(l => { if (l.getBounds) b = l.getBounds(); });
    if (b && b.isValid()) zoneMap.fitBounds(b.pad(0.2));
    else if (z.center) zoneMap.flyTo(z.center, Math.max(z.zoom || 9, 8), { duration: reduceMotion ? 0 : 0.6 });
    if (layer) layer.eachLayer(l => { if (l.openPopup && l.getLatLng) l.openPopup(); });
    if ((opts && opts.scroll) || !mapInView()) {
      const map = $("zone-map");
      if (map) {
        const top = map.getBoundingClientRect().top + window.scrollY - 72;
        window.scrollTo({ top: Math.max(0, top), behavior: reduceMotion ? "auto" : "smooth" });
      }
      setTimeout(() => zoneMap.invalidateSize(), 400);
    }
  }

  function renderZones() {
    if (!zonesData) return;
    const live = zonesData.zones.filter(z => z.status === "live");
    const announced = zonesData.zones.filter(z => z.status === "announced");
    const unsup = live.filter(z => z.supervision !== "safety_driver").length;
    const safe = live.filter(z => z.supervision === "safety_driver").length;
    const safeBit = safe ? `, plus ${safe} supervised` : "";
    $("zone-asof").innerHTML = `Zone cards compiled ${zonesData.updated_label}. ${unsup} unsupervised live areas${safeBit}, and ${announced.length} coming soon. The map above shows every area. Counts on the cards are Robotaxi Tracker's, not a Tesla city fleet and not the Texas DMV roster. Tesla named the unsupervised cities on <a href="https://x.com/Tesla/status/2128604219531989330" target="_blank" rel="noopener">Dec 3, 2026</a> and lists them on <a href="https://www.tesla.com/robotaxi" target="_blank" rel="noopener">tesla.com/robotaxi</a>.`;
    $("zone-footnote").innerHTML = (zonesData.notes || []).join(" ") + ' Source file: <a href="data/zones.json" target="_blank" rel="noopener">data/zones.json</a>.';
    paintStates();
    paintZoneCards();
    drawZoneMap();
  }

  async function loadZones() {
    try {
      const r = await fetch("data/zones.json" + bust);
      if (!r.ok) throw new Error("zones.json " + r.status);
      zonesData = await r.json();
      renderZones();
    } catch (err) {
      console.error(err);
      $("zone-asof").textContent = "Zone data could not be loaded.";
      const g = $("state-grid");
      if (g) g.innerHTML = '<p class="note">City list could not be loaded.</p>';
    }
  }

  document.querySelectorAll("#zone-filter button").forEach(b => b.onclick = () => {
    document.querySelectorAll("#zone-filter button").forEach(x => x.classList.toggle("on", x === b));
    zoneFilter = b.dataset.f;
    if (zonesData) paintZoneCards();
  });

  // ---------- controls ----------
  document.querySelectorAll("#range button").forEach(b => b.onclick = () => {
    document.querySelectorAll("#range button").forEach(x => x.classList.toggle("on", x === b));
    rangeDays = +b.dataset.d;
    if (state) drawCharts();
  });
  $("theme").onclick = () => {
    const next = document.documentElement.getAttribute("data-theme") === "light" ? "dark" : "light";
    document.documentElement.setAttribute("data-theme", next);
    try { localStorage.setItem("cc-theme", next); } catch (e) {}
    if (state) drawCharts();
    setZoneTiles();
  };

  function projectedMiles(miles) {
    const base = miles && miles.value;
    const rate = Number(miles && miles.miles_per_second);
    const t0 = Date.parse(miles && miles.checked_at || "");
    if (typeof base !== "number") return null;
    if (!Number.isFinite(rate) || rate <= 0 || !Number.isFinite(t0)) return base;
    return base + rate * ((Date.now() - t0) / 1000);
  }
  function prettyDay(iso) {
    if (!iso) return "";
    const d = new Date(String(iso).length === 10 ? iso + "T12:00:00Z" : iso);
    if (Number.isNaN(d.getTime())) return String(iso);
    return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
  }
  function safeHttp(url) {
    try {
      const u = new URL(url, location.href);
      if (u.protocol === "https:" || u.protocol === "http:") return u.href;
    } catch (e) {}
    return "";
  }
  async function loadMiles() {
    const note = $("miles-note");
    if (!note) return;
    let miles;
    try { miles = await getJSON("miles.json"); }
    catch (err) {
      console.error(err);
      note.textContent = "Tesla’s mileage figure could not be loaded.";
      return;
    }
    const n = miles && typeof miles.value === "number" ? miles.value : null;
    if (n == null) {
      note.textContent = "No mileage figure is stored yet.";
      return;
    }
    const live = projectedMiles(miles);
    const show = () => { $("miles-count").textContent = fmt(Math.round(projectedMiles(miles))); };
    countUp($("miles-count"), Math.round(live), 1700);
    if (miles.miles_per_second > 0 && Number.isFinite(Date.parse(miles.checked_at || ""))) {
      setTimeout(() => {
        show();
        setInterval(show, 1000);
      }, reduceMotion ? 0 : 1700);
    }
    const asOf = prettyDay(miles.as_of || miles.checked_at);
    const src = safeHttp(miles.source_url);
    const srcHtml = src ? `<a href="${esc(src)}" target="_blank" rel="noopener">${esc(miles.source_label || "Source")}</a>` : "";
    const pace = Number(miles.miles_per_second);
    const paceBit = pace > 0 ? "Counting live · about " + pace + " miles a second" : "";
    $("miles-meta").innerHTML = [paceBit, asOf ? "Checked " + esc(asOf) : "", srcHtml].filter(Boolean).join(" · ");
    note.textContent = miles.note || "";
    const fsd = miles.fsd_supervised;
    const fsdEl = $("miles-fsd");
    if (fsdEl && fsd && typeof fsd.value === "number") {
      const fsrc = safeHttp(fsd.source_url);
      const fhtml = fsrc ? `<a href="${esc(fsrc)}" target="_blank" rel="noopener">${esc(fsd.source_label || "Tesla FSD safety report")}</a>` : "";
      fsdEl.innerHTML = `FSD (Supervised), counted separately: <b>${fmt(fsd.value)}</b> miles${fsd.as_of ? " as of " + esc(prettyDay(fsd.as_of)) : ""}${fhtml ? " · " + fhtml : ""}. ${esc(fsd.note || "")}`;
    }
  }
  let newsItems = [];
  let newsFilter = "all";
  function newsHay(it) {
    return (String(it.title || "") + " " + String(it.source || "")).toLowerCase();
  }
  function newsMatches(it, filter) {
    if (filter === "all") return true;
    if (filter === "hess") return String(it.source || "").replace(/^@/, "").trim().toLowerCase() === "hesscone";
    const hay = newsHay(it);
    if (filter === "cybercab") return hay.includes("cybercab");
    if (filter === "robotaxi") return hay.includes("robotaxi");
    if (filter === "fsd") return /\bfsd\b/.test(hay) || hay.includes("full self-driving");
    return true;
  }
  function renderNews() {
    const grid = $("news-grid");
    if (!grid) return;
    const items = newsItems.filter(it => newsMatches(it, newsFilter));
    if (!newsItems.length) {
      grid.innerHTML = '<p class="note">No headlines yet.</p>';
      return;
    }
    if (!items.length) {
      grid.innerHTML = '<p class="note">No headlines match that filter.</p>';
      return;
    }
    const when = iso => {
      const d = new Date(iso);
      if (Number.isNaN(d.getTime())) return "";
      return fmtCT(iso, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) + " CT";
    };
    grid.innerHTML = items.map(it => {
      const href = safeHttp(it.link);
      return `<a class="news-card" href="${esc(href)}" target="_blank" rel="noopener"><span class="news-kicker">${esc(it.source || "News")}</span><span class="news-title">${esc(it.title)}</span><time datetime="${esc(it.date || "")}">${esc(when(it.date))}</time></a>`;
    }).join("");
  }
  function bindNewsFilters() {
    const bar = $("news-filters");
    if (!bar || bar._bound) return;
    bar._bound = true;
    bar.querySelectorAll("button").forEach(btn => {
      btn.addEventListener("click", () => {
        newsFilter = btn.dataset.filter || "all";
        bar.querySelectorAll("button").forEach(other => {
          const on = other === btn;
          other.classList.toggle("on", on);
          other.setAttribute("aria-selected", on ? "true" : "false");
        });
        renderNews();
      });
    });
  }
  async function loadNews() {
    const grid = $("news-grid");
    if (!grid) return;
    let news;
    try { news = await getJSON("news.json"); }
    catch (err) {
      console.error(err);
      grid.innerHTML = '<p class="note">News could not be loaded.</p>';
      return;
    }
    newsItems = (news.items || []).filter(it => it && it.title && safeHttp(it.link)).slice(0, 15);
    bindNewsFilters();
    renderNews();
    if (news.updated_at && $("news-sub")) {
      $("news-sub").textContent = "Recent Cybercab and Tesla Robotaxi headlines, from public RSS feeds. Updated " + checkedStr(news.updated_at) + ".";
    }
  }

  function ctDayISO(iso) {
    const d = new Date(String(iso).length === 10 ? iso + "T12:00:00Z" : iso);
    if (Number.isNaN(d.getTime())) return "";
    return new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
  }
  function addDaysISO(isoDay, n) {
    const [y, m, d] = isoDay.split("-").map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d + n));
    return dt.toISOString().slice(0, 10);
  }
  function renderYearReview() {
    const grid = $("year-grid");
    const rangeEl = $("year-range");
    const gapsEl = $("year-gaps");
    if (!grid) return;
    if (!state || !state.latest || !state.hist || !state.hist.length) {
      grid.innerHTML = '<p class="note">Texas history is not loaded yet.</p>';
      return;
    }
    const hist = state.hist;
    const latest = state.latest;
    const rows = state.rows || [];
    const first = hist[0];
    const last = hist[hist.length - 1];
    const firstDay = ctDayISO(first.t);
    const lastDay = ctDayISO(latest.checked_at || last.t);
    const snapDays = new Set(hist.map(h => ctDayISO(h.t)).filter(Boolean));
    let span = 0, missing = 0;
    if (firstDay && lastDay) {
      for (let d = firstDay; d <= lastDay; d = addDaysISO(d, 1)) {
        span += 1;
        if (!snapDays.has(d)) missing += 1;
      }
    }
    const startCc = first.cybercab;
    const endCc = latest.counts.cybercab;
    const startTotal = first.total;
    const endTotal = latest.counts.total;
    const net = endCc - startCc;
    const best = rows.filter(r => r.cc > 0).slice().sort((a, b) => b.cc - a.cc || String(b.t).localeCompare(String(a.t))).slice(0, 5);
    const gapRows = rows.filter(r => r.since && r.cc > 0);
    const cities = new Map();
    sightingsAll.forEach(s => {
      const key = cityKey(s.city, s.state);
      if (!cities.has(key)) cities.set(key, { city: String(s.city).trim(), state: String(s.state).trim(), n: 0 });
      cities.get(key).n += 1;
    });
    const topCities = [...cities.values()].sort((a, b) => b.n - a.n || a.city.localeCompare(b.city)).slice(0, 5);
    const sightDates = sightingsAll.map(s => String(s.date)).filter(Boolean).sort();
    const sightStart = sightDates[0] || "";
    const sightEnd = sightDates[sightDates.length - 1] || "";
    if (rangeEl) {
      rangeEl.textContent = "Texas DMV history on this site runs from " + prettyDay(firstDay) + " to " + prettyDay(lastDay) + ". Sightings on this site run from " + (sightStart ? prettyDay(sightStart) : "no dated posts") + (sightEnd ? " to " + prettyDay(sightEnd) : "") + ". This is not a full January–December log.";
    }
    const bestHtml = best.length
      ? "<ol>" + best.map(r => {
          const gap = r.since ? " · counted since " + fmtCT(r.since, { month: "short", day: "numeric" }) : "";
          return "<li><b>+" + fmt(r.cc) + "</b> Cybercabs · " + esc(fmtCT(r.t, { month: "short", day: "numeric", year: "numeric" })) + esc(gap) + "</li>";
        }).join("") + "</ol>"
      : "<p>No new Cybercabs were logged in this history.</p>";
    const cityHtml = topCities.length
      ? "<ol>" + topCities.map(c => "<li><b>" + esc(c.city) + ", " + esc(c.state) + "</b> · " + fmt(c.n) + " sighting" + (c.n === 1 ? "" : "s") + "</li>").join("") + "</ol>"
      : "<p>" + (sightingsAll.length ? "No cities to rank." : "Sightings are still loading.") + "</p>";
    grid.innerHTML =
      '<article class="year-card"><h3>Texas fleet growth</h3><div class="year-stat">' + fmt(startCc) + " → " + fmt(endCc) + '</div><p>Cybercabs on the Texas roster, from the first stored snapshot to the latest check. Net change <b>' + (net > 0 ? "+" : "") + fmt(net) + "</b>. Roster total " + fmt(startTotal) + " → " + fmt(endTotal) + ".</p></article>" +
      '<article class="year-card"><h3>Biggest Cybercab days</h3>' + bestHtml + "</article>" +
      '<article class="year-card"><h3>Top sighting cities</h3>' + cityHtml + "<p>City-level posts logged on this site. Live service cities are already left out of that file.</p></article>";
    if (gapsEl) {
      const gapNote = missing
        ? "The daily log has gaps: " + fmt(snapDays.size) + " Central days have a Texas snapshot, and " + fmt(missing) + " calendar days in that range do not. A jump after a gap can include more than one day."
        : "Every calendar day in the Texas history range has a stored snapshot.";
      const folded = gapRows.length
        ? " " + fmt(gapRows.length) + " logged day" + (gapRows.length === 1 ? "" : "s") + " follow a gap of more than a day and a half."
        : "";
      gapsEl.textContent = gapNote + folded + " Numbers come only from this site's history, latest roster, and sightings files.";
    }
  }

  // ---------- sightings (separate file; does not touch the zone map) ----------
  let sightingsMap = null, sightingsTiles = null, sightLayers = {};

  function isoDay(value) {
    const s = String(value || "");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return "";
    const [y, m, d] = s.split("-").map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return "";
    return s;
  }
  function xPostUrl(raw) {
    const href = safeHttp(raw);
    if (!href) return "";
    let u;
    try { u = new URL(href); } catch (e) { return ""; }
    if (u.protocol !== "https:") return "";
    const host = u.hostname.replace(/^www\./, "");
    if (host !== "x.com" && host !== "twitter.com" && host !== "mobile.twitter.com") return "";
    if (!/\/status\/\d+/.test(u.pathname)) return "";
    return u.href;
  }
  function xHandle(author) {
    const h = String(author || "").trim().replace(/^@+/, "");
    if (!h || h.length > 50 || /[\s<>]/.test(h)) return "";
    return h;
  }
  function validSighting(s) {
    if (!s || typeof s !== "object") return false;
    if (!isoDay(s.date)) return false;
    if (!String(s.city || "").trim() || !String(s.state || "").trim()) return false;
    const lat = Number(s.lat), lng = Number(s.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
    if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return false;
    if (!xPostUrl(s.source_url) || !xHandle(s.author)) return false;
    return true;
  }
  function sightingSummary(n, cities) {
    return fmt(n) + (n === 1 ? " sighting in " : " sightings in ") + fmt(cities) + (cities === 1 ? " city" : " cities");
  }
  function setSightingsTiles() {
    if (!sightingsMap || !window.L || sightingsTiles) return;
    sightingsTiles = L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      maxZoom: 19,
    }).addTo(sightingsMap);
  }
  function ensureSightingsMap() {
    const el = $("sightings-map");
    if (!el || !window.L) return null;
    if (!sightingsMap) {
      sightingsMap = L.map(el, {
        scrollWheelZoom: true,
        dragging: true,
        touchZoom: true,
        attributionControl: true,
      });
      setSightingsTiles();
      sightingsMap.setView([39.5, -98.35], 4);
      sightingsMap.on("dragstart", () => { if (!sightingsFraming) sightingsHoldFrame = false; });
      sightingsMap.on("zoomstart", e => { if (!sightingsFraming && e && e.originalEvent) sightingsHoldFrame = false; });
      if (window.IntersectionObserver) {
        const watch = new IntersectionObserver(entries => {
          if (entries.some(e => e.isIntersecting)) frameSightings();
        }, { threshold: 0.15 });
        watch.observe(el);
      }
      window.addEventListener("resize", () => frameSightings());
    }
    return sightingsMap;
  }
  let sightingsBounds = [], sightingsHoldFrame = true, sightingsFraming = false;
  function frameSightings() {
    const map = sightingsMap;
    if (!map || !sightingsHoldFrame) return;
    sightingsFraming = true;
    map.invalidateSize({ animate: false });
    const bounds = sightingsBounds;
    if (!bounds.length) map.setView([39.5, -98.35], 4, { animate: false });
    else if (bounds.length === 1) map.setView(bounds[0], 6, { animate: false });
    else map.fitBounds(L.latLngBounds(bounds).pad(0.12), { padding: [28, 28], animate: false });
    sightingsFraming = false;
  }
  let sightingsAll = [];
  let sightQuery = "";
  let sightState = "";
  let hotspotMode = false;
  let timelapseOn = false;
  let timelapseDate = "";
  let timelapseDays = [];
  let timelapsePlaying = false;
  let timelapseTimer = null;
  function filteredSightings() {
    const q = sightQuery.trim().toLowerCase();
    return sightingsAll.filter(s => {
      if (timelapseOn && timelapseDate && String(s.date) > timelapseDate) return false;
      if (sightState && String(s.state).trim() !== sightState) return false;
      if (!q) return true;
      return String(s.city).toLowerCase().includes(q) || String(s.state).toLowerCase().includes(q);
    });
  }
  function sightingDateSpan() {
    const dates = sightingsAll.map(s => String(s.date)).filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
    if (!dates.length) return [];
    const days = [];
    for (let d = dates[0]; d <= dates[dates.length - 1]; d = addDaysISO(d, 1)) days.push(d);
    return days;
  }
  function stopTimelapsePlay() {
    timelapsePlaying = false;
    if (timelapseTimer) { clearTimeout(timelapseTimer); timelapseTimer = null; }
    const play = $("timelapse-play");
    if (play) { play.textContent = "Play"; play.setAttribute("aria-pressed", "false"); }
  }
  function setTimelapseDate(iso) {
    timelapseDate = iso;
    const slider = $("timelapse-slider");
    const label = $("timelapse-date");
    const idx = Math.max(0, timelapseDays.indexOf(iso));
    if (slider) {
      slider.max = String(Math.max(0, timelapseDays.length - 1));
      slider.value = String(idx);
      slider.setAttribute("aria-valuetext", prettyDay(iso));
    }
    if (label) label.textContent = prettyDay(iso);
    applySightingFilters();
  }
  function stepTimelapse() {
    if (!timelapsePlaying || !timelapseDays.length) return;
    const idx = timelapseDays.indexOf(timelapseDate);
    if (idx < 0 || idx >= timelapseDays.length - 1) {
      stopTimelapsePlay();
      return;
    }
    setTimelapseDate(timelapseDays[idx + 1]);
    timelapseTimer = setTimeout(stepTimelapse, reduceMotion ? 1100 : 700);
  }
  function setTimelapseMode(on) {
    timelapseOn = on;
    const toggle = $("timelapse-toggle");
    const controls = $("timelapse-controls");
    if (toggle) {
      toggle.hidden = on;
      toggle.setAttribute("aria-pressed", on ? "true" : "false");
    }
    if (controls) controls.hidden = !on;
    stopTimelapsePlay();
    if (on) {
      timelapseDays = sightingDateSpan();
      setTimelapseDate(timelapseDays[0] || "");
    } else {
      timelapseDate = "";
      applySightingFilters();
    }
  }
  function bindTimelapse() {
    const toggle = $("timelapse-toggle");
    const play = $("timelapse-play");
    const slider = $("timelapse-slider");
    const exit = $("timelapse-exit");
    if (toggle && !toggle._bound) {
      toggle._bound = true;
      toggle.onclick = () => setTimelapseMode(true);
    }
    if (play && !play._bound) {
      play._bound = true;
      play.onclick = () => {
        if (timelapsePlaying) { stopTimelapsePlay(); return; }
        if (!timelapseDays.length) return;
        if (timelapseDays.indexOf(timelapseDate) >= timelapseDays.length - 1) setTimelapseDate(timelapseDays[0]);
        timelapsePlaying = true;
        play.textContent = "Pause";
        play.setAttribute("aria-pressed", "true");
        timelapseTimer = setTimeout(stepTimelapse, reduceMotion ? 1100 : 700);
      };
    }
    if (slider && !slider._bound) {
      slider._bound = true;
      slider.addEventListener("input", () => {
        stopTimelapsePlay();
        const iso = timelapseDays[Number(slider.value)] || timelapseDays[0];
        if (iso) setTimelapseDate(iso);
      });
    }
    if (exit && !exit._bound) {
      exit._bound = true;
      exit.onclick = () => setTimelapseMode(false);
    }
  }
  function fillStateFilter() {
    const sel = $("sight-state");
    if (!sel) return;
    const states = [...new Set(sightingsAll.map(s => String(s.state).trim()).filter(Boolean))].sort();
    const current = sightState;
    sel.innerHTML = '<option value="">All states</option>' + states.map(st => `<option value="${esc(st)}">${esc(st)}</option>`).join("");
    sel.value = states.includes(current) ? current : "";
    sightState = sel.value;
  }
  function applySightingFilters() {
    renderSightings(filteredSightings());
  }
  function bindSightingFilters() {
    const search = $("sight-search");
    const sel = $("sight-state");
    const clear = $("sight-clear");
    const hot = $("hotspot-toggle");
    if (search && !search._bound) {
      search._bound = true;
      search.addEventListener("input", () => { sightQuery = search.value; applySightingFilters(); });
    }
    if (sel && !sel._bound) {
      sel._bound = true;
      sel.addEventListener("change", () => { sightState = sel.value; applySightingFilters(); });
    }
    if (clear && !clear._bound) {
      clear._bound = true;
      clear.onclick = () => {
        sightQuery = "";
        sightState = "";
        if (search) search.value = "";
        if (sel) sel.value = "";
        applySightingFilters();
      };
    }
    if (hot && !hot._bound) {
      hot._bound = true;
      hot.onclick = () => {
        hotspotMode = !hotspotMode;
        hot.setAttribute("aria-pressed", hotspotMode ? "true" : "false");
        hot.textContent = hotspotMode ? "Sighting pins" : "Next City hotspots";
        applySightingFilters();
      };
    }
  }
  function renderSightings(rows) {
    const listEl = $("sight-list");
    const countEl = $("sight-count");
    const matchEl = $("sight-match");
    const sorted = rows.slice().sort((a, b) => String(b.date).localeCompare(String(a.date)));
    const groups = new Map();
    sorted.forEach(s => {
      const key = String(s.city).trim().toLowerCase() + "|" + String(s.state).trim().toLowerCase();
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(s);
    });
    if (countEl) countEl.textContent = sightingSummary(sightingsAll.length, new Set(sightingsAll.map(s => String(s.city).trim().toLowerCase() + "|" + String(s.state).trim().toLowerCase())).size);
    if (matchEl) {
      const filtering = !!(sightQuery.trim() || sightState || timelapseOn);
      matchEl.textContent = filtering ? sightingSummary(sorted.length, groups.size) + " match" : sightingSummary(sorted.length, groups.size);
    }
    renderLeaderboard(groups);
    const map = ensureSightingsMap();
    if (map) {
      Object.values(sightLayers).forEach(layer => map.removeLayer(layer));
      sightLayers = {};
      const bounds = [];
      groups.forEach((items, key) => {
        const pin = items[0];
        const lat = Number(pin.lat), lng = Number(pin.lng);
        const n = items.length;
        const rank = [...groups.values()].filter(other => other.length > n).length + 1;
        const hotSize = Math.max(28, Math.min(64, 22 + n * 6));
        const icon = hotspotMode
          ? L.divIcon({
              className: "hot-pin-wrap",
              html: `<span class="hot-pin" style="width:${hotSize}px;height:${hotSize}px">${esc(String(n))}</span>`,
              iconSize: [hotSize, hotSize],
              iconAnchor: [hotSize / 2, hotSize / 2],
              popupAnchor: [0, -hotSize / 2],
            })
          : L.divIcon({
              className: "sight-pin-wrap",
              html: `<span class="sight-pin${n > 1 ? " many" : ""}">${n > 1 ? esc(String(n)) : ""}</span>`,
              iconSize: n > 1 ? [30, 30] : [16, 16],
              iconAnchor: n > 1 ? [15, 15] : [8, 8],
              popupAnchor: [0, n > 1 ? -16 : -10],
            });
        const lines = items.map(s => {
          const note = String(s.note || "").trim();
          return `<li><b>${esc(prettyDay(s.date))}</b><span>@${esc(xHandle(s.author))}</span>${note ? `<span class="sight-note">${esc(note)}</span>` : ""}<a href="${esc(xPostUrl(s.source_url))}" target="_blank" rel="noopener">View post</a></li>`;
        }).join("");
        const marker = L.marker([lat, lng], { icon, keyboard: true, title: pin.city + ", " + pin.state })
          .bindPopup(`<div class="sight-pop"><b>${esc(String(pin.city).trim())}, ${esc(String(pin.state).trim())}</b>${hotspotMode ? `<p>Rank ${rank} · ${fmt(n)} sighting${n === 1 ? "" : "s"}</p>` : ""}<ul>${lines}</ul></div>`, { maxWidth: 280 });
        if (hotspotMode) marker.bindTooltip(esc(String(pin.city).trim()) + ", " + esc(String(pin.state).trim()) + " · " + fmt(n) + " sighting" + (n === 1 ? "" : "s") + " · rank " + rank);
        marker.addTo(map);
        sightLayers[key] = marker;
        bounds.push([lat, lng]);
      });
      sightingsBounds = bounds;
      sightingsHoldFrame = true;
      frameSightings();
      setTimeout(frameSightings, 150);
    }
    if (!listEl) return;
    if (!sorted.length) {
      listEl.innerHTML = sightingsAll.length
        ? '<p class="sight-empty">' + (timelapseOn ? "No sightings logged by this date for the current filters." : "No sightings match that search.") + "</p>"
        : '<p class="sight-empty">No sightings logged yet. Be the first!</p>';
      return;
    }
    const shown = sorted.slice(0, 8);
    const more = sorted.length > shown.length ? `<p class="note">${fmt(shown.length)} newest shown. Every city is on the map.</p>` : "";
    listEl.innerHTML = `<ul class="sight-list">${shown.map(s => {
      const key = String(s.city).trim().toLowerCase() + "|" + String(s.state).trim().toLowerCase();
      const note = String(s.note || "").trim();
      return `<li><button type="button" class="sight-item" data-city="${esc(key)}"><b>${esc(prettyDay(s.date))}</b><span>${esc(String(s.city).trim())}, ${esc(String(s.state).trim())} · @${esc(xHandle(s.author))}</span>${note ? `<span class="sight-note">${esc(note)}</span>` : ""}</button></li>`;
    }).join("")}</ul>${more}`;
    listEl.querySelectorAll(".sight-item").forEach(btn => {
      btn.addEventListener("click", () => {
        const layer = sightLayers[btn.dataset.city];
        if (!layer || !sightingsMap) return;
        const ll = layer.getLatLng();
        focusSightingCity(btn.dataset.city);
      });
    });
  }
  let boardShowAll = false;
  function cityKey(city, state) {
    return String(city).trim().toLowerCase() + "|" + String(state).trim().toLowerCase();
  }
  function focusSightingCity(key) {
    const layer = sightLayers[key];
    if (!layer || !sightingsMap) return;
    sightingsHoldFrame = false;
    const ll = layer.getLatLng();
    sightingsMap.setView(ll, Math.max(sightingsMap.getZoom(), 6), { animate: !reduceMotion });
    layer.openPopup();
  }
  function renderLeaderboard(groups) {
    const el = $("sight-board");
    if (!el) return;
    const ranked = [...groups.entries()].map(([key, items]) => ({
      key,
      city: String(items[0].city).trim(),
      state: String(items[0].state).trim(),
      n: items.length,
    })).sort((a, b) => b.n - a.n || a.city.localeCompare(b.city));
    if (!ranked.length) {
      el.innerHTML = "<h3>Top cities</h3><p class=\"note\">No cities to rank yet.</p>";
      return;
    }
    const shown = boardShowAll ? ranked : ranked.slice(0, 10);
    const top = ranked[0];
    const shareText = "Top sighting city: " + top.city + ", " + top.state + " with " + fmt(top.n) + " sightings. @robotaxi https://hesscone.github.io/cybercab-tracker/";
    el.innerHTML = "<h3>Top cities</h3><ol class=\"board-list\">" + shown.map((row, i) =>
      `<li><button type="button" class="board-row" data-city="${esc(row.key)}"><span class="board-rank">${i + 1}</span><span class="board-city">${esc(row.city)}, ${esc(row.state)}</span><span class="board-n">${fmt(row.n)}</span></button></li>`
    ).join("") + "</ol>" + (ranked.length > 10 ? `<button type="button" class="btn btn-ghost board-more" id="board-more">${boardShowAll ? "Show top 10" : "Show all " + ranked.length}</button>` : "")
      + `<a class="btn btn-ghost board-share" target="_blank" rel="noopener" href="${esc(tweetUrl(shareText))}">Share on X</a>`;
    el.querySelectorAll(".board-row").forEach(btn => btn.addEventListener("click", () => focusSightingCity(btn.dataset.city)));
    const more = $("board-more");
    if (more) more.onclick = () => { boardShowAll = !boardShowAll; renderLeaderboard(groups); };
  }

  let dropMode = false, dropMarker = null, dropBusy = false;
  function tweetUrl(text) {
    return "https://x.com/intent/tweet?text=" + encodeURIComponent(text);
  }
  function setDropMode(on) {
    dropMode = on;
    const btn = $("drop-pin");
    const note = $("drop-note");
    const mapEl = $("sightings-map");
    if (btn) { btn.setAttribute("aria-pressed", on ? "true" : "false"); btn.textContent = on ? "Drop a pin: on" : "Drop a pin"; }
    if (note) note.hidden = !on;
    if (mapEl) mapEl.classList.toggle("dropping", on);
  }
  function showDropCard(html) {
    const card = $("drop-card");
    if (!card) return;
    card.hidden = false;
    card.innerHTML = html;
  }
  async function lookupCity(lat, lng) {
    const url = "https://nominatim.openstreetmap.org/reverse?format=json&lat=" + encodeURIComponent(lat) + "&lon=" + encodeURIComponent(lng) + "&zoom=10";
    const r = await fetch(url, { headers: { Accept: "application/json" } });
    if (!r.ok) throw new Error("nominatim " + r.status);
    const data = await r.json();
    const a = (data && data.address) || {};
    const city = a.city || a.town || a.village || a.municipality || a.hamlet || "";
    const state = a.state || "";
    if (!city) return null;
    return { city: String(city), state: String(state) };
  }
  function bindDropPin() {
    const btn = $("drop-pin");
    if (btn) btn.onclick = () => setDropMode(!dropMode);
    const map = ensureSightingsMap();
    if (!map || map._dropBound) return;
    map._dropBound = true;
    map.on("click", async e => {
      if (!dropMode || dropBusy) return;
      dropBusy = true;
      const lat = e.latlng.lat, lng = e.latlng.lng;
      if (dropMarker) sightingsMap.removeLayer(dropMarker);
      dropMarker = L.marker([lat, lng], {
        icon: L.divIcon({ className: "drop-pin-wrap", html: '<span class="drop-pin"></span>', iconSize: [18, 18], iconAnchor: [9, 18] }),
        keyboard: false,
      }).addTo(sightingsMap);
      showDropCard("<p>Looking up the city…</p>");
      try {
        const found = await lookupCity(lat, lng);
        if (!found) {
          showDropCard("<p>Could not name a city for that spot. Try a nearby city center, or post on X and type the city yourself.</p>");
        } else {
          const label = found.state ? found.city + ", " + found.state : found.city;
          const text = "Spotted a Cybercab! 🚕📍 City: " + label + " @HessCone";
          showDropCard(`<p>City-level match: <b>${esc(label)}</b></p><a class="btn btn-primary" href="${esc(tweetUrl(text))}" target="_blank" rel="noopener">Post on X</a>`);
        }
      } catch (err) {
        showDropCard("<p>City lookup is unavailable right now. You can still post on X and type the city.</p>");
      }
      dropBusy = false;
    });
  }

  async function loadSightings() {
    try {
      const data = await getJSON("sightings.json");
      sightingsAll = Array.isArray(data && data.sightings) ? data.sightings.filter(validSighting) : [];
      fillStateFilter();
      bindSightingFilters();
      bindTimelapse();
      renderSightings(filteredSightings());
      bindDropPin();
      renderYearReview();
    } catch (err) {
      console.error(err);
      const countEl = $("sight-count");
      const listEl = $("sight-list");
      if (countEl) countEl.textContent = "Sightings unavailable";
      if (listEl) listEl.innerHTML = '<p class="sight-empty">Sightings could not be loaded.</p>';
    }
  }

  load().catch(err => {
    console.error(err);
    $("live-label").textContent = "Data unavailable";
  });
  loadStates();
  loadZones();
  loadMiles();
  function bindPhotoViewer() {
    const viewer = $("photo-viewer");
    const img = $("photo-viewer-img");
    const title = $("photo-viewer-title");
    const meta = $("photo-viewer-meta");
    const count = $("photo-viewer-count");
    const shots = [...document.querySelectorAll("#photos .shot")];
    if (!viewer || !img || !shots.length) return;
    let index = 0;
    let lastFocus = null;
    let touchX = null;
    function show(i) {
      index = (i + shots.length) % shots.length;
      const fig = shots[index];
      const photo = fig.querySelector("img");
      const cap = fig.querySelector(".photo-credit");
      img.src = photo.getAttribute("src");
      img.alt = photo.getAttribute("alt") || "";
      const heading = cap && cap.querySelector("b");
      const detail = cap && cap.querySelector("span");
      if (title) title.textContent = heading ? heading.textContent : "";
      if (meta) meta.innerHTML = detail ? detail.innerHTML : "";
      if (count) count.textContent = (index + 1) + " / " + shots.length;
    }
    function open(i) {
      lastFocus = document.activeElement;
      show(i);
      viewer.hidden = false;
      document.body.classList.add("viewer-open");
      $("photo-viewer-close").focus();
    }
    function close() {
      viewer.hidden = true;
      document.body.classList.remove("viewer-open");
      if (lastFocus && lastFocus.focus) lastFocus.focus();
    }
    shots.forEach((fig, i) => {
      const photo = fig.querySelector("img");
      if (!photo) return;
      photo.addEventListener("click", () => open(i));
      photo.addEventListener("keydown", e => {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(i); }
      });
    });
    $("photo-viewer-close").onclick = close;
    $("photo-viewer-prev").onclick = () => show(index - 1);
    $("photo-viewer-next").onclick = () => show(index + 1);
    viewer.addEventListener("click", e => { if (e.target === viewer) close(); });
    viewer.addEventListener("touchstart", e => {
      touchX = e.changedTouches[0] ? e.changedTouches[0].clientX : null;
    }, { passive: true });
    viewer.addEventListener("touchend", e => {
      if (touchX == null || !e.changedTouches[0]) return;
      const dx = e.changedTouches[0].clientX - touchX;
      touchX = null;
      if (Math.abs(dx) < 40) return;
      show(dx < 0 ? index + 1 : index - 1);
    }, { passive: true });
    document.addEventListener("keydown", e => {
      if (viewer.hidden) return;
      if (e.key === "Escape") { e.preventDefault(); close(); }
      if (e.key === "ArrowLeft") { e.preventDefault(); show(index - 1); }
      if (e.key === "ArrowRight") { e.preventDefault(); show(index + 1); }
    });
  }

  loadNews();
  loadSightings();
  bindPhotoViewer();
  // refresh every 10 minutes if the tab stays open
  setTimeout(() => location.reload(), 10 * 60e3);
})();
