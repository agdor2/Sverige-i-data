# Sverige i data

**Sverige i data** samlar svenska myndigheters öppna data i ett ljust, luftigt och mobilanpassat gränssnitt på svenska. Startläget är hela Sverige, med snabb växling till vald kommun eller län. Alla vyer går att dela via URL:en.

## Funktioner

- **Startsida** – dynamisk rubrik ("Sverige just nu" eller "{Kommun} just nu"), geografiväxlare (Hela Sverige / Min kommun / Mitt län), sökbar kommunväljare med "Min plats" och en pulsbar med sex källbrickor. Händelseflöde med varningar och krisinformation först, relativ tid ("För 12 min sedan").
- **Kommunöversikt** – kommunalskatt, öppen arbetslöshet, median förvärvsinkomst per månad, medelålder och befolkning med sparkline. Varje uppgift visas med källa, definition och årtal.
- **Kommuner & befolkning** – alla 290 kommuner i sorterbar tabell med årsfilter och CSV-export.
- **Skolor** – skolenheter per kommun med filter på status och sökning, paginering och CSV-export.
- **Lediga jobb** – fritextsökning i Platsbanken plus filter för yrkesgrupp, anställningsform, omfattning och sista ansökningsdag, sortering, CSV-export och intern annonssida.
- **Polishändelser** – delbara filter, sortering och "Visa fler". Sammanfattningar ("Sammanfattning natt") delas upp i enskilda händelser; osplittrade samlingsnotiser märks "Samlad lägesbild". Listan är ett urval av Polisens publicerade händelser och ska inte användas för att jämföra trygghet mellan platser.
- **Varningar & krisinformation** – SMHI:s vädervarningar och Krisinformations meddelanden (senaste 7 dagarna) i två sektioner, med filter och interna detaljsidor.
- **Jämför kommuner** – 2–3 kommuner sida vid sida: skatt, medianinkomst, arbetslöshet, befolkning och lediga jobb.

Varje notis länkar först till en intern detaljsida; den externa källan är sista steget. Filter, sortering och geografiskt val sparas i URL-parametrar.

## Datakällor

Alla källor är öppna och kräver ingen API-nyckel:

| Källa | Användning | API |
| --- | --- | --- |
| [Kolada](https://www.kolada.se) | Kommunregister (290 kommuner), befolkning (N01951), kommunalskatt (N00901), öppen arbetslöshet (N03937), median förvärvsinkomst (N00906), medelålder (N00959) | `https://api.kolada.se/v3` |
| [Skolverket](https://www.skolverket.se) | Skolenheter per kommun | `https://api.skolverket.se/skolenhetsregistret/v1` |
| [Arbetsförmedlingen / JobTech](https://jobtechdev.se) | Lediga jobb i Platsbanken | `https://jobsearch.api.jobtechdev.se` |
| [SMHI](https://www.smhi.se) | Vädervarningar (ingen prognos) | `https://opendata-download-warnings.smhi.se` |
| [Krisinformation](https://www.krisinformation.se) | Krismeddelanden, senaste 7 dagarna | `https://api.krisinformation.se/v3` |
| [Polisen](https://polisen.se) | Publicerade händelser (urval) | `https://polisen.se/api/events` |
| [OpenStreetMap Nominatim](https://nominatim.openstreetmap.org) | "Min plats" (koordinater → kommun) | `https://nominatim.openstreetmap.org/reverse` |

## Teknik och struktur

Ren HTML, CSS och JavaScript utan byggsteg eller beroenden. Hash-routing med delbara parametrar, till exempel `#/jobb?kommun=0114&sok=lärare`. Design: nordisk minimalism, ljus bakgrund, marinblå primärfärg, dämpad turkos accent, typsnitten Figtree och Fraunces. Mobil först (svepbar pulsbar), 2 kolumner på surfplatta, 6 källbrickor på rad på dator.

```
index.html   Sidskelett, navigation
styles.css   Designsystem och responsiv layout
logic.js     Ren logik: formatering, klassificering, filtrering, CSV (testbar)
api.js       API-anrop med cache i minnet och localStorage
app.js       Vyer och routing
data/        Förhämtad data från källor utan CORS (Krisinformation, Skolverket)
scripts/     hamta-data.py – hämtar data/ från myndigheternas API:er
docs/        Workflow som uppdaterar data/ (kris varje timme, skolor veckovis; kopieras till .github/workflows/)
.nojekyll    Stänger av Jekyll på GitHub Pages
```

## Köra lokalt

Ingen installation behövs. Starta en enkel webbserver i repo-mappen:

```bash
python3 -m http.server 8000
# öppna http://localhost:8000
```

## GitHub Pages

Aktivera under **Settings → Pages → Build and deployment → Deploy from a branch**, välj `main` och rotmappen (`/ (root)`). Sajten publiceras då på `https://agdor2.github.io/Sverige-i-data/`.

## Begränsningar

De flesta källor hämtas **direkt från webbläsaren** (Kolada, Polisen, SMHI och JobTech tillåter det via CORS). **Krisinformation och Skolverket saknar CORS-stöd**, så deras data förhämtas i stället schemalagt av en GitHub Actions-workflow – Krisinformation varje hel timme (tidskänslig), Skolverket måndagar kl. 05.00 svensk vintertid, 06.00 sommartid (registret ändras sällan) – för att inte belasta myndigheternas API:er i onödan och utan besökarutlösta anrop mot dessa källor. Workflowen (`docs/uppdatera-data.yml` – kopiera den till `.github/workflows/uppdatera-data.yml` i repot för att aktivera den, skript: `scripts/hamta-data.py`) sparar datan som JSON i `data/` i repot. Sajten läser filerna same-origin och visar när de senast uppdaterades. Saknas en datafil visas ett ärligt felmeddelande med länk till källan i stället för påhittade siffror.

Det finns också en Muse-version av appen som hämtar samma data via serverfunktioner med cache. Den här statiska versionen är fristående och kan köras var som helst. Tomma lägen visas ärligt; inga siffror hittas på.

## Licens och öppen data

Koden i detta repo är fri att använda och bygga vidare på. Datat tillhör respektive myndighet och tillhandahålls som öppen data; ange källa vid återanvändning och följ respektive källas villkor (se länkarna ovan). OpenStreetMap-data omfattas av [ODbL](https://www.openstreetmap.org/copyright).

## Bidrag

Förslag och förbättringar välkomnas via issues och pull requests. Håll gärna ändringar små och självständiga, och verifiera layouten på mobil (390 px), surfplatta (820 px) och dator (1280 px) utan horisontell sidledsrullning.
