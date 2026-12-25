import json
import os
import re
import time
import datetime
import html as html_lib
from email.utils import parsedate_to_datetime

import requests

HEADERS = {
    "User-Agent": "GHOSTLINE-price-checker/1.0 (contact: repository owner)",
    "Accept": "text/html,application/xhtml+xml,application/ld+json;q=0.9,*/*;q=0.8",
    "Accept-Language": "pl-PL,pl;q=0.9,en;q=0.8",
}
SESSION = requests.Session()
SESSION.headers.update(HEADERS)
TIMEOUT = (8, 20)
MIN_PRICE = 1.0
MAX_PRICE = 10000.0
ALERT_DROP = 0.10
# Duże skoki są zapisywane jako wymagające kontroli, a nie automatycznie publikowane.
MAX_CHANGE_RATIO = 0.70


def to_float(value):
    if value is None or isinstance(value, bool):
        return None
    s = str(value).replace("\\xa0", "").replace(" ", "").strip()
    if not s:
        return None
    if "," in s and "." in s:
        # W polskich cenach kropka/ przecinek może być separatorem tysięcy.
        if s.rfind(",") > s.rfind("."):
            s = s.replace(".", "").replace(",", ".")
        else:
            s = s.replace(",", "")
    else:
        s = s.replace(",", ".")
    try:
        number = float(s)
        return number if MIN_PRICE <= number <= MAX_PRICE else None
    except (TypeError, ValueError):
        return None


def meta_value(page, key):
    patterns = [
        rf'<meta[^>]+(?:property|name)=["\\']{re.escape(key)}["\\'][^>]+content=["\\']([^"\\']+)',
        rf'<meta[^>]+content=["\\']([^"\\']+)["\\'][^>]+(?:property|name)=["\\']{re.escape(key)}["\\']',
    ]
    for pattern in patterns:
        match = re.search(pattern, page, re.I)
        if match:
            return html_lib.unescape(match.group(1)).strip()
    return None


def walk_jsonld(node, candidates):
    if isinstance(node, list):
        for item in node:
            walk_jsonld(item, candidates)
        return
    if not isinstance(node, dict):
        return

    types = node.get("@type", [])
    if isinstance(types, str):
        types = [types]
    types = [str(t).lower() for t in types]

    if any(t.endswith("offer") or t.endswith("aggregateoffer") for t in types):
        currency = str(node.get("priceCurrency", "PLN")).upper()
        availability = str(node.get("availability", "")).lower()
        if currency in ("PLN", "ZŁ", "") and "outofstock" not in availability:
            # Zwykła oferta ma pierwszeństwo przed widełkami AggregateOffer.
            raw = node.get("price")
            source = "JSON-LD Offer"
            if raw is None and any(t.endswith("aggregateoffer") for t in types):
                raw = node.get("lowPrice")
                source = "JSON-LD AggregateOffer lowPrice"
            price = to_float(raw)
            if price is not None:
                candidates.append((2, price, source))

        spec = node.get("priceSpecification")
        if isinstance(spec, dict):
            spec_currency = str(spec.get("priceCurrency", "PLN")).upper()
            spec_price = to_float(spec.get("price"))
            if spec_price and spec_currency in ("PLN", "ZŁ", ""):
                candidates.append((2, spec_price, "JSON-LD priceSpecification"))

    for value in node.values():
        if isinstance(value, (dict, list)):
            walk_jsonld(value, candidates)


def extract_price(page):
    candidates = []

    # Metadane produktu – zwykle zawierają cenę bieżącą.
    for key in ("product:price:amount", "og:price:amount"):
        value = to_float(meta_value(page, key))
        if value:
            candidates.append((1, value, key))

    # JSON-LD: Product -> offers -> Offer/AggregateOffer.
    for match in re.finditer(
        r'<script[^>]*type=["\\']application/ld\\+json["\\'][^>]*>(.*?)</script>',
        page, re.I | re.S
    ):
        raw = html_lib.unescape(match.group(1)).strip()
        try:
            walk_jsonld(json.loads(raw), candidates)
        except (ValueError, TypeError):
            continue

    # itemprop price, także gdy atrybuty są w innej kolejności.
    for pattern in (
        r'<[^>]+itemprop=["\\']price["\\'][^>]+content=["\\']([^"\\']+)',
        r'<[^>]+content=["\\']([^"\\']+)["\\'][^>]+itemprop=["\\']price["\\']',
    ):
        for match in re.finditer(pattern, page, re.I):
            value = to_float(match.group(1))
            if value:
                candidates.append((2, value, "itemprop price"))

    # Jawne pola promocyjne w osadzonym JSON.
    for key in ("salePrice", "finalPrice", "currentPrice", "specialPrice"):
        pattern = rf'["\\']{key}["\\']\\s*:\\s*["\\']?([0-9]+(?:[.,][0-9]{{1,2}})?)'
        for match in re.finditer(pattern, page, re.I):
            value = to_float(match.group(1))
            if value:
                candidates.append((2, value, "JSON " + key))

    # Czytelna cena obok słowa „Aktualna cena” / „Cena”.
    visible_patterns = (
        (r'(?:aktualna cena|cena promocyjna|nasza cena)\\s*[:：]?\\s*(?:<[^>]*>\\s*){0,3}([0-9][0-9\\s\\u00a0]*(?:[,.][0-9]{2}))\\s*(?:zł|PLN)', "widoczna cena promocyjna"),
        (r'([0-9][0-9\\s\\u00a0]*(?:[,.][0-9]{2}))\\s*(?:zł|PLN)', "widoczna cena z walutą"),
    )
    for index, (pattern, source) in enumerate(visible_patterns):
        match = re.search(pattern, page, re.I)
        if match:
            value = to_float(match.group(1))
            if value:
                candidates.append((3 if index == 0 else 4, value, source))

    if not candidates:
        return None, None

    # Priorytet źródła, potem cena – nie bierzemy przypadkowego „price” z dowolnego JSON.
    candidates.sort(key=lambda item: (item[0], item[1]))
    _, price, source = candidates[0]
    return round(price, 2), source


def fetch(url):
    try:
        response = SESSION.get(url, timeout=TIMEOUT, allow_redirects=True)
        if response.status_code in (403, 404, 410, 429):
            return None, f"HTTP {response.status_code}"
        if response.status_code >= 500:
            return None, f"HTTP {response.status_code}"
        response.raise_for_status()
        if "text/html" not in response.headers.get("Content-Type", "").lower():
            return None, "odpowiedź nie jest HTML"
        return response.text, "OK"
    except requests.RequestException as error:
        return None, f"{type(error).__name__}: {error}"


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
        print(f"TELEGRAM ERROR: {error}")


def main():
    today = datetime.date.today().isoformat()
    checked_at = datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds")
    with open("products.json", encoding="utf-8") as file:
        products = json.load(file)
    try:
        with open("history.json", encoding="utf-8") as file:
            history = json.load(file)
    except (OSError, ValueError):
        history = {}

    total = updated = failed = review = 0
    for product in products:
        offers = product.get("offers", [])
        for offer in offers:
            url = offer.get("url", "").strip()
            if not url.startswith(("https://", "http://")):
                offer["price_status"] = "invalid_url"
                offer["last_checked"] = checked_at
                offer["last_error"] = "Brak poprawnego adresu URL"
                failed += 1
                total += 1
                continue

            total += 1
            page, status = fetch(url)
            offer["last_checked"] = checked_at
            price, source = extract_price(page) if page else (None, None)

            if price is None:
                offer["price_status"] = "not_found"
                offer["last_error"] = status if not page else "Nie znaleziono wiarygodnej ceny w HTML"
                print(f"BRAK  {offer.get('shop', '?')} | {product.get('name', '')[:45]} | {offer['last_error']}")
                failed += 1
                time.sleep(2)
                continue

            old_price = to_float(offer.get("price"))
            if old_price and abs(price - old_price) / old_price > MAX_CHANGE_RATIO:
                offer["price_status"] = "review"
                offer["last_error"] = f"Podejrzana zmiana: {old_price:.2f} -> {price:.2f} PLN"
                offer["detected_price"] = price
                offer["detected_price_source"] = source
                print(f"KONTROLA {offer.get('shop', '?')} | {product.get('name', '')[:40]} | {offer['last_error']}")
                review += 1
                time.sleep(2)
                continue

            offer["price"] = price
            offer["price_status"] = "ok"
            offer["price_source"] = source
            offer.pop("last_error", None)
            offer.pop("detected_price", None)
            offer.pop("detected_price_source", None)

            price_history = history.setdefault(url, {})
            price_history[today] = price
            for day in sorted(price_history)[:-90]:
                del price_history[day]

            if old_price and price < old_price * (1 - ALERT_DROP):
                percent = round((old_price - price) / old_price * 100)
                notify(
                    f"🔻 GHOSTLINE: -{percent}%\n{product.get('name', '')}\n"
                    f"{old_price:.2f} -> {price:.2f} zł ({offer.get('shop', '')})\n{url}"
                )

            print(f"OK    {offer.get('shop', '?')} | {product.get('name', '')[:45]} | {price:.2f} PLN [{source}]")
            updated += 1
            time.sleep(2)  # spokojne tempo; nie obchodzimy blokad ani limitów.

    # Zestawienie najtańszych ofert jest wyliczane z wszystkich poprawnie odczytanych sklepów.
    for product in products:
        valid = [
            to_float(offer.get("price"))
            for offer in product.get("offers", [])
            if offer.get("price_status") == "ok" and to_float(offer.get("price"))
        ]
        if valid:
            product["lowest_checked_price"] = min(valid)
            product["offers_checked_at"] = checked_at

    with open("products.json", "w", encoding="utf-8") as file:
        json.dump(products, file, ensure_ascii=False, indent=2)
        file.write("\n")
    with open("history.json", "w", encoding="utf-8") as file:
        json.dump(history, file, ensure_ascii=False, indent=1, sort_keys=True)
        file.write("\n")

    summary = (
        f"GHOSTLINE: sprawdzono {total} ofert; poprawne: {updated}; "
        f"brak odczytu: {failed}; do kontroli: {review}."
    )
    print(summary)
    if os.environ.get("GITHUB_STEP_SUMMARY"):
        with open(os.environ["GITHUB_STEP_SUMMARY"], "a", encoding="utf-8") as file:
            file.write("## Raport aktualizacji cen\n\n")
            file.write(f"- Sprawdzone oferty: **{total}**\n")
            file.write(f"- Odczytane ceny: **{updated}**\n")
            file.write(f"- Brak odczytu: **{failed}**\n")
            file.write(f"- Wymagają kontroli: **{review}**\n")


if __name__ == "__main__":
    main()
