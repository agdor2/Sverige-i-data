#!/usr/bin/env python3
"""Förhämtar data från källor utan CORS-stöd (Krisinformation, Skolverket)
och sparar som JSON i data/ så sajten kan läsa dem same-origin.

Körs schemalagt av GitHub Actions (.github/workflows/uppdatera-data.yml):
Krisinformation varje timme, Skolverket en gång i veckan – för att inte
belasta myndigheternas API:er i onödan.

Lokalt:
  python3 scripts/hamta-data.py          # båda källorna
  python3 scripts/hamta-data.py kris     # bara Krisinformation
  python3 scripts/hamta-data.py skolor   # bara Skolverket
"""
import concurrent.futures
import sys
import datetime
import json
import pathlib
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
HEADERS = {"Accept": "application/json", "User-Agent": "Sverige-i-data/1.0 (+https://agdor2.github.io/Sverige-i-data/)"}


def get_json(url):
    req = urllib.request.Request(url, headers=HEADERS)
    with urllib.request.urlopen(req, timeout=60) as res:
        return json.loads(res.read().decode("utf-8"))


def now_iso():
    return datetime.datetime.now(datetime.timezone.utc).astimezone().isoformat(timespec="seconds")


def write(name, payload):
    DATA.mkdir(exist_ok=True)
    path = DATA / name
    path.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"{name}: {path.stat().st_size} byte")


def hamta_kris():
    meddelanden = get_json("https://api.krisinformation.se/v3/news?days=7")
    if not isinstance(meddelanden, list):
        raise ValueError("Oväntat svar från Krisinformation")
    write("krisinformation.json", {
        "uppdaterad": now_iso(),
        "kalla": "https://api.krisinformation.se/v3/news?days=7",
        "meddelanden": meddelanden,
    })
    print(f"Krisinformation: {len(meddelanden)} meddelanden")


def hamta_skolor():
    register = get_json("https://api.kolada.se/v3/municipality")
    kommuner = sorted(v["id"] for v in register["values"] if v.get("type") == "K")
    print(f"Kommuner: {len(kommuner)}")

    def en_kommun(kid):
        d = get_json(f"https://api.skolverket.se/skolenhetsregistret/v1/kommun/{kid}")
        # Kompakt format: [skolenhetskod, namn, status]
        enheter = [
            [s.get("Skolenhetskod", ""), s.get("Skolenhetsnamn", ""), s.get("Status", "")]
            for s in d.get("Skolenheter", [])
        ]
        return kid, enheter

    resultat = {}
    fel = []
    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
        for kid, enheter in pool.map(lambda k: _saker(en_kommun, k, fel), kommuner):
            if kid:
                resultat[kid] = enheter
    if fel:
        print(f"Varning: {len(fel)} kommuner misslyckades: {fel[:10]}")
    if len(resultat) < 250:
        raise RuntimeError(f"Bara {len(resultat)} kommuner hämtades, avbryter för att inte skriva över bra data")
    # En fil per län (data/skolor-01.json osv.) håller filerna små nog att
    # publicera och ladda snabbt; sajten hämtar bara valt läns fil.
    uppdaterad = now_iso()
    per_lan = {}
    for kid, enheter in resultat.items():
        per_lan.setdefault(kid[:2], {})[kid] = enheter
    for lan, kommuner_i_lan in sorted(per_lan.items()):
        write(f"skolor-{lan}.json", {
            "uppdaterad": uppdaterad,
            "kalla": "https://api.skolverket.se/skolenhetsregistret/v1/kommun/{id}",
            "kommuner": kommuner_i_lan,
        })
    print(f"Skolverket: {sum(len(v) for v in resultat.values())} skolenheter i {len(resultat)} kommuner")


def _saker(fn, arg, fel):
    try:
        return fn(arg)
    except Exception as e:  # en kommun får inte fälla hela hämtningen
        fel.append(f"{arg}: {e}")
        return None, []


if __name__ == "__main__":
    val = sys.argv[1] if len(sys.argv) > 1 else "alla"
    if val in ("alla", "kris"):
        hamta_kris()
    if val in ("alla", "skolor"):
        hamta_skolor()
    if val not in ("alla", "kris", "skolor"):
        sys.exit(f"Okänt argument: {val}. Använd kris, skolor eller inget argument.")
