import json
import os
import re
import time
import datetime
import html as html_lib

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
MAX_CHANGE_RATIO = 0.70


def to_float(value):
    if value is None or isinstance(value, bool):
        return None
    s = str(value).replace("\xa0", "").replace(" ", "").strip()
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
        number = float(s)
        return number if MIN_PRICE <= number <= MAX_PRICE else None
    except (TypeError, ValueError):
        return None


def meta_value(page, key):
    patterns = [
        rf"<meta[^>]+(?:property|name)=['\"]{re.escape(key)}['\"][^>]+content=['\"]([^'\"]+)",
        rf"<meta[^>]+content=['\"]([^'\"]+)['\"][^>]+(?:property|name)=['\"]{re.escape(key)}['\"]",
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
    """Odczytuje wyłącznie jednoznaczne źródła bieżącej ceny; nie zgaduje z tekstu strony."""
    candidates = []

    # Metadane cenowe produktu — zwykle aktualna cena sprzedaży.
    for key in ("product:price:amount", "og:price:amount"):
        value = to_float(meta_value(page, key))
        if value is not None:
            candidates.append((1, value, key))

    # JSON-LD: akceptujemy wyłącznie konkretną ofertę Offer, nie AggregateOffer,
    # priceSpecification ani lowPrice (mogą oznaczać widełki lub inne ceny).
    def collect_offer(node):
        if isinstance(node, list):
            for item in node:
                collect_offer(item)
            return
        if not isinstance(node, dict):
            return
        types = node.get("@type", [])
        if isinstance(types, str):
            types = [types]
        types = [str(t).lower().split("/")[-1] for t in types]
        if "offer" in types:
            currency = str(node.get("priceCurrency", "")).upper()
            availability = str(node.get("availability", "")).lower()
            price = to_float(node.get("price"))
            if currency == "PLN" and "outofstock" not in availability and price is not None:
                candidates.append((2, price, "JSON-LD Offer"))
        for value in node.values():
            if isinstance(value, (dict, list)):
                collect_offer(value)

    script_pattern = r"""<script[^>]*type=["']application/ld\+json["'][^>]*>(.*?)</script>"""
    for match in re.finditer(script_pattern, page, re.I | re.S):
        try:
            collect_offer(json.loads(html_lib.unescape(match.group(1)).strip()))
        except (ValueError, TypeError):
            continue

    # itemprop=price jest użyteczne tylko wtedy, gdy podano PLN w tym samym elemencie.
    for match in re.finditer(
        r"""<[^>]*itemprop=["']price["'][^>]*>""",
        page, re.I
    ):
        tag = match.group(0)
        currency = re.search(r"""itemprop=["']priceCurrency["'][^>]*content=["']PLN["']""", page, re.I)
        value_match = re.search(r"""content=["']([^"']+)["']""", tag, re.I)
        if value_match and currency:
            value = to_float(value_match.group(1))
            if value is not None:
                candidates.append((3, value, "itemprop price PLN"))

    if not candidates:
        return None, None

    # Potwierdzenie wymaga zgodności co najmniej dwóch niezależnych rodzin danych:
    # metadane produktu, JSON-LD Offer i itemprop. Sam OG/meta nie wystarcza.
    by_price = {}
    for _, value, source in candidates:
        family = "meta" if source in ("product:price:amount", "og:price:amount") else (
            "jsonld" if source == "JSON-LD Offer" else "itemprop"
        )
        by_price.setdefault(round(value, 2), set()).add(family)

    confirmed = [(price, families) for price, families in by_price.items() if len(families) >= 2]
    if len(confirmed) != 1:
        return None, "brak dwóch zgodnych, niezależnych źródeł ceny" if not confirmed else "sprzeczne źródła cen"
    price, families = confirmed[0]
    return price, "potwierdzone: " + " + ".join(sorted(families))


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
        for offer in product.get("offers", []):
            url = offer.get("url", "").strip()
            total += 1
            offer["last_attempt_at"] = checked_at

            if not url.startswith(("https://", "http://")):
                offer["price_status"] = "invalid_url"
                offer["last_error"] = "Brak poprawnego adresu URL"
                failed += 1
                continue

            page, status = fetch(url)
            # Jeśli nazwa zawiera kod producenta, strona musi zawierać ten sam kod.
            code_match = re.search(r"\\b[A-Z0-9]{2,}-[A-Z0-9-]{2,}\\b", product.get("name", "").upper())
            code_ok = not code_match or (page is not None and code_match.group(0) in page.upper())
            price, source = extract_price(page) if page and code_ok else (None, None)
            if page and not code_ok:
                status = "kod produktu nie zgadza się ze stroną"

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
            offer["last_checked"] = checked_at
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
                    f"GHOSTLINE: -{percent}%\n{product.get('name', '')}\n"
                    f"{old_price:.2f} -> {price:.2f} zł ({offer.get('shop', '')})\n{url}"
                )

            print(f"OK    {offer.get('shop', '?')} | {product.get('name', '')[:45]} | {price:.2f} PLN [{source}]")
            updated += 1
            time.sleep(2)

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

    print(f"GHOSTLINE: sprawdzono {total} ofert; poprawne: {updated}; brak odczytu: {failed}; do kontroli: {review}.")
    summary_path = os.environ.get("GITHUB_STEP_SUMMARY")
    if summary_path:
        with open(summary_path, "a", encoding="utf-8") as file:
            file.write("## Raport aktualizacji cen\n\n")
            file.write(f"- Sprawdzone oferty: **{total}**\n")
            file.write(f"- Odczytane ceny: **{updated}**\n")
            file.write(f"- Brak odczytu: **{failed}**\n")
            file.write(f"- Wymagają kontroli: **{review}**\n")


if __name__ == "__main__":
    main()
