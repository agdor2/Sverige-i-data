// Ren logik: formatering, klassificering, filtrering, CSV. Inga nätverksanrop.
(function (global) {
  "use strict";
  const nf = new Intl.NumberFormat("sv-SE");
  const fmtNum = (n) => (n == null || isNaN(n) ? "–" : nf.format(Math.round(n)));
  const fmtDec = (n, d = 2) =>
    n == null || isNaN(n) ? "–" : n.toLocaleString("sv-SE", { minimumFractionDigits: d, maximumFractionDigits: d });
  const esc = (s) =>
    String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  function relTime(date) {
    const t = date instanceof Date ? date : new Date(date);
    if (isNaN(t)) return "";
    const diff = Date.now() - t.getTime();
    const min = Math.round(diff / 60000);
    if (min < 1) return "Just nu";
    if (min < 60) return `För ${min} min sedan`;
    const h = Math.round(min / 60);
    if (h < 24) return `För ${h} ${h === 1 ? "timme" : "timmar"} sedan`;
    const d = Math.round(h / 24);
    if (d < 30) return `För ${d} ${d === 1 ? "dag" : "dagar"} sedan`;
    return t.toLocaleDateString("sv-SE");
  }

  // Dela upp Polisens "Sammanfattning natt/kväll/morgon" i enskilda händelser.
  // Rader på formen "23.14 Brand, Vallentuna. Text..." eller "Kl 23.14 ..."
  function splitPoliceSummary(ev) {
    const isSummary = /sammanfattning/i.test(ev.type || "") || /sammanfattning/i.test(ev.name || "");
    if (!isSummary) return [{ ...ev, split: false }];
    const text = ev.summary || "";
    const parts = text.split(/\n+/).map((s) => s.trim()).filter(Boolean);
    const items = [];
    const re = /^(?:kl\.?\s*)?(\d{1,2})[.:](\d{2})\s+([^.,:]{2,60})[.,:]\s*(.+)$/i;
    for (const p of parts) {
      const m = p.match(re);
      if (m) {
        items.push({
          id: `${ev.id}-${items.length}`,
          parentId: ev.id,
          datetime: ev.datetime,
          timeLabel: `${m[1].padStart(2, "0")}.${m[2]}`,
          type: m[3].trim(),
          name: `${m[3].trim()}, ${(ev.location && ev.location.name) || ""}`,
          summary: m[4].trim(),
          url: ev.url,
          location: ev.location,
          split: true,
        });
      }
    }
    if (!items.length) return [{ ...ev, split: false, samlad: true }];
    return items;
  }
  const expandPolice = (events) => events.flatMap(splitPoliceSummary);

  // Prioritera varningar/kris före polishändelser före jobb; nyast först inom grupp.
  function prioritizeFeed(items, max = 8) {
    const rank = { varning: 0, kris: 0, polis: 1, jobb: 2 };
    return [...items]
      .sort((a, b) => (rank[a.kind] ?? 3) - (rank[b.kind] ?? 3) || new Date(b.date) - new Date(a.date))
      .slice(0, max);
  }

  function toCSV(rows, cols) {
    const cell = (v) => {
      const s = String(v ?? "");
      return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    return [cols.map((c) => cell(c.label)).join(";"), ...rows.map((r) => cols.map((c) => cell(r[c.key])).join(";"))].join("\n");
  }
  function downloadCSV(filename, csv) {
    const blob = new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  function sparklinePoints(series, w = 300, h = 64, pad = 4) {
    if (!series || series.length < 2) return "";
    const vals = series.map((p) => p.value);
    const min = Math.min(...vals), max = Math.max(...vals), span = max - min || 1;
    return series
      .map((p, i) => `${(pad + (i / (series.length - 1)) * (w - 2 * pad)).toFixed(1)},${(h - pad - ((p.value - min) / span) * (h - 2 * pad)).toFixed(1)}`)
      .join(" ");
  }

  // SMHI skickar en post per varningsområde: samma varning (t.ex. kuling)
  // upprepas för varje havsområde/län. Gruppera per händelsetyp + nivå så
  // varje varning visas en gång, med områdena samlade.
  const LEVEL_RANK = { RED: 4, ORANGE: 3, YELLOW: 2, MESSAGE: 1 };
  function groupSmhiWarnings(raw) {
    const groups = new Map();
    for (const w of raw || []) {
      for (const a of w.warningAreas || []) {
        const levelCode = a.warningLevel?.code || a.warningLevel?.sv || "";
        const key = `${w.event?.code || w.event?.sv || "varning"}|${levelCode}`;
        if (!groups.has(key)) {
          groups.set(key, {
            id: `smhi-${(w.event?.code || "varning").toLowerCase()}-${String(levelCode).toLowerCase()}`,
            kind: "varning", source: "SMHI",
            event: w.event?.sv || "Vädervarning",
            level: a.warningLevel?.sv || "",
            levelRank: LEVEL_RANK[levelCode] || 0,
            descriptions: new Set(), areas: [], texts: new Set(), date: null,
            url: "https://www.smhi.se/vader/varningar-och-meddelanden/varningar-och-meddelanden",
          });
        }
        const g = groups.get(key);
        if (a.eventDescription?.sv) g.descriptions.add(a.eventDescription.sv);
        if (a.areaName?.sv && !g.areas.includes(a.areaName.sv)) g.areas.push(a.areaName.sv);
        for (const d of a.descriptions || []) if (d.text?.sv) g.texts.add(d.text.sv);
        const date = a.published || a.approximateStart;
        if (date && (!g.date || new Date(date) > new Date(g.date))) g.date = date;
      }
    }
    return [...groups.values()]
      .map((g) => ({
        ...g,
        // Samma beskrivning överallt: använd den. Annars händelsenamnet.
        title: g.descriptions.size === 1 ? [...g.descriptions][0] : g.event,
        area: g.areas.length === 1 ? g.areas[0] : `Gäller ${g.areas.length} områden`,
        areaCount: g.areas.length,
        text: [...g.texts].join("\n\n"),
      }))
      .sort((a, b) => b.levelRank - a.levelRank || new Date(b.date) - new Date(a.date));
  }

  // Trend för en KPI-serie [{year, value}...] sorterad stigande:
  // senaste värdet jämfört med föregående mätår i serien.
  function trendInfo(series) {
    if (!series || series.length < 2) return null;
    const last = series[series.length - 1];
    const prev = series[series.length - 2];
    if (last.value == null || prev.value == null) return null;
    const diff = last.value - prev.value;
    return { last, prev, diff, direction: diff > 0 ? "upp" : diff < 0 ? "ned" : "oförändrad" };
  }

  // Jämförelse mot riket: samma år om det finns, annars rikets senaste år.
  function riketJamforelse(value, year, riketSeries) {
    if (value == null || !riketSeries || !riketSeries.length) return null;
    const sameYear = riketSeries.find((p) => p.year === year);
    const riket = sameYear || riketSeries[riketSeries.length - 1];
    if (riket.value == null) return null;
    const diff = value - riket.value;
    return {
      riketValue: riket.value,
      riketYear: riket.year,
      sameYear: Boolean(sameYear),
      diff,
      relation: diff > 0 ? "högre" : diff < 0 ? "lägre" : "samma",
    };
  }

  const sortBy = (rows, key, dir = 1) =>
    [...rows].sort((a, b) => {
      const x = a[key], y = b[key];
      if (x == null) return 1;
      if (y == null) return -1;
      return (typeof x === "number" ? x - y : String(x).localeCompare(String(y), "sv")) * dir;
    });

  global.Logic = { fmtNum, fmtDec, esc, relTime, splitPoliceSummary, expandPolice, prioritizeFeed, groupSmhiWarnings, toCSV, downloadCSV, sparklinePoints, sortBy, trendInfo, riketJamforelse };
})(window);
