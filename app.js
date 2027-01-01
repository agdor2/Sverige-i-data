// Sverige i data – hash-routing med delbara parametrar, t.ex. #/jobb?kommun=0114&sok=lärare
(function () {
  "use strict";
  const { fmtNum, fmtDec, esc, relTime, expandPolice, prioritizeFeed, groupSmhiWarnings, toCSV, downloadCSV, sparklinePoints, sortBy, trendInfo, riketJamforelse } = window.Logic;
  const app = document.getElementById("app");
  let registry = null;

  const LAN_NAMN = { "01": "Stockholms län", "03": "Uppsala län", "04": "Södermanlands län", "05": "Östergötlands län",
    "06": "Jönköpings län", "07": "Kronobergs län", "08": "Kalmar län", "09": "Gotlands län", "10": "Blekinge län",
    "12": "Skåne län", "13": "Hallands län", "14": "Västra Götalands län", "17": "Värmlands län", "18": "Örebro län",
    "19": "Västmanlands län", "20": "Dalarnas län", "21": "Gävleborgs län", "22": "Västernorrlands län",
    "23": "Jämtlands län", "24": "Västerbottens län", "25": "Norrbottens län" };

  const store = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} },
  };
  const kommunById = (id) => registry && registry.kommuner.find((k) => k.id === id);
  const lanOf = (kommunId) => (kommunId ? kommunId.slice(0, 2) : "");

  function parseHash() {
    const raw = location.hash.replace(/^#/, "") || "/";
    const [path, qs] = raw.split("?");
    return { path, params: new URLSearchParams(qs || "") };
  }
  function geoFrom(params) {
    if (params.get("niva") === "lan" && params.get("lan"))
      return { niva: "lan", lan: params.get("lan"), namn: LAN_NAMN[params.get("lan")] || "Länet" };
    const kid = params.get("kommun");
    if (kid && kommunById(kid)) return { niva: "kommun", kommun: kid, lan: lanOf(kid), namn: kommunById(kid).title };
    return { niva: "sverige", namn: "Sverige" };
  }
  function geoQS(geo) {
    if (geo.niva === "kommun") return `kommun=${geo.kommun}`;
    if (geo.niva === "lan") return `niva=lan&lan=${geo.lan}`;
    return "";
  }
  const withGeo = (path, geo, extra = "") => `#${path}?${[geoQS(geo), extra].filter(Boolean).join("&")}`;
  const setTitle = (t) => { document.title = t ? `${t} – Sverige i data` : "Sverige i data"; };
  const loading = () => { app.innerHTML = '<p class="loading">Laddar…</p>'; };
  const emptyBox = (msg, extra = "") => `<div class="empty"><p>${esc(msg)}</p>${extra}</div>`;
  const corsNote = (src, url) =>
    emptyBox(`${src} kunde inte hämtas just nu.`,
      `<p><a href="${url}" target="_blank" rel="noopener">Öppna hos ${esc(src)}</a></p>`);
  // Svenskt, entydigt tidsformat: "31 december 13.17"
  const MANADER = ["januari", "februari", "mars", "april", "maj", "juni",
    "juli", "augusti", "september", "oktober", "november", "december"];
  const fmtTid = (d) => {
    const t = d instanceof Date ? d : new Date(d);
    if (isNaN(t)) return "";
    const pad = (n) => String(n).padStart(2, "0");
    return `${t.getDate()} ${MANADER[t.getMonth()]} ${pad(t.getHours())}.${pad(t.getMinutes())}`;
  };
  // Uppdateringstider visas kort ("Uppdaterad 31 december 13.42").
  // Intervall och scheman står samlade på Om-sidan, inte på varje sida.

  // ---------- gemensamma hämtningar ----------
  async function policeFor(geo) {
    const loc = geo.niva === "kommun" ? geo.namn : geo.niva === "lan" ? geo.namn : "";
    let events = await Api.police(loc);
    events = expandPolice(events);
    if (geo.niva === "kommun") {
      const local = events.filter((e) => (e.name + " " + (e.location?.name || "")).toLowerCase().includes(geo.namn.toLowerCase()));
      if (local.length) events = local;
    }
    return events;
  }
  const smhiItems = (raw) => groupSmhiWarnings(raw);
  function krisItems(raw) {
    const lista = Array.isArray(raw) ? raw : (raw && raw.meddelanden) || [];
    return lista.map((n, i) => ({
      id: `kris-${n.Identifier || i}`,
      kind: "kris",
      title: n.Headline || n.Title || "Krismeddelande",
      level: n.Severity || "",
      area: (n.Area || []).map((a) => a.Description || a).join(", "),
      date: n.Published || n.Updated,
      text: n.Preamble || n.BodyText || "",
      url: n.Web || "https://www.krisinformation.se",
      source: "Krisinformation",
    }));
  }
  // JobTech: municipality ensam ger kommunens jobb (85 för Vallentuna);
  // kombineras den med region blir totalen länets, så använd bara ett filter.
  const jobGeo = (geo) => geo.niva === "kommun"
    ? { municipality: geo.kommun }
    : geo.niva === "lan" ? { region: geo.lan } : {};

  // ---------- startsida ----------
  async function viewHome(params) {
    const geo = geoFrom(params);
    setTitle(geo.niva === "sverige" ? "" : `${geo.namn} just nu`);
    const minKommun = store.get("sid:minKommun");
    const minKommunObj = minKommun && kommunById(minKommun);
    const idag = new Date().toLocaleDateString("sv-SE", { weekday: "long", day: "numeric", month: "long" });
    app.innerHTML = `
      <p class="eyebrow">${esc(idag)}</p>
      <h1>${esc(geo.namn)} just nu</h1>
      <p class="lede">Polishändelser, jobb, varningar och kommunfakta — direkt från myndigheternas öppna data, utan inloggning. <a href="#/om">Om sidan</a></p>
      <p class="updated-line" id="updated-line">Uppdateras…</p>
      <div class="geo-switch" role="group" aria-label="Välj geografi">
        <button class="chip" data-geo="sverige" aria-pressed="${geo.niva === "sverige"}">Hela Sverige</button>
        ${minKommunObj ? `<button class="chip" data-geo="minkommun" aria-pressed="${geo.niva === "kommun" && geo.kommun === minKommun}">Min kommun: ${esc(minKommunObj.title)}</button>
        <button class="chip" data-geo="mittlan" aria-pressed="${geo.niva === "lan"}">Mitt län: ${esc(LAN_NAMN[lanOf(minKommun)] || "")}</button>` : ""}
      </div>
      <form class="search-row" id="kommun-form">
        <input type="search" id="kommun-sok" list="kommun-lista" placeholder="Sök kommun…" aria-label="Sök kommun" autocomplete="off">
        <datalist id="kommun-lista">${registry.kommuner.map((k) => `<option value="${esc(k.title)}">`).join("")}</datalist>
        <button class="btn" type="submit">Visa</button>
        <button class="btn secondary" type="button" id="min-plats">Min plats</button>
      </form>
      <p class="small muted" id="plats-status"></p>
      <div class="section-head"><h2>Senaste händelser</h2><p class="eyebrow">Varningar först</p></div>
      <div class="feed" id="feed"><p class="loading">Laddar flöde…</p></div>
      <div class="section-head"><h2>Överblick i siffror</h2><p class="eyebrow">Just nu · Fakta</p></div>
      <div class="pulse-wrap"><div class="pulse" id="pulse">${'<div class="pulse-tile">Laddar…</div>'.repeat(6)}</div></div>
      <p class="swipe-hint">Svep för fler källor →</p>`;

    app.querySelectorAll("[data-geo]").forEach((b) =>
      b.addEventListener("click", () => {
        if (b.dataset.geo === "sverige") location.hash = "#/";
        if (b.dataset.geo === "minkommun") location.hash = `#/?kommun=${minKommun}`;
        if (b.dataset.geo === "mittlan") location.hash = `#/?niva=lan&lan=${lanOf(minKommun)}`;
      }));
    document.getElementById("kommun-form").addEventListener("submit", (e) => {
      e.preventDefault();
      const v = document.getElementById("kommun-sok").value.trim().toLowerCase();
      const k = registry.kommuner.find((x) => x.title.toLowerCase() === v) ||
                registry.kommuner.find((x) => x.title.toLowerCase().startsWith(v));
      if (k) { store.set("sid:minKommun", k.id); location.hash = `#/?kommun=${k.id}`; }
    });
    document.getElementById("min-plats").addEventListener("click", () => {
      const st = document.getElementById("plats-status");
      if (!navigator.geolocation) { st.textContent = "Platsdelning stöds inte i den här webbläsaren."; return; }
      st.textContent = "Hämtar din plats…";
      navigator.geolocation.getCurrentPosition(async (pos) => {
        try {
          const d = await Api.reverseGeocode(pos.coords.latitude, pos.coords.longitude);
          const name = (d.address && (d.address.municipality || d.address.city || d.address.town || "")).replace(/ kommun$/i, "");
          const k = registry.kommuner.find((x) => x.title.toLowerCase() === name.toLowerCase());
          if (k) { store.set("sid:minKommun", k.id); location.hash = `#/?kommun=${k.id}`; }
          else st.textContent = `Hittade platsen ${name || "okänd"}, men kunde inte matcha den mot en kommun.`;
        } catch (err) { st.textContent = "Kunde inte slå upp platsen via OpenStreetMap."; }
      }, () => { st.textContent = "Platsdelning nekades eller misslyckades."; });
    });

    // Pulsbar + flöde, varje källa för sig så ett fel inte fäller sidan.
    const tiles = {};
    const feedItems = [];
    const scope = geo.niva === "sverige" ? "i hela Sverige" : `i ${geo.namn}`;
    const jobsP = Api.jobs({ ...jobGeo(geo), limit: 20 }).then((d) => {
      tiles.jobb = { num: fmtNum(d.total?.value), label: `lediga jobb ${scope} just nu (Platsbanken)`, href: withGeo("/jobb", geo) };
      for (const h of (d.hits || []).slice(0, 5))
        feedItems.push({ kind: "jobb", title: h.headline, date: h.publication_date || h.application_deadline,
          meta: `Ledigt jobb · ${h.employer?.name || ""}`, href: withGeo(`/jobb/${h.id}`, geo) });
    }).catch(() => { tiles.jobb = { num: "–", label: "Jobb kunde inte hämtas", href: withGeo("/jobb", geo) }; });

    const policeP = policeFor(geo).then((events) => {
      tiles.polis = { num: fmtNum(events.length), label: `publicerade polishändelser ${scope} (urval, senaste dagarna)`, href: withGeo("/handelser", geo) };
      for (const e of events.filter((x) => !x.samlad).slice(0, 6))
        feedItems.push({ kind: "polis", title: e.name, date: e.datetime, meta: `Polisen · ${e.type || ""}`, href: withGeo(`/handelser/${e.id}`, geo) });
    }).catch(() => { tiles.polis = { num: "–", label: "Polishändelser kunde inte hämtas", href: withGeo("/handelser", geo) }; });

    const smhiP = Api.smhiWarnings().then((raw) => {
      const items = smhiItems(raw);
      const omraden = items.reduce((n, w) => n + w.areaCount, 0);
      tiles.smhi = { num: fmtNum(items.length), label: `aktiva vädervarningar i Sverige, ${omraden} områden (SMHI, rikstäckande)`, href: withGeo("/varningar", geo, "kalla=smhi") };
      for (const w of items.slice(0, 4))
        feedItems.push({ kind: "varning", title: w.areaCount > 1 ? `${w.title} – gäller ${w.areaCount} områden` : `${w.title} – ${w.area}`, date: w.date, meta: `SMHI · ${w.level}`, href: withGeo(`/varningar/${w.id}`, geo) });
    }).catch(() => { tiles.smhi = { num: "–", label: "Vädervarningar kunde inte hämtas", href: withGeo("/varningar", geo) }; });

    const krisP = Api.kris().then((raw) => {
      const items = krisItems(raw);
      tiles.kris = { num: fmtNum(items.length), label: "krismeddelanden senaste 7 dagarna (Krisinformation)", href: withGeo("/varningar", geo, "kalla=kris") };
      for (const w of items.slice(0, 4))
        feedItems.push({ kind: "kris", title: w.title, date: w.date, meta: "Krisinformation", href: withGeo(`/varningar/${w.id}`, geo) });
    }).catch(() => { tiles.kris = { num: "–", label: "Krisinformation kunde inte hämtas", href: withGeo("/varningar", geo, "kalla=kris") }; });

    const skolaP = (geo.niva === "kommun" ? Api.schools(geo.kommun) : Promise.reject(new Error("ej kommun")))
      .then((d) => {
        const aktiva = (d.Skolenheter || []).filter((s) => s.Status === "Aktiv").length;
        tiles.skola = { num: fmtNum(aktiva), label: `aktiva skolenheter i ${geo.namn} (Skolverket)`, href: withGeo("/skolor", geo) };
      })
      .catch(() => {
        tiles.skola = geo.niva === "kommun"
          ? { num: "–", label: "Skolverket kunde inte hämtas", href: withGeo("/skolor", geo) }
          : { num: "290", label: "kommuner att utforska – välj kommun för skolor (Skolverket)", href: withGeo("/skolor", geo) };
      });

    const koladaP = (geo.niva === "kommun" ? Api.kpi(["N01951"], geo.kommun) : Promise.resolve(null))
      .then((d) => {
        if (d && d.N01951?.length) {
          const last = d.N01951[d.N01951.length - 1];
          tiles.kolada = { num: fmtNum(last.value), label: `invånare i ${geo.namn} ${last.year} (Kolada, årsstatistik)`, href: `#/kommun/${geo.kommun}` };
        } else tiles.kolada = { num: "290", label: "kommuner med fakta om skatt, inkomst och befolkning (Kolada)", href: withGeo("/kommuner", geo) };
      })
      .catch(() => { tiles.kolada = { num: "–", label: "Kommunfakta kunde inte hämtas", href: withGeo("/kommuner", geo) }; });

    await Promise.allSettled([jobsP, policeP, smhiP, krisP, skolaP, koladaP]);
    const updLine = document.getElementById("updated-line");
    if (updLine) updLine.textContent = `Uppdaterad ${fmtTid(new Date())}`;
    // Aktuellt först (Just nu), årsstatistik/fakta sist och nedtonad.
    const order = [["polis", "Polisen", "Just nu"], ["smhi", "SMHI", "Just nu"], ["kris", "Krisinformation", "Just nu"],
      ["jobb", "Arbetsförmedlingen", "Just nu"], ["skola", "Skolverket", "Fakta"], ["kolada", "Kolada", "Fakta"]];
    const pulse = document.getElementById("pulse");
    if (pulse) pulse.innerHTML = order.map(([k, src, grupp]) => {
      const t = tiles[k] || { num: "–", label: "", href: "#/" };
      return `<a class="pulse-tile${grupp === "Fakta" ? " fakta" : ""}" href="${t.href}"><span class="src">${src} · ${grupp}</span><div class="num">${esc(t.num)}</div><div class="small muted">${esc(t.label)}</div></a>`;
    }).join("");
    const feed = document.getElementById("feed");
    if (feed) {
      const top = prioritizeFeed(feedItems, 8);
      feed.innerHTML = top.length
        ? top.map((i) => `<a class="feed-item" href="${i.href}"><div class="meta"><span class="tag${i.kind === "varning" || i.kind === "kris" ? " warn" : ""}">${esc(i.meta)}</span><span>${esc(relTime(i.date))}</span></div><strong>${esc(i.title)}</strong></a>`).join("")
        : emptyBox("Inga händelser att visa just nu.");
    }
  }

  // ---------- kommunöversikt ----------
  const KPI_INFO = {
    N00901: { label: "Kommunalskatt", def: "Kommunens skattesats. Avser endast kommunens del, ej regionskatt, begravnings- eller kyrkoavgift.", fmt: (v) => `${fmtDec(v)} %`, diffFmt: (d) => `${fmtDec(Math.abs(d))} procentenheter` },
    N03937: { label: "Öppen arbetslöshet", def: "Andel öppet arbetslösa, årsmedelvärde. Ej program med aktivitetsstöd.", fmt: (v) => `${fmtDec(v, 1)} %`, diffFmt: (d) => `${fmtDec(Math.abs(d), 1)} procentenheter` },
    N00906: { label: "Median förvärvsinkomst", def: "Medianinkomst per månad (årsinkomst delad med 12). Inte månadslön och inte efter skatt.", fmt: (v) => `${fmtNum(v / 12)} kr/mån`, diffFmt: (d) => `${fmtNum(Math.abs(d) / 12)} kr/mån` },
    N00959: { label: "Medelålder", def: "Invånarnas medelålder.", fmt: (v) => `${fmtDec(v, 1)} år`, diffFmt: (d) => `${fmtDec(Math.abs(d), 1)} år` },
  };
  async function viewKommun(id) {
    const k = kommunById(id);
    if (!k) { app.innerHTML = emptyBox("Kommunen hittades inte."); return; }
    setTitle(k.title);
    store.set("sid:minKommun", id);
    loading();
    const geo = { niva: "kommun", kommun: id, lan: lanOf(id), namn: k.title };
    let kpis = {}, riketKpis = {}, jobs = null, schools = null, schoolsErr = false;
    try { kpis = await Api.kpi([...Object.keys(KPI_INFO), "N01951"], id); } catch (e) {}
    // Riket är kommun-id 0000 i Kolada; används som jämförelse på korten.
    try { riketKpis = await Api.kpi(Object.keys(KPI_INFO), "0000"); } catch (e) {}
    try { jobs = await Api.jobs({ ...jobGeo(geo), limit: 5 }); } catch (e) {}
    try { schools = await Api.schools(id); } catch (e) { schoolsErr = true; }
    const pop = kpis.N01951 || [];
    const popLast = pop[pop.length - 1];
    const statCard = (code) => {
      const info = KPI_INFO[code], series = kpis[code] || [], last = series[series.length - 1];
      let context = "";
      if (last) {
        const jamf = riketJamforelse(last.value, last.year, riketKpis[code]);
        if (jamf) {
          context += jamf.relation === "samma"
            ? `<p class="context">Samma som riket (${info.fmt(jamf.riketValue)}${jamf.sameYear ? "" : `, år ${jamf.riketYear}`}).</p>`
            : `<p class="context">${jamf.relation === "högre" ? "Högre" : "Lägre"} än riket (${info.fmt(jamf.riketValue)}${jamf.sameYear ? "" : `, år ${jamf.riketYear}`}), skillnad ${info.diffFmt(jamf.diff)}.</p>`;
        }
        const trend = trendInfo(series);
        if (trend) {
          const pil = trend.direction === "upp" ? "↑" : trend.direction === "ned" ? "↓" : "→";
          context += trend.direction === "oförändrad"
            ? `<p class="context">${pil} Oförändrat sedan ${trend.prev.year}.</p>`
            : `<p class="context">${pil} ${trend.diff > 0 ? "+" : "−"}${info.diffFmt(trend.diff)} sedan ${trend.prev.year}.</p>`;
        }
      }
      return `<div class="card stat"><h3>${info.label}</h3>
        <div class="value">${last ? info.fmt(last.value) : "–"}</div>
        ${context}
        <p class="small muted">${last ? `År ${last.year} · ` : ""}Källa: Kolada (${code}). ${info.def}</p></div>`;
    };
    app.innerHTML = `
      <p><a href="#/?kommun=${id}">← ${esc(k.title)} just nu</a></p>
      <h1>${esc(k.title)}s kommun</h1>
      <p class="muted">${esc(LAN_NAMN[lanOf(id)] || "")} · Kommunkod ${esc(id)}</p>
      <p class="updated-line">Uppdaterad ${esc(fmtTid(new Date()))}</p>
      <div class="stat-grid">${Object.keys(KPI_INFO).map(statCard).join("")}</div>
      <div class="grid two" style="margin-top:14px">
        <section class="card"><h2>Befolkning</h2>
          ${popLast ? `<div class="value" style="font-size:1.9rem">${fmtNum(popLast.value)} invånare</div>
          <p class="small muted">År ${popLast.year} · Källa: Kolada (N01951)</p>
          <svg class="spark" viewBox="0 0 300 64" preserveAspectRatio="none" aria-hidden="true"><polyline points="${sparklinePoints(pop.slice(-30))}" fill="none" stroke="#0d2b45" stroke-width="2.5"/></svg>
          <p class="small muted">Utveckling senaste ${Math.min(30, pop.length)} åren.</p>` : emptyBox("Befolkningsdata kunde inte hämtas.")}
          <p><a href="#/kommuner?kommun=${id}">Alla kommuner &amp; befolkning →</a></p></section>
        <section class="card"><h2>Lediga jobb &amp; skolor</h2>
          <p>${jobs ? `<strong>${fmtNum(jobs.total?.value)}</strong> lediga jobb i ${esc(k.title)} (Platsbanken).` : "Jobb kunde inte hämtas."}
          <br><a href="${withGeo("/jobb", geo)}">Se lediga jobb →</a></p>
          <p>${schools ? `<strong>${fmtNum((schools.Skolenheter || []).filter((s) => s.Status === "Aktiv").length)}</strong> aktiva skolenheter (Skolverket).`
            : schoolsErr ? "Skolverket kunde inte hämtas." : ""}
          <br><a href="${withGeo("/skolor", geo)}">Se skolor →</a></p>
          <p><a href="#/jamfor?a=${id}">Jämför ${esc(k.title)} med andra kommuner →</a></p>
          <button class="btn secondary" id="kopiera-lank">Kopiera delbar länk</button>
          <span class="small muted" id="kopierat"></span></section>
      </div>`;
    document.getElementById("kopiera-lank").addEventListener("click", async () => {
      try { await navigator.clipboard.writeText(location.href); document.getElementById("kopierat").textContent = " Länk kopierad."; }
      catch (e) { document.getElementById("kopierat").textContent = " " + location.href; }
    });
  }

  // ---------- kommuner / befolkning ----------
  async function viewKommuner(params) {
    setTitle("Kommuner & befolkning");
    const year = params.get("ar") || String(new Date().getFullYear() - 1);
    const sok = (params.get("sok") || "").toLowerCase();
    let sortKey = params.get("sortering") || "befolkning";
    let dir = params.get("riktning") === "asc" ? 1 : -1;
    loading();
    let pop = {};
    try { pop = await Api.befolkningAlla(year); } catch (e) {}
    if (!Object.keys(pop).length) {
      try { pop = await Api.befolkningAlla(String(Number(year) - 1)); } catch (e) {}
    }
    let rows = registry.kommuner.map((k) => ({ id: k.id, namn: k.title, lan: LAN_NAMN[lanOf(k.id)] || "", befolkning: pop[k.id] ?? null }));
    if (sok) rows = rows.filter((r) => r.namn.toLowerCase().includes(sok));
    rows = sortBy(rows, sortKey, dir);
    const years = Array.from({ length: 8 }, (_, i) => new Date().getFullYear() - 1 - i);
    app.innerHTML = `
      <h1>Kommuner &amp; befolkning</h1>
      <p class="muted">Befolkning per kommun, källa Kolada (N01951). Klicka på kolumnrubriker för att sortera.</p>
      <form class="filters" id="f">
        <label>Sök kommun<input name="sok" value="${esc(params.get("sok") || "")}"></label>
        <label>År<select name="ar">${years.map((y) => `<option ${String(y) === year ? "selected" : ""}>${y}</option>`).join("")}</select></label>
        <button class="btn" type="submit">Visa</button>
        <button class="btn secondary" type="button" id="csv">Exportera CSV</button>
      </form>
      <div class="table-wrap"><table><thead><tr>
        <th><button data-sort="namn">Kommun</button></th><th><button data-sort="lan">Län</button></th>
        <th><button data-sort="befolkning">Invånare ${esc(year)}</button></th></tr></thead>
        <tbody>${rows.map((r) => `<tr><td><a href="#/kommun/${r.id}">${esc(r.namn)}</a></td><td>${esc(r.lan)}</td><td>${fmtNum(r.befolkning)}</td></tr>`).join("")}</tbody></table></div>
      ${rows.length ? "" : emptyBox("Inga kommuner matchar sökningen.")}`;
    document.getElementById("f").addEventListener("submit", (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      location.hash = `#/kommuner?ar=${fd.get("ar")}&sok=${encodeURIComponent(fd.get("sok"))}&sortering=${sortKey}&riktning=${dir === 1 ? "asc" : "desc"}`;
    });
    app.querySelectorAll("[data-sort]").forEach((b) => b.addEventListener("click", () => {
      const key = b.dataset.sort;
      const nd = key === sortKey ? -dir : key === "befolkning" ? -1 : 1;
      location.hash = `#/kommuner?ar=${year}&sok=${encodeURIComponent(params.get("sok") || "")}&sortering=${key}&riktning=${nd === 1 ? "asc" : "desc"}`;
    }));
    document.getElementById("csv").addEventListener("click", () =>
      downloadCSV(`kommuner-befolkning-${year}.csv`, toCSV(rows, [
        { key: "id", label: "Kommunkod" }, { key: "namn", label: "Kommun" },
        { key: "lan", label: "Län" }, { key: "befolkning", label: `Invånare ${year}` }])));
  }

  // ---------- skolor ----------
  async function viewSkolor(params) {
    setTitle("Skolor");
    const geo = geoFrom(params);
    const kid = params.get("kommun") || store.get("sid:minKommun") || "";
    const status = params.get("status") || "Aktiv";
    const sok = (params.get("sok") || "").toLowerCase();
    const page = Math.max(1, Number(params.get("sida") || 1));
    app.innerHTML = `<h1>Skolor</h1>
      <p class="muted">Skolenheter från Skolverkets skolenhetsregister.</p>
      <form class="filters" id="f">
        <label>Kommun<select name="kommun">${registry.kommuner.map((k) => `<option value="${k.id}" ${k.id === kid ? "selected" : ""}>${esc(k.title)}</option>`).join("")}</select></label>
        <label>Status<select name="status">${["Aktiv", "Vilande", "Alla"].map((s) => `<option ${s === status ? "selected" : ""}>${s}</option>`).join("")}</select></label>
        <label>Sök skola<input name="sok" value="${esc(params.get("sok") || "")}"></label>
        <button class="btn" type="submit">Visa</button>
        <button class="btn secondary" type="button" id="csv">Exportera CSV</button>
      </form><div id="resultat"><p class="loading">Laddar…</p></div>`;
    document.getElementById("f").addEventListener("submit", (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      location.hash = `#/skolor?kommun=${fd.get("kommun")}&status=${fd.get("status")}&sok=${encodeURIComponent(fd.get("sok"))}`;
    });
    const box = document.getElementById("resultat");
    if (!kid) { box.innerHTML = emptyBox("Välj en kommun för att se skolor."); return; }
    let rows = [], skolorUppdaterad = "";
    try {
      const d = await Api.schools(kid);
      skolorUppdaterad = d.uppdaterad || "";
      rows = (d.Skolenheter || []).map((s) => ({ kod: s.Skolenhetskod, namn: s.Skolenhetsnamn, status: s.Status, kommun: kommunById(kid)?.title || kid }));
    } catch (e) {
      box.innerHTML = corsNote("Skolverket", "https://www.skolverket.se/skolutveckling/statistik");
      return;
    }
    if (status !== "Alla") rows = rows.filter((r) => r.status === status);
    if (sok) rows = rows.filter((r) => r.namn.toLowerCase().includes(sok));
    rows = sortBy(rows, "namn", 1);
    const per = 25, pages = Math.max(1, Math.ceil(rows.length / per));
    const pageRows = rows.slice((page - 1) * per, page * per);
    const skolorUpdLine = skolorUppdaterad
      ? `<p class="updated-line">Skolverket uppdaterad ${esc(fmtTid(skolorUppdaterad))}</p>` : "";
    box.innerHTML = (rows.length ? `
      ${skolorUpdLine}
      <p class="muted">${fmtNum(rows.length)} skolenheter i ${esc(kommunById(kid)?.title || "")} (${esc(status.toLowerCase())}). Källa: Skolverket.</p>
      <div class="table-wrap"><table><thead><tr><th>Skola</th><th>Status</th><th>Skolenhetskod</th></tr></thead>
      <tbody>${pageRows.map((r) => `<tr><td>${esc(r.namn)}</td><td>${esc(r.status)}</td><td>${esc(r.kod)}</td></tr>`).join("")}</tbody></table></div>
      <p>${page > 1 ? `<a href="#/skolor?kommun=${kid}&status=${status}&sok=${encodeURIComponent(sok)}&sida=${page - 1}">← Föregående</a> ` : ""}
      Sida ${page} av ${pages}
      ${page < pages ? ` <a href="#/skolor?kommun=${kid}&status=${status}&sok=${encodeURIComponent(sok)}&sida=${page + 1}">Nästa →</a>` : ""}</p>`
      : skolorUpdLine + emptyBox("Inga skolor matchar filtret."));
    document.getElementById("csv").addEventListener("click", () =>
      downloadCSV("skolor.csv", toCSV(rows, [{ key: "namn", label: "Skola" }, { key: "status", label: "Status" },
        { key: "kod", label: "Skolenhetskod" }, { key: "kommun", label: "Kommun" }])));
  }

  // ---------- jobb ----------
  async function viewJobb(params) {
    setTitle("Lediga jobb");
    const geo = geoFrom(params);
    const sok = params.get("sok") || "", yrke = (params.get("yrke") || "").toLowerCase();
    const anst = params.get("anstallning") || "", omf = params.get("omfattning") || "";
    const senast = params.get("senast") || "", sortering = params.get("sortering") || "nyast";
    app.innerHTML = `<h1>Lediga jobb${geo.niva !== "sverige" ? ` i ${esc(geo.namn)}` : ""}</h1>
      <p class="muted">Fritextsökningen gäller hela Platsbanken. Övriga filter och sortering gäller högst 100 hämtade annonser.</p>
      <form class="filters" id="f">
        <label>Sökord<input name="sok" value="${esc(sok)}" placeholder="t.ex. sjuksköterska"></label>
        <label>Yrkesgrupp (filter)<input name="yrke" value="${esc(params.get("yrke") || "")}"></label>
        <label>Anställningsform<select name="anstallning"><option value="">Alla</option>
          ${["Tillsvidare", "Vikariat", "Visstidsanställning", "Säsongsanställning"].map((s) => `<option ${s === anst ? "selected" : ""}>${s}</option>`).join("")}</select></label>
        <label>Omfattning<select name="omfattning"><option value="">Alla</option>
          <option value="heltid" ${omf === "heltid" ? "selected" : ""}>Heltid</option>
          <option value="deltid" ${omf === "deltid" ? "selected" : ""}>Deltid</option></select></label>
        <label>Sista ansökningsdag senast<input type="date" name="senast" value="${esc(senast)}"></label>
        <label>Sortering<select name="sortering">
          <option value="nyast" ${sortering === "nyast" ? "selected" : ""}>Nyast först</option>
          <option value="sista" ${sortering === "sista" ? "selected" : ""}>Sista ansökningsdag</option></select></label>
        <button class="btn" type="submit">Sök</button>
        <button class="btn secondary" type="button" id="csv">Exportera CSV</button>
      </form><div id="resultat"><p class="loading">Laddar jobb…</p></div>`;
    document.getElementById("f").addEventListener("submit", (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const q = new URLSearchParams();
      if (geoQS(geo)) for (const [k, v] of new URLSearchParams(geoQS(geo))) q.set(k, v);
      for (const k of ["sok", "yrke", "anstallning", "omfattning", "senast", "sortering"])
        if (fd.get(k)) q.set(k, fd.get(k));
      location.hash = `#/jobb?${q}`;
    });
    const box = document.getElementById("resultat");
    let hits = [], total = 0;
    try {
      const d = await Api.jobs({ q: sok, ...jobGeo(geo), limit: 100 });
      hits = d.hits || []; total = d.total?.value || 0;
    } catch (e) { box.innerHTML = emptyBox("Jobb kunde inte hämtas från Platsbanken just nu."); return; }
    let rows = hits.map((h) => ({
      id: h.id, titel: h.headline, arbetsgivare: h.employer?.name || "",
      plats: h.workplace_address?.municipality || h.workplace_address?.region || "",
      yrke: h.occupation?.label || h.occupation_group?.label || "",
      anstallning: h.employment_type?.label || "",
      omfattning: h.working_hours_type?.label || "",
      sista: (h.application_deadline || "").slice(0, 10),
      publicerad: h.publication_date || "",
    }));
    if (yrke) rows = rows.filter((r) => r.yrke.toLowerCase().includes(yrke));
    if (anst) rows = rows.filter((r) => r.anstallning.toLowerCase().includes(anst.toLowerCase().slice(0, 6)));
    if (omf) rows = rows.filter((r) => r.omfattning.toLowerCase().includes(omf));
    if (senast) rows = rows.filter((r) => r.sista && r.sista <= senast);
    rows = sortering === "sista" ? sortBy(rows, "sista", 1) : sortBy(rows, "publicerad", -1);
    box.innerHTML = rows.length ? `
      <p class="muted">${fmtNum(total)} annonser matchar sökningen i Platsbanken; visar ${rows.length} efter filter. Källa: Arbetsförmedlingen/JobTech.</p>
      <div class="feed">${rows.map((r) => `<a class="feed-item" href="${withGeo(`/jobb/${r.id}`, geo)}">
        <div class="meta"><span class="tag">${esc(r.plats)}</span><span>${esc(r.anstallning)}</span><span>Sista ansökan ${esc(r.sista || "–")}</span></div>
        <strong>${esc(r.titel)}</strong><div class="small muted">${esc(r.arbetsgivare)} · ${esc(r.yrke)}</div></a>`).join("")}</div>`
      : emptyBox("Inga jobb matchar filtret.", `<p><a href="${withGeo("/jobb", geo)}">Rensa filter</a></p>`);
    document.getElementById("csv").addEventListener("click", () =>
      downloadCSV("jobb.csv", toCSV(rows, [{ key: "titel", label: "Titel" }, { key: "arbetsgivare", label: "Arbetsgivare" },
        { key: "plats", label: "Plats" }, { key: "yrke", label: "Yrke" }, { key: "anstallning", label: "Anställningsform" },
        { key: "omfattning", label: "Omfattning" }, { key: "sista", label: "Sista ansökningsdag" }])));
  }
  async function viewJobbDetalj(id, params) {
    const geo = geoFrom(params);
    setTitle("Ledigt jobb");
    loading();
    let h;
    try { h = await Api.job(id); } catch (e) { app.innerHTML = emptyBox("Annonsen kunde inte hämtas."); return; }
    setTitle(h.headline || "Ledigt jobb");
    const lon = h.salary_description || (h.salary_type?.label ? h.salary_type.label : "");
    app.innerHTML = `<p><a href="${withGeo("/jobb", geo)}">← Tillbaka till jobblistan</a></p>
      <h1>${esc(h.headline)}</h1>
      <div class="card">
        <p><strong>Arbetsgivare:</strong> ${esc(h.employer?.name || "–")}<br>
        <strong>Plats:</strong> ${esc(h.workplace_address?.municipality || h.workplace_address?.region || "–")}<br>
        ${lon ? `<strong>Lön:</strong> ${esc(lon)}<br>` : ""}
        <strong>Sista ansökningsdag:</strong> ${esc((h.application_deadline || "").slice(0, 10) || "–")}</p>
        <div class="detail-text">${esc(h.description?.text || "")}</div>
        <p class="small muted">Källa: Arbetsförmedlingen/Platsbanken via JobTech.</p>
        <p><a class="btn" style="display:inline-flex;align-items:center;text-decoration:none" href="${esc(h.webpage_url || "https://arbetsformedlingen.se/platsbanken")}" target="_blank" rel="noopener">Ansök via Platsbanken</a></p>
      </div>`;
  }

  // ---------- polishändelser ----------
  async function viewHandelser(params) {
    setTitle("Polishändelser");
    const geo = geoFrom(params);
    const typ = params.get("typ") || "", sok = (params.get("sok") || "").toLowerCase();
    const datum = params.get("datum") || "", sortering = params.get("sortering") || "nyast";
    const antal = Math.min(200, Math.max(10, Number(params.get("antal") || 30)));
    app.innerHTML = `<h1>Polishändelser${geo.niva !== "sverige" ? ` i ${esc(geo.namn)}` : ""}</h1>
      <p class="muted">Listan är ett urval av Polisens publicerade händelser, inte alla brott eller larm.
      Den ska inte användas för att jämföra trygghet mellan platser.</p>
      <form class="filters" id="f">
        <label>Typ<input name="typ" value="${esc(typ)}" placeholder="t.ex. Stöld"></label>
        <label>Sök<input name="sok" value="${esc(params.get("sok") || "")}"></label>
        <label>Datum<input type="date" name="datum" value="${esc(datum)}"></label>
        <label>Sortering<select name="sortering">
          <option value="nyast" ${sortering === "nyast" ? "selected" : ""}>Nyast först</option>
          <option value="aldst" ${sortering === "aldst" ? "selected" : ""}>Äldst först</option></select></label>
        <button class="btn" type="submit">Filtrera</button>
      </form><div id="resultat"><p class="loading">Laddar händelser…</p></div>`;
    document.getElementById("f").addEventListener("submit", (e) => {
      e.preventDefault();
      const fd = new FormData(e.target), q = new URLSearchParams();
      if (geoQS(geo)) for (const [k, v] of new URLSearchParams(geoQS(geo))) q.set(k, v);
      for (const k of ["typ", "sok", "datum", "sortering"]) if (fd.get(k)) q.set(k, fd.get(k));
      location.hash = `#/handelser?${q}`;
    });
    const box = document.getElementById("resultat");
    let events;
    try { events = await policeFor(geo); }
    catch (e) { box.innerHTML = emptyBox("Polishändelser kunde inte hämtas just nu."); return; }
    let rows = events;
    if (typ) rows = rows.filter((e) => (e.type || "").toLowerCase().includes(typ.toLowerCase()));
    if (sok) rows = rows.filter((e) => (e.name + " " + e.summary).toLowerCase().includes(sok));
    if (datum) rows = rows.filter((e) => (e.datetime || "").startsWith(datum));
    rows = sortBy(rows, "datetime", sortering === "aldst" ? 1 : -1);
    const shown = rows.slice(0, antal);
    const moreQ = new URLSearchParams(params); moreQ.set("antal", String(antal + 30));
    box.innerHTML = shown.length ? `
      <p class="muted">Visar ${shown.length} av ${rows.length} händelser. Källa: Polisen.</p>
      <div class="feed">${shown.map((e) => `<a class="feed-item" href="${withGeo(`/handelser/${e.id}`, geo)}">
        <div class="meta"><span class="tag">${esc(e.samlad ? "Samlad lägesbild" : e.type || "Händelse")}</span>
        <span>${esc(e.location?.name || "")}</span><span>${esc(e.timeLabel ? "Kl " + e.timeLabel + " · " : "")}${esc(relTime(e.datetime))}</span></div>
        <strong>${esc(e.name)}</strong><div class="small muted">${esc(e.summary || "")}</div></a>`).join("")}</div>
      ${rows.length > antal ? `<p style="margin-top:14px"><a class="btn secondary" style="display:inline-flex;align-items:center;text-decoration:none" href="#/handelser?${moreQ}">Visa fler</a></p>` : ""}`
      : emptyBox("Inga händelser matchar filtret.", `<p><a href="${withGeo("/handelser", geo)}">Rensa filter</a></p>`);
  }
  async function viewHandelseDetalj(id, params) {
    const geo = geoFrom(params);
    setTitle("Polishändelse");
    loading();
    let events;
    try { events = await policeFor(geo); } catch (e) { app.innerHTML = emptyBox("Händelsen kunde inte hämtas."); return; }
    const ev = events.find((e) => String(e.id) === String(id));
    if (!ev) { app.innerHTML = emptyBox("Händelsen finns inte längre i urvalet.", `<p><a href="${withGeo("/handelser", geo)}">Tillbaka till listan</a></p>`); return; }
    setTitle(ev.name);
    const related = events.filter((e) => e.id !== ev.id && e.type === ev.type).slice(0, 4);
    app.innerHTML = `<p><a href="${withGeo("/handelser", geo)}">← Tillbaka till polishändelser</a></p>
      <h1>${esc(ev.name)}</h1>
      <div class="card">
        <p><span class="tag">${esc(ev.samlad ? "Samlad lägesbild" : ev.type || "Händelse")}</span>
        <span class="muted">${esc(ev.location?.name || "")} · ${esc(relTime(ev.datetime))} (${esc((ev.datetime || "").slice(0, 16))})</span></p>
        <p class="detail-text">${esc(ev.summary || "")}</p>
        <p class="small muted">Källa: Polisen. Urval av publicerade händelser.</p>
        <p><a href="https://polisen.se${esc(ev.url || "")}" target="_blank" rel="noopener">Läs hos Polisen</a></p>
      </div>
      ${related.length ? `<h2>Relaterade händelser</h2><div class="feed">${related.map((e) =>
        `<a class="feed-item" href="${withGeo(`/handelser/${e.id}`, geo)}"><strong>${esc(e.name)}</strong>
         <div class="small muted">${esc(relTime(e.datetime))}</div></a>`).join("")}</div>` : ""}`;
  }

  // ---------- varningar & kris ----------
  async function warningData() {
    const out = { smhi: [], kris: [], krisErr: false, smhiErr: false, krisUppdaterad: "" };
    try { out.smhi = smhiItems(await Api.smhiWarnings()); } catch (e) { out.smhiErr = true; }
    try { const raw = await Api.kris(); out.kris = krisItems(raw); out.krisUppdaterad = raw.uppdaterad || ""; } catch (e) { out.krisErr = true; }
    out.hamtadTid = new Date();
    return out;
  }
  async function viewVarningar(params) {
    setTitle("Varningar & krisinformation");
    const geo = geoFrom(params);
    const kalla = params.get("kalla") || "", sok = (params.get("sok") || "").toLowerCase();
    const niva = params.get("varningsniva") || "";
    app.innerHTML = `<h1>Varningar &amp; krisinformation</h1>
      <p class="muted">Vädervarningar från SMHI och krismeddelanden från Krisinformation (senaste 7 dagarna).
      Områden visas rikstäckande tills exakta områdesgränser finns.</p>
      <form class="filters" id="f">
        <label>Källa<select name="kalla"><option value="">Alla</option>
          <option value="smhi" ${kalla === "smhi" ? "selected" : ""}>SMHI</option>
          <option value="kris" ${kalla === "kris" ? "selected" : ""}>Krisinformation</option></select></label>
        <label>Varningsnivå<input name="varningsniva" value="${esc(niva)}" placeholder="t.ex. Gul"></label>
        <label>Sök<input name="sok" value="${esc(params.get("sok") || "")}"></label>
        <button class="btn" type="submit">Filtrera</button>
      </form><div id="resultat"><p class="loading">Laddar…</p></div>`;
    document.getElementById("f").addEventListener("submit", (e) => {
      e.preventDefault();
      const fd = new FormData(e.target), q = new URLSearchParams();
      if (geoQS(geo)) for (const [k, v] of new URLSearchParams(geoQS(geo))) q.set(k, v);
      for (const k of ["kalla", "varningsniva", "sok"]) if (fd.get(k)) q.set(k, fd.get(k));
      location.hash = `#/varningar?${q}`;
    });
    const box = document.getElementById("resultat");
    const d = await warningData();
    const filt = (items) => items.filter((w) =>
      (!sok || (w.title + " " + w.area + " " + w.text).toLowerCase().includes(sok)) &&
      (!niva || (w.level || "").toLowerCase().includes(niva.toLowerCase())));
    const section = (title, items, err, srcName, srcUrl) => {
      if (err) return `<h2>${title}</h2>${corsNote(srcName, srcUrl)}`;
      const rows = filt(items);
      return `<h2>${title}</h2>` + (rows.length
        ? `<div class="feed">${rows.map((w) => `<a class="feed-item" href="${withGeo(`/varningar/${w.id}`, geo)}">
            <div class="meta"><span class="tag warn">${esc(w.level || srcName)}</span><span>${esc(w.areas ? w.areas.join(", ") : w.area)}</span><span>${esc(relTime(w.date))}</span></div>
            <strong>${esc(w.title)}</strong></a>`).join("")}</div>`
        : emptyBox("Inga meddelanden att visa."));
    };
    const updDelar = [`SMHI uppdaterad ${fmtTid(d.hamtadTid)}`];
    if (d.krisUppdaterad) updDelar.push(`Krisinformation uppdaterad ${fmtTid(d.krisUppdaterad)}`);
    else if (d.krisErr) updDelar.push("Krisinformation kunde inte hämtas");
    let html = `<p class="updated-line">${esc(updDelar.join(" · "))}</p>`;
    if (kalla !== "kris") html += section("Vädervarningar (SMHI)", d.smhi, d.smhiErr, "SMHI", "https://www.smhi.se/vader/varningar-och-meddelanden/varningar-och-meddelanden");
    if (kalla !== "smhi") html += section("Krisinformation (senaste 7 dagarna)", d.kris, d.krisErr, "Krisinformation", "https://www.krisinformation.se");
    html += `<p style="margin-top:14px"><a href="${withGeo("/varningar", geo)}">Rensa filter</a></p>`;
    box.innerHTML = html;
  }
  async function viewVarningDetalj(id, params) {
    const geo = geoFrom(params);
    setTitle("Varning");
    loading();
    const d = await warningData();
    const w = [...d.smhi, ...d.kris].find((x) => x.id === id);
    if (!w) { app.innerHTML = emptyBox("Meddelandet finns inte längre.", `<p><a href="${withGeo("/varningar", geo)}">Tillbaka</a></p>`); return; }
    setTitle(w.title);
    app.innerHTML = `<p><a href="${withGeo("/varningar", geo)}">← Tillbaka till varningar</a></p>
      <h1>${esc(w.title)}</h1>
      <div class="card">
        <p><span class="tag warn">${esc(w.level || w.source)}</span> <span class="muted">${esc(w.area)} · ${esc(relTime(w.date))}</span></p>
        ${w.areas && w.areas.length > 1 ? `<p><strong>Gäller ${w.areas.length} områden:</strong> ${esc(w.areas.join(", "))}</p>` : ""}
        <p class="detail-text">${esc(w.text || "")}</p>
        <p class="small muted">Källa: ${esc(w.source)}.</p>
        <p><a href="${esc(w.url)}" target="_blank" rel="noopener">Läs hos ${esc(w.source)}</a></p>
      </div>`;
  }

  // ---------- jämförelse ----------
  async function viewJamfor(params) {
    setTitle("Jämför kommuner");
    const ids = [params.get("a"), params.get("b"), params.get("c")].filter(Boolean);
    const opts = (sel) => `<option value="">– välj –</option>` + registry.kommuner.map((k) =>
      `<option value="${k.id}" ${k.id === sel ? "selected" : ""}>${esc(k.title)}</option>`).join("");
    app.innerHTML = `<h1>Jämför kommuner</h1>
      <p class="muted">Välj 2–3 kommuner. Skatt, medianinkomst, arbetslöshet och befolkning från Kolada; jobb från Platsbanken.</p>
      <form class="filters" id="f">
        <label>Kommun 1<select name="a">${opts(ids[0])}</select></label>
        <label>Kommun 2<select name="b">${opts(ids[1])}</select></label>
        <label>Kommun 3<select name="c">${opts(ids[2])}</select></label>
        <button class="btn" type="submit">Jämför</button>
      </form><div id="resultat"></div>`;
    document.getElementById("f").addEventListener("submit", (e) => {
      e.preventDefault();
      const fd = new FormData(e.target), q = new URLSearchParams();
      for (const k of ["a", "b", "c"]) if (fd.get(k)) q.set(k, fd.get(k));
      location.hash = `#/jamfor?${q}`;
    });
    const box = document.getElementById("resultat");
    if (ids.length < 2) { box.innerHTML = emptyBox("Välj minst två kommuner för att jämföra."); return; }
    box.innerHTML = '<p class="loading">Hämtar…</p>';
    const cols = [];
    for (const id of ids) {
      const k = kommunById(id);
      let kpis = {}, jobb = null;
      try { kpis = await Api.kpi(["N00901", "N00906", "N03937", "N01951"], id); } catch (e) {}
      try { jobb = (await Api.jobs({ municipality: id, limit: 1 })).total?.value; } catch (e) {}
      const last = (code) => { const s = kpis[code] || []; return s[s.length - 1]; };
      cols.push({ namn: k?.title || id, id,
        skatt: last("N00901"), inkomst: last("N00906"), arbetsloshet: last("N03937"), befolkning: last("N01951"), jobb });
    }
    const row = (label, fn) => `<tr><th>${label}</th>${cols.map((c) => `<td>${fn(c)}</td>`).join("")}</tr>`;
    box.innerHTML = `<div class="table-wrap"><table><thead><tr><th></th>${cols.map((c) =>
      `<th><a href="#/kommun/${c.id}">${esc(c.namn)}</a></th>`).join("")}</tr></thead><tbody>
      ${row("Kommunalskatt", (c) => c.skatt ? `${fmtDec(c.skatt.value)} % (${c.skatt.year})` : "–")}
      ${row("Medianinkomst", (c) => c.inkomst ? `${fmtNum(c.inkomst.value / 12)} kr/mån (${c.inkomst.year})` : "–")}
      ${row("Öppen arbetslöshet", (c) => c.arbetsloshet ? `${fmtDec(c.arbetsloshet.value, 1)} % (${c.arbetsloshet.year})` : "–")}
      ${row("Befolkning", (c) => c.befolkning ? `${fmtNum(c.befolkning.value)} (${c.befolkning.year})` : "–")}
      ${row("Lediga jobb", (c) => c.jobb != null ? fmtNum(c.jobb) : "–")}
      </tbody></table></div>
      <p class="small muted">Källor: Kolada (N00901, N00906, N03937, N01951), Arbetsförmedlingen/JobTech. Medianinkomst är årsinkomst delad med 12, ej månadslön eller efter skatt.</p>`;
  }

  // ---------- om sidan ----------
  function viewOm() {
    setTitle("Om sidan");
    const kallor = [
      ["Kolada", "https://www.kolada.se", "Kommunfakta: befolkning, kommunalskatt, arbetslöshet, medianinkomst och medelålder. Årsstatistik. Hämtas vid besök och sparas i webbläsaren i upp till ett dygn."],
      ["Polisen", "https://polisen.se", "Publicerade polishändelser, ett urval. Uppdateras ungefär var tionde minut."],
      ["SMHI", "https://www.smhi.se", "Vädervarningar. Uppdateras ungefär var femtonde minut."],
      ["Krisinformation", "https://www.krisinformation.se", "Krismeddelanden senaste 7 dagarna. Uppdateras varje hel timme."],
      ["Arbetsförmedlingen / JobTech", "https://arbetsformedlingen.se/platsbanken", "Lediga jobb från Platsbanken. Uppdateras ungefär var tionde minut."],
      ["Skolverket", "https://www.skolverket.se", "Skolenhetsregistret. Uppdateras måndagar omkring kl. 05.00 (06.00 sommartid)."],
      ["OpenStreetMap / Nominatim", "https://www.openstreetmap.org", "Används bara för funktionen ”Min plats”, när besökaren själv väljer den."],
    ];
    app.innerHTML = `
      <p class="eyebrow">Om sidan</p>
      <h1>Öppna data, samlad på ett ställe</h1>
      <p class="lede">Sverige i data är ett oberoende hobbyprojekt som samlar öppna data från
      svenska myndigheter på ett ställe. Sidan drivs inte av någon myndighet och kräver ingen inloggning.</p>
      <p>Syftet är enkelt: det som händer i Sverige och i din kommun — varningar, polishändelser,
      lediga jobb, skolor och kommunfakta — ska gå att överblicka utan konton, appar eller krångel.
      Varje uppgift visas med källa, och årsstatistik märks med årtal så att aktuellt och fakta
      inte blandas ihop.</p>
      <div class="section-head"><h2>Källor och uppdatering</h2></div>
      <div class="feed">${kallor.map(([namn, url, text]) => `
        <div class="feed-item"><strong><a href="${url}" target="_blank" rel="noopener">${namn}</a></strong>
        <div class="small muted">${text}</div></div>`).join("")}</div>
      <p class="small muted">Krisinformation och Skolverket hämtas i förväg eftersom deras API:er
      inte tillåter anrop direkt från webbläsaren. Övriga källor hämtas direkt från
      myndigheterna och sparas kort i webbläsarens cache för att inte belasta dem i onödan.</p>
      <div class="section-head"><h2>Integritet</h2></div>
      <p>Ingen inloggning och inga konton. Besök räknas anonymt med
      <a href="https://www.goatcounter.com" target="_blank" rel="noopener">GoatCounter</a>:
      inga cookies och ingen spårning av enskilda besökare, bara hur många som besöker sidan
      och vilka undersidor som visas. Vald kommun och
      tillfällig cache sparas lokalt i din webbläsare. Typsnitt hämtas från Google Fonts och
      data direkt från myndigheternas API:er, så de servrarna ser din IP-adress på samma sätt
      som vid vanlig webbsurfning. Platsdelning sker bara om du själv trycker på ”Min plats”.
      Återkopplingsformuläret nedan skickas via tjänsten Web3Forms till sidans administratör;
      lämnar du namn eller mejladress används de bara för att kunna svara dig.</p>
      <div class="section-head"><h2>Viktigt att veta</h2></div>
      <p>Polishändelserna är ett urval av det Polisen publicerar, inte alla brott eller larm,
      och ska inte användas för att jämföra trygghet mellan platser. Uppgifter kan vara
      fördröjda eller ofullständiga; myndigheternas egna sidor gäller alltid i första hand.</p>
      <p><strong>Vid akut fara, ring 112.</strong></p>
      <div class="section-head" id="aterkoppling"><h2>Återkoppling</h2></div>
      <p>Hittat ett fel, saknar du något eller har du ett förslag? Skriv här så går meddelandet
      till sidans administratör. Mejladressen visas inte, och du kan vara helt anonym —
      namn och mejladress behövs bara om du vill ha svar.</p>
      <form class="feedback" id="feedback-form" novalidate>
        <label>Typ av återkoppling
          <select name="typ">
            <option>Fel i data</option>
            <option>Förslag</option>
            <option>Annat</option>
          </select>
        </label>
        <label>Meddelande *
          <textarea name="meddelande" rows="5" required placeholder="Skriv ditt meddelande…"></textarea>
        </label>
        <label>Namn (valfritt)
          <input type="text" name="namn" autocomplete="name">
        </label>
        <label>Mejladress om du vill ha svar (valfritt)
          <input type="email" name="email" autocomplete="email" placeholder="namn@exempel.se">
        </label>
        <input type="checkbox" name="botcheck" class="honeypot" tabindex="-1" autocomplete="off" aria-hidden="true">
        <div><button class="btn" type="submit" id="feedback-send">Skicka</button></div>
        <p class="feedback-status" id="feedback-status" role="status" aria-live="polite"></p>
      </form>`;
    document.getElementById("feedback-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const form = e.target, status = document.getElementById("feedback-status"),
        sendBtn = document.getElementById("feedback-send"), fd = new FormData(form);
      const meddelande = String(fd.get("meddelande") || "").trim();
      if (!meddelande) { status.textContent = "Skriv ett meddelande först."; return; }
      sendBtn.disabled = true;
      status.textContent = "Skickar…";
      try {
        const res = await fetch("https://api.web3forms.com/submit", {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({
            access_key: "0f7f441b-3746-449e-816a-680d65dd6560",
            subject: "Återkoppling: Sverige i data",
            from_name: "Sverige i data",
            typ: fd.get("typ"),
            message: meddelande,
            namn: fd.get("namn") || undefined,
            email: fd.get("email") || undefined,
            botcheck: fd.get("botcheck") ? true : undefined,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.success) {
          form.reset();
          status.textContent = "Tack! Ditt meddelande har skickats.";
        } else {
          status.textContent = "Meddelandet kunde inte skickas. Försök igen om en stund.";
        }
      } catch (err) {
        status.textContent = "Meddelandet kunde inte skickas. Kontrollera uppkopplingen och försök igen.";
      } finally {
        sendBtn.disabled = false;
      }
    });
  }

  // ---------- router ----------
  async function route() {
    const { path, params } = parseHash();
    try {
      if (!registry) registry = await Api.registry();
    } catch (e) {
      app.innerHTML = emptyBox("Kommunregistret från Kolada kunde inte hämtas. Kontrollera uppkopplingen och ladda om.");
      return;
    }
    const minK = store.get("sid:minKommun");
    const navMin = document.getElementById("nav-min-kommun");
    if (navMin && minK && kommunById(minK)) {
      navMin.hidden = false;
      navMin.href = `#/kommun/${minK}`;
      navMin.textContent = `Min kommun: ${kommunById(minK).title}`;
    }
    const seg = path.split("/").filter(Boolean);
    if (seg.length === 0) return viewHome(params);
    if (seg[0] === "kommun" && seg[1]) return viewKommun(seg[1]);
    if (seg[0] === "kommuner") return viewKommuner(params);
    if (seg[0] === "skolor") return viewSkolor(params);
    if (seg[0] === "jobb" && seg[1]) return viewJobbDetalj(seg[1], params);
    if (seg[0] === "jobb") return viewJobb(params);
    if (seg[0] === "handelser" && seg[1]) return viewHandelseDetalj(seg[1], params);
    if (seg[0] === "handelser") return viewHandelser(params);
    if (seg[0] === "varningar" && seg[1]) return viewVarningDetalj(seg[1], params);
    if (seg[0] === "varningar") return viewVarningar(params);
    if (seg[0] === "jamfor") return viewJamfor(params);
    if (seg[0] === "om") return viewOm();
    app.innerHTML = emptyBox("Sidan hittades inte.", '<p><a href="#/">Till startsidan</a></p>');
  }
  window.addEventListener("hashchange", route);

  // Klickbaserade menyer (inget hover-krav).
  for (const [btnId, panelId] of [["menu-justnu", "panel-justnu"], ["menu-kommun", "panel-kommun"]]) {
    const btn = document.getElementById(btnId), panel = document.getElementById(panelId);
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const open = panel.hidden;
      document.querySelectorAll(".menu-panel").forEach((p) => { p.hidden = true; });
      panel.hidden = !open;
      btn.setAttribute("aria-expanded", String(open));
    });
    panel.addEventListener("click", () => { panel.hidden = true; });
  }
  document.addEventListener("click", () =>
    document.querySelectorAll(".menu-panel").forEach((p) => { p.hidden = true; }));

  route();
})();
