// API-anrop direkt från webbläsaren mot öppna datakällor (ingen nyckel).
// Cache i minnet + localStorage. Källor utan CORS (Krisinformation, Skolverket)
// förhämtas schemalagt till data/ i repot (se scripts/hamta-data.py) och läses
// same-origin härifrån, med "uppdaterad"-tid från filen.
(function (global) {
  "use strict";
  const mem = new Map();
  async function getJSON(url, { ttlMin = 15, cacheKey } = {}) {
    const key = cacheKey || url;
    const hit = mem.get(key);
    if (hit && Date.now() - hit.at < ttlMin * 60000) return hit.data;
    try {
      const raw = localStorage.getItem("sid:" + key);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Date.now() - parsed.at < ttlMin * 60000) { mem.set(key, parsed); return parsed.data; }
      }
    } catch (e) { /* localStorage kan vara avstängd */ }
    const res = await fetch(url, { headers: { Accept: "application/json" } });
    if (!res.ok) throw new Error(`HTTP ${res.status} från ${new URL(url).hostname}`);
    const data = await res.json();
    const entry = { at: Date.now(), data };
    mem.set(key, entry);
    try { localStorage.setItem("sid:" + key, JSON.stringify(entry)); } catch (e) { /* för stor cache */ }
    return data;
  }

  const KOLADA = "https://api.kolada.se/v3";
  const api = {
    // Kommunregister: type K = kommun (290), L = län/region/riket.
    async registry() {
      const d = await getJSON(`${KOLADA}/municipality`, { ttlMin: 60 * 24 });
      const kommuner = d.values.filter((v) => v.type === "K").sort((a, b) => a.title.localeCompare(b.title, "sv"));
      const lan = d.values.filter((v) => v.type === "L");
      return { kommuner, lan };
    },
    // KPI-värden för en kommun, alla år (gender T = totalt).
    async kpi(kpis, kommunId) {
      const d = await getJSON(`${KOLADA}/data/kpi/${kpis.join(",")}/municipality/${kommunId}`, { ttlMin: 60 * 12 });
      const out = {};
      for (const row of d.values || []) {
        const t = (row.values || []).find((v) => v.gender === "T" && v.value != null);
        if (!t) continue;
        (out[row.kpi] = out[row.kpi] || []).push({ year: row.period, value: t.value });
      }
      for (const k in out) out[k].sort((a, b) => a.year - b.year);
      return out;
    },
    // Befolkning för alla kommuner ett år.
    async befolkningAlla(year) {
      const d = await getJSON(`${KOLADA}/data/kpi/N01951/year/${year}`, { ttlMin: 60 * 12 });
      const out = {};
      for (const row of d.values || []) {
        const t = (row.values || []).find((v) => v.gender === "T" && v.value != null);
        if (t) out[row.municipality] = t.value;
      }
      return out;
    },
    police(locationName) {
      const q = locationName ? `?locationname=${encodeURIComponent(locationName)}` : "";
      return getJSON(`https://polisen.se/api/events${q}`, { ttlMin: 10 });
    },
    smhiWarnings() {
      return getJSON("https://opendata-download-warnings.smhi.se/ibww/api/version/1/warning.json", { ttlMin: 15 });
    },
    // Förhämtad data (Krisinformation saknar CORS): { uppdaterad, meddelanden }
    kris() {
      return getJSON("data/krisinformation.json", { ttlMin: 30 });
    },
    jobs({ q = "", region = "", municipality = "", limit = 100 } = {}) {
      const p = new URLSearchParams({ limit: String(limit), offset: "0" });
      if (q) p.set("q", q);
      if (region) p.set("region", region);
      if (municipality) p.set("municipality", municipality);
      return getJSON(`https://jobsearch.api.jobtechdev.se/search?${p}`, { ttlMin: 10 });
    },
    job(id) {
      return getJSON(`https://jobsearch.api.jobtechdev.se/ad/${encodeURIComponent(id)}`, { ttlMin: 30 });
    },
    // Förhämtad data (Skolverket saknar CORS): en fil per län.
    async schools(kommunId) {
      const d = await getJSON(`data/skolor-${kommunId.slice(0, 2)}.json`, { ttlMin: 60 * 6 });
      const enheter = (d.kommuner && d.kommuner[kommunId]) || [];
      return {
        uppdaterad: d.uppdaterad,
        Skolenheter: enheter.map((s) => ({ Skolenhetskod: s[0], Skolenhetsnamn: s[1], Status: s[2] })),
      };
    },
    async reverseGeocode(lat, lon) {
      const url = `https://nominatim.openstreetmap.org/reverse?format=json&zoom=10&accept-language=sv&lat=${lat}&lon=${lon}`;
      const res = await fetch(url, { headers: { Accept: "application/json" } });
      if (!res.ok) throw new Error("Nominatim svarade inte");
      return res.json();
    },
  };
  global.Api = api;
})(window);
