"""Dodaje produkty z list Nike PL: tylko takie, dla ktorych strona produktu podaje cene i zdjecie."""
import datetime
import json
import re
import time

import update_prices as u

LIMIT = 350
BASE = "https://www.nike.com/pl/w/"
LISTS = [
    ("mezczyzni-lifestyle-buty-13jrmznik1zy7ok", "Buty", "Męskie"),
    ("mezczyzni-bluzy-z-kapturem-45iarznik1", "Bluzy", "Męskie"),
    ("mezczyzni-joggery-spodnie-dresowe-3f2r7zaepf0znik1", "Spodnie", "Męskie"),
    ("mezczyzni-kurtki-i-bezrekawniki-50r7yznik1", "Kurtki", "Męskie"),
    ("nowosci-kobiety-lifestyle-buty-13jrmz3n82yz5e1x6zy7ok", "Buty", "Damskie"),
    ("mezczyzni-bluzy-i-swetry-6riveznik1", "Bluzy", "Męskie"),
    ("mezczyzni-jordan-bluzy-z-kapturem-37eefz45iarznik1", "Bluzy", "Męskie"),
    ("lifestyle-buty-13jrmzy7ok", "Buty", "Unisex"),
]
LINK = re.compile(r"/pl/t/[A-Za-z0-9\-_%]+/([A-Z0-9]{6}-\d{3})")


def links(page):
    """{kod modelu: adres} w kolejnosci z listy."""
    found = {}
    for match in LINK.finditer(page.replace("\\u002F", "/")):
        found.setdefault(match.group(1), "https://www.nike.com" + match.group(0))
    return found


def title(page):
    parser = u.PageData()
    parser.feed(page)
    raw = (parser.meta.get("og:title") or [""])[0]
    return re.sub(r"\s*[.|]\s*Nike(\.com)?( PL)?\s*$", "", raw).strip()


def main():
    now = datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds")
    with open("products.json", encoding="utf-8") as f:
        products = json.load(f)
    queue = []
    for slug, category, gender in LISTS:
        page, status = u.fetch(BASE + slug)
        found = links(page) if page else {}
        print(f"LISTA | {slug} | {status} | {len(found)} linkow")
        queue.append([(code, url, category, gender) for code, url in found.items()])

    added = joined = 0
    seen = set()
    # po jednym z kazdej listy, zeby kategorie byly wymieszane
    for i in range(max((len(q) for q in queue), default=0)):
        for q in queue:
            if i >= len(q) or added + joined >= LIMIT:
                continue
            code, url, category, gender = q[i]
            if code in seen:
                continue
            seen.add(code)
            same = [p for p in products if code.lower() in (p.get("name", "") + " ".join(o.get("url", "") for o in p["offers"])).lower()]
            if any("nike.com" in o.get("url", "") for p in same for o in p["offers"]):
                continue
            page, status = u.fetch(url)
            time.sleep(1)
            if not page:
                print(f"BRAK | {code} | {status}")
                continue
            price, source, regular = u.extract_price(page)
            if price is None:
                print(f"BRAK | {code} | {source}")
                continue
            offer = {"shop": "Nike", "url": url, "price": price, "price_status": "ok",
                     "price_source": source, "last_checked": now, "last_attempt_at": now}
            if regular:
                offer["regular_price"] = regular
            if same:
                # ten sam kod modelu juz jest w katalogu: drugi sklep do porownania
                for p in same:
                    p["offers"].append(dict(offer))
                joined += 1
                continue
            name, image = title(page), u.extract_image(page, url)
            if not name or not image:
                print(f"BRAK | {code} | brak nazwy lub zdjecia")
                continue
            products.append({"name": f"{name} {code}", "category": category,
                             "brand": "Jordan" if "Jordan" in name else "Nike",
                             "gender": gender, "image": image, "offers": [offer]})
            added += 1

    with open("products.json", "w", encoding="utf-8") as f:
        json.dump(products, f, ensure_ascii=False, indent=2)
        f.write("\n")
    print(f"IMPORT: dodane {added}, polaczone z istniejacymi {joined}, razem produktow {len(products)}")


if __name__ == "__main__":
    main()
