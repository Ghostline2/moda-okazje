import json
import os
import re
import time
import datetime
import csv
import gzip
import io
import html as html_lib
from html.parser import HTMLParser
from urllib.parse import urlparse, urljoin

import requests

HEADERS = {
    "User-Agent": "Mozilla/5.0 (compatible; GHOSTLINE-price-checker/2.0; +https://github.com/Ghostline2/moda-okazje)",
    "Accept": "text/html,application/xhtml+xml,application/ld+json;q=0.9,*/*;q=0.8",
    "Accept-Language": "pl-PL,pl;q=0.9,en;q=0.8",
}
TIMEOUT = (8, 12)
MIN_PRICE = 1.0
MAX_PRICE = 10000.0
ALERT_DROP = 0.10
MAX_CHANGE_RATIO = 0.70
# po tylu timeoutach z rzedu pomijamy reszte ofert sklepu, zeby przebieg zdazyl sie zapisac
MAX_TIMEOUTS = 5
TIMEOUT_MSG = "przekroczono limit czasu odpowiedzi"
SESSION = requests.Session()
SESSION.headers.update(HEADERS)


def number(value):
    if value is None or isinstance(value, bool):
        return None
    s = str(value).replace("\xa0", "").replace("\u202f", "").replace(" ", "").strip()
    s = re.sub(r"[^0-9,\.]", "", s)
    if not s:
        return None
    if "," in s and "." in s:
        if s.rfind(",") > s.rfind("."):
            s = s.replace(".", "").replace(",", ".")
        else:
            s = s.replace(",", "")
    else:
        s = s.replace(",", ".")
    try:
        n = float(s)
        return round(n, 2) if MIN_PRICE <= n <= MAX_PRICE else None
    except ValueError:
        return None


class PageData(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.meta = {}
        self.micro = {}
        self.jsonld = []
        self._script = False
        self._script_type = ""
        self._script_data = []
        self.text_parts = []

    def handle_starttag(self, tag, attrs):
        a = {k.lower(): v for k, v in attrs if k}
        if tag.lower() == "meta":
            key = (a.get("property") or a.get("name") or a.get("itemprop") or "").lower()
            value = a.get("content")
            if key and value:
                self.meta.setdefault(key, []).append(value.strip())
                self.micro.setdefault(key, []).append(value.strip())
        if a.get("itemprop") and a.get("content"):
            self.micro.setdefault(a["itemprop"].lower(), []).append(a["content"].strip())
        if tag.lower() == "script" and "ld+json" in (a.get("type") or "").lower():
            self._script = True
            self._script_type = a.get("type", "")
            self._script_data = []

    def handle_data(self, data):
        if self._script:
            self._script_data.append(data)
        else:
            clean = data.strip()
            if clean:
                self.text_parts.append(clean)

    def handle_endtag(self, tag):
        if tag.lower() == "script" and self._script:
            raw = "".join(self._script_data).strip()
            if raw:
                try:
                    self.jsonld.append(json.loads(raw))
                except (ValueError, TypeError):
                    pass
            self._script = False
            self._script_data = []


def types_of(node):
    value = node.get("@type", []) if isinstance(node, dict) else []
    return [str(x).rsplit("/", 1)[-1].lower() for x in (value if isinstance(value, list) else [value])]


def walk(node):
    if isinstance(node, list):
        for item in node:
            yield from walk(item)
    elif isinstance(node, dict):
        yield node
        for value in node.values():
            if isinstance(value, (dict, list)):
                yield from walk(value)


def extract_image(page, base_url):
    """Pobiera prawdziwy adres zdjęcia z publicznych metadanych strony produktu."""
    parser = PageData()
    parser.feed(page)
    candidates = []
    for key in ("og:image", "twitter:image", "twitter:image:src", "image"):
        candidates.extend(parser.meta.get(key, []))
    for payload in parser.jsonld:
        for node in walk(payload):
            if "product" not in types_of(node):
                continue
            image = node.get("image")
            if isinstance(image, str):
                candidates.append(image)
            elif isinstance(image, dict):
                candidates.extend([image.get("url"), image.get("contentUrl")])
            elif isinstance(image, list):
                for item in image:
                    if isinstance(item, str):
                        candidates.append(item)
                    elif isinstance(item, dict):
                        candidates.extend([item.get("url"), item.get("contentUrl")])
    for candidate in candidates:
        if not isinstance(candidate, str) or not candidate.strip():
            continue
        image_url = urljoin(base_url, candidate.strip())
        if urlparse(image_url).scheme in ("http", "https"):
            return image_url
    return None


def extract_price(page):
    parser = PageData()
    parser.feed(page)
    candidates = []
    regular_candidates = []

    # JSON-LD: aktywna cena oraz opcjonalna cena przekreślona.
    for payload in parser.jsonld:
        for node in walk(payload):
            if "offer" not in types_of(node):
                continue
            currency = str(node.get("priceCurrency", "")).upper()
            availability = str(node.get("availability", "")).lower()
            if currency != "PLN" or any(x in availability for x in ("outofstock", "soldout", "discontinued")):
                continue
            price = number(node.get("price"))
            if price is not None:
                candidates.append((price, "JSON-LD Offer"))
            specs = node.get("priceSpecification", [])
            specs = specs if isinstance(specs, list) else [specs]
            for spec in specs:
                if not isinstance(spec, dict):
                    continue
                spec_currency = str(spec.get("priceCurrency") or currency).upper()
                price_type = str(spec.get("priceType", "")).lower()
                spec_price = number(spec.get("price"))
                if spec_currency != "PLN" or spec_price is None:
                    continue
                if any(mark in price_type for mark in ("strikethroughprice", "listprice", "regularprice")):
                    regular_candidates.append(spec_price)
                elif price is None:
                    candidates.append((spec_price, "JSON-LD PriceSpecification"))

    # Jawne metadane produktu. Wymagamy podanej waluty PLN.
    currencies = parser.meta.get("product:price:currency", []) + parser.meta.get("og:price:currency", [])
    if any(str(x).strip().upper() in ("PLN", "ZŁ", "PLN ") for x in currencies):
        for key in ("product:price:amount", "og:price:amount"):
            for raw in parser.meta.get(key, []):
                value = number(raw)
                if value is not None:
                    candidates.append((value, "metadane ceny + PLN"))

    # Microdata: cena oraz waluta muszą być jawnie oznaczone.
    micro_currencies = parser.micro.get("pricecurrency", [])
    if any(str(x).strip().upper() == "PLN" for x in micro_currencies):
        for raw in parser.micro.get("price", []):
            value = number(raw)
            if value is not None:
                candidates.append((value, "microdata price + PLN"))

    # Fallback dla sklepów, które pokazują cenę jako zwykły tekst strony,
    # bez JSON-LD i metadanych. Akceptujemy tylko jedną unikalną kwotę z PLN/zł.
    if not candidates:
        visible_text = " ".join(parser.text_parts)
        amount = r"(?:\d{1,3}(?:[ .\u00a0\u202f]\d{3})+|\d+)(?:[,.]\d{2})?"
        pattern = rf"(?<!\w)({amount})\s*(?:zł|PLN)(?!\w)|(?:zł|PLN)\s*({amount})(?!\w)"
        visible_prices = set()
        for match in re.finditer(pattern, visible_text, flags=re.IGNORECASE):
            raw = match.group(1) or match.group(2)
            value = number(raw)
            if value is not None:
                visible_prices.add(round(value, 2))
        if len(visible_prices) == 1:
            candidates.append((visible_prices.pop(), "widoczny tekst strony + PLN"))

    if not candidates:
        return None, "strona nie udostępnia obsługiwanej, jednoznacznej ceny PLN", None

    distinct = {round(value, 2) for value, _ in candidates}
    if len(distinct) != 1:
        return None, "źródła strony podają różne ceny", None
    price = distinct.pop()
    regular_distinct = {round(value, 2) for value in regular_candidates if value > price}
    regular_price = regular_distinct.pop() if len(regular_distinct) == 1 else None
    sources = sorted({source for value, source in candidates if round(value, 2) == price})
    return price, " / ".join(sources), regular_price


def fetch(url):
    try:
        response = SESSION.get(url, timeout=TIMEOUT, allow_redirects=True)
        if response.status_code in (401, 403, 404, 410, 429):
            return None, f"HTTP {response.status_code}"
        response.raise_for_status()
        if "text/html" not in response.headers.get("Content-Type", "").lower():
            return None, "odpowiedź nie jest stroną HTML"
        return response.text, "OK"
    except requests.Timeout:
        return None, TIMEOUT_MSG
    except requests.RequestException as error:
        return None, f"błąd połączenia: {type(error).__name__}"


def notify(message):
    token = os.environ.get("TELEGRAM_TOKEN")
    chat_id = os.environ.get("TELEGRAM_CHAT_ID")
    if not token or not chat_id:
        return
    try:
        response = requests.post(
            f"https://api.telegram.org/bot{token}/sendMessage",
            json={"chat_id": chat_id, "text": message, "disable_web_page_preview": True},
            timeout=15,
        )
        if not response.ok:
            print(f"TELEGRAM ERROR: HTTP {response.status_code}")
    except requests.RequestException as error:
        print(f"TELEGRAM ERROR: {type(error).__name__}")


def url_key(url):
    """Ten sam produkt niezaleznie od www, parametrow i koncowego ukosnika."""
    parts = urlparse((url or "").strip())
    host = parts.netloc.lower()
    return (host[4:] if host.startswith("www.") else host) + parts.path.rstrip("/").lower()


def parse_feed(raw):
    """Plik produktow Awin (CSV, czesto spakowany gzip) -> {klucz adresu: (cena, link afiliacyjny)}."""
    if raw[:2] == b"\x1f\x8b":
        raw = gzip.decompress(raw)
    prices = {}
    for row in csv.DictReader(io.StringIO(raw.decode("utf-8-sig", errors="replace"))):
        if (row.get("currency") or "").strip().upper() != "PLN":
            continue
        if (row.get("in_stock") or "").strip() == "0":
            continue
        price = number(row.get("search_price"))
        link = row.get("merchant_deep_link")
        if price is None or not link:
            continue
        key = url_key(link)
        # kilka rozmiarow pod jednym adresem: bierzemy najnizsza cene
        if key not in prices or price < prices[key][0]:
            prices[key] = (price, (row.get("aw_deep_link") or "").strip())
    return prices


def load_feed():
    url = os.environ.get("AWIN_FEED_URL")
    if not url:
        return {}
    try:
        response = requests.get(url, timeout=120)
        response.raise_for_status()
        prices = parse_feed(response.content)
        print(f"AWIN: wczytano {len(prices)} produktow")
        return prices
    except (requests.RequestException, OSError, csv.Error) as error:
        # adres zawiera prywatny klucz, wiec nie wypisujemy go w logu
        print(f"AWIN ERROR: {type(error).__name__}")
        return {}


def main():
    feed = load_feed()
    checked_at = datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds")
    today = datetime.datetime.now(datetime.timezone.utc).date().isoformat()

    with open("products.json", encoding="utf-8") as f:
        products = json.load(f)
    try:
        with open("history.json", encoding="utf-8") as f:
            history = json.load(f)
    except (OSError, ValueError):
        history = {}

    total = updated = failed = review = 0
    by_shop = {}
    timeouts = {}

    for product in products:
        for offer in product.get("offers", []):
            total += 1
            shop = offer.get("shop", urlparse(offer.get("url", "")).netloc or "nieznany")
            stats = by_shop.setdefault(shop, {"ok": 0, "fail": 0})
            url = (offer.get("url") or "").strip()
            offer["last_attempt_at"] = checked_at

            if not url.startswith(("https://", "http://")):
                offer["price_status"] = "invalid_url"
                offer["last_error"] = "Nieprawidłowy adres URL"
                failed += 1
                stats["fail"] += 1
                continue

            host = urlparse(url).netloc
            if url_key(url) not in feed and timeouts.get(host, 0) >= MAX_TIMEOUTS:
                offer["price_status"] = "not_found"
                offer["last_error"] = "sklep nie odpowiada botowi"
                failed += 1
                stats["fail"] += 1
                continue

            from_feed = feed.get(url_key(url))
            if from_feed:
                page, fetch_status = None, "OK"
                if from_feed[1]:
                    offer["aff"] = from_feed[1]
            else:
                page, fetch_status = fetch(url)
                timeouts[host] = timeouts.get(host, 0) + 1 if fetch_status == TIMEOUT_MSG else 0
            if page and not product.get("image"):
                discovered_image = extract_image(page, url)
                if discovered_image:
                    product["image"] = discovered_image
                    print(f"ZDJĘCIE OK | {shop} | {product.get('name', '')[:48]}")
            price, source, regular_price = extract_price(page) if page else (None, None, None)
            if from_feed:
                price, source = from_feed[0], "plik produktow Awin"

            if price is None:
                offer["price_status"] = "not_found"
                offer["last_error"] = fetch_status if page is None else source
                print(f"BRAK | {shop} | {product.get('name', '')[:48]} | {offer['last_error']}")
                failed += 1
                stats["fail"] += 1
                time.sleep(1)
                continue

            old_price = number(offer.get("price"))
            if old_price is not None and abs(price - old_price) / old_price > MAX_CHANGE_RATIO:
                offer["price_status"] = "review"
                offer["last_error"] = f"Duża zmiana ceny: {old_price:.2f} -> {price:.2f} PLN"
                offer["detected_price"] = price
                offer["detected_price_source"] = source
                print(f"KONTROLA | {shop} | {offer['last_error']}")
                review += 1
                stats["fail"] += 1
                time.sleep(1)
                continue

            offer["price"] = price
            offer["price_status"] = "ok"
            offer["last_checked"] = checked_at
            offer["price_source"] = source
            if regular_price is not None and regular_price > price:
                offer["regular_price"] = regular_price
            else:
                offer.pop("regular_price", None)
            offer.pop("last_error", None)
            offer.pop("detected_price", None)
            offer.pop("detected_price_source", None)

            history_for_url = history.setdefault(url, {})
            history_for_url[today] = price
            for day in sorted(history_for_url)[:-90]:
                del history_for_url[day]

            if old_price is not None and price < old_price * (1 - ALERT_DROP):
                percent = round((old_price - price) / old_price * 100)
                notify(
                    f"GHOSTLINE: spadek ceny o {percent}%\n{product.get('name', '')}\n"
                    f"{old_price:.2f} -> {price:.2f} zł ({shop})\n{url}"
                )

            print(f"OK | {shop} | {product.get('name', '')[:48]} | {price:.2f} PLN | {source}")
            updated += 1
            stats["ok"] += 1
            if not from_feed:
                time.sleep(1)

    with open("products.json", "w", encoding="utf-8") as f:
        json.dump(products, f, ensure_ascii=False, indent=2)
        f.write("\n")
    with open("history.json", "w", encoding="utf-8") as f:
        json.dump(history, f, ensure_ascii=False, indent=1, sort_keys=True)
        f.write("\n")

    print(f"\nGHOSTLINE: {total} ofert | poprawne: {updated} | błędy: {failed} | do kontroli: {review}")
    for shop, stats in sorted(by_shop.items()):
        print(f"SKLEP | {shop}: {stats['ok']} OK, {stats['fail']} bez odczytu")

    summary = os.environ.get("GITHUB_STEP_SUMMARY")
    if summary:
        with open(summary, "a", encoding="utf-8") as f:
            f.write("## Raport aktualizacji cen\n\n")
            f.write(f"- Sprawdzone oferty: **{total}**\n")
            f.write(f"- Odczytane ceny: **{updated}**\n")
            f.write(f"- Brak odczytu: **{failed}**\n")
            f.write(f"- Do ręcznej kontroli: **{review}**\n\n")
            f.write("| Sklep | Odczytane | Błędy |\n|---|---:|---:|\n")
            for shop, stats in sorted(by_shop.items()):
                f.write(f"| {shop} | {stats['ok']} | {stats['fail']} |\n")


if __name__ == "__main__":
    main()
