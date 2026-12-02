(() => {
  const TZ = "America/Chicago";
  const $ = id => document.getElementById(id);
  const fmt = n => n == null ? "—" : n.toLocaleString("en-US");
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

  async function load() {
    const [latest, history] = await Promise.all([
      fetch("data/latest.json" + bust).then(r => r.json()),
      fetch("data/history.json" + bust).then(r => r.json()).catch(() => []),
    ]);
    const c = latest.counts, now = Date.parse(latest.checked_at);
    const hist = history.slice().sort((a, b) => a.t.localeCompare(b.t));
    const rows = buildRows(hist);
    state = { latest, hist, rows };

    countUp($("cc-count"), c.cybercab);
    countUp($("st-cc"), c.cybercab, 1200);
    $("my-count").textContent = fmt(c.modely);
    $("total-count").textContent = fmt(c.total);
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
    $("st-cc-sub").textContent = d30 ? sgn(d30.d) + " in the last 30 days" : "On the Texas roster";
    $("st-my-sub").textContent = m30 ? sgn(m30.d) + " in the last 30 days" : "On the same roster";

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

    // share on X
    const url = location.protocol.startsWith("http") && !/localhost|127\.0\.0\.1/.test(location.host) ? location.origin + location.pathname : "";
    const text = `Cybercab count in Texas: ${fmt(c.cybercab)} 🚕 (${fmt(c.total)} robotaxis total)` + (url ? ` via ${url}` : "") + " by @HessCone";
    $("share-x").href = "https://x.com/intent/post?text=" + encodeURIComponent(text);

    drawCharts();
    daily(rows);
    feed(latest);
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

    charts.growth = new Chart($("chart").getContext("2d"), {
      type: "line",
      data: { datasets: [
        { label: "Model Y", data: mk("modely"), borderColor: cY, backgroundColor: rgba(cY, .28), fill: "origin", borderWidth: 2, tension: 0, ...styleFor(cY) },
        { label: "Cybercab", data: mk("cybercab"), borderColor: cC, backgroundColor: rgba(cC, .38), fill: "-1", borderWidth: 2, tension: 0, ...styleFor(cC) },
      ]},
      options: {
        maintainAspectRatio: false, animation: { duration: 500 },
        interaction: { mode: "index", intersect: false },
        onHover: (e, els) => {
          if (els && els.length) {
            const p = els[0].element.$context.raw.p;
            readout(p, fmtCT(p.t, { month: "short", day: "numeric", year: "numeric" }) + (p.backfilled ? " · from an @fsd_database post" : ""));
          }
        },
        plugins: { legend: { display: false }, tooltip: { enabled: false } },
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

  // ---------- VIN feed ----------
  function feed(latest) {
    const serial = v => v.vin.slice(-6);
    const cabs = latest.vehicles.filter(v => v.type === "cybercab")
      .sort((a, b) => (b.first_seen.localeCompare(a.first_seen)) || serial(b).localeCompare(serial(a)));
    const anyNew = cabs.some(v => !v.initial);
    $("feed-note").textContent = anyNew
      ? "Newest first by the time this tracker first saw them, then by VIN serial number."
      : "Tracking just started, so these are sorted by VIN serial number (higher = built later). New registrations will show up here with the time they were first seen.";
    let shown = 12, q = "";
    const render = () => {
      const list = cabs.filter(v => v.vin.includes(q));
      $("feed").innerHTML = list.slice(0, shown).map(v => {
        const when = v.initial ? "on roster at launch" : "first seen " + fmtCT(v.first_seen, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
        const isNew = !v.initial && (Date.parse(latest.checked_at) - Date.parse(v.first_seen) < 86400e3);
        return `<li class="${isNew ? "new" : ""}"><span class="vin">${v.vin.slice(0, 8)}<em>${v.vin.slice(8)}</em></span><span class="when">${when}</span></li>`;
      }).join("") || `<li><span class="muted">No match</span></li>`;
      $("more").style.display = list.length > shown ? "flex" : "none";
    };
    $("more").onclick = () => { shown += 24; render(); };
    $("vin-search").oninput = e => { q = e.target.value.trim().toUpperCase(); shown = 12; render(); };
    render();
  }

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
  };

  load().catch(err => {
    console.error(err);
    $("live-label").textContent = "Data unavailable";
  });
  // refresh every 10 minutes if the tab stays open
  setTimeout(() => location.reload(), 10 * 60e3);
})();
