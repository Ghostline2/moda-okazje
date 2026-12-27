import { XMLParser } from "npm:fast-xml-parser@5.2.5";

const PROJECT_URL = Deno.env.get("SUPABASE_URL") ?? "";
const KEY_MAP = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}");
const SERVICE_KEY = KEY_MAP.default ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const TABLE = "affiliate_feed_products";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-sync-secret",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json; charset=utf-8" },
  });
}

function dbHeaders(extra: Record<string, string> = {}) {
  return {
    apikey: SERVICE_KEY,
    Authorization: `Bearer ${SERVICE_KEY}`,
    "Content-Type": "application/json",
    ...extra,
  };
}

async function getConfig() {
  const response = await fetch(`${PROJECT_URL}/rest/v1/rpc/ghostline_feed_config`, {
    method: "POST",
    headers: dbHeaders(),
    body: "{}",
  });
  if (!response.ok) throw new Error(`Nie można odczytać konfiguracji feedów (HTTP ${response.status}).`);
  return await response.json();
}


function decodeXml(value: string): string {
  return value
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .trim();
}

function readTag(block: string, name: string): string {
  const re = new RegExp("<" + name + "\\b[^>]*>([\\s\\S]*?)</" + name + "\\s*>", "i");
  const match = block.match(re);
  return match ? decodeXml(match[1]) : "";
}

function readProperty(block: string, wanted: string): string {
  for (const match of block.matchAll(/<property\b([^>]*)>([\s\S]*?)<\/property>/gi)) {
    const name = match[1].match(/\bname\s*=\s*["']([^"']+)["']/i)?.[1] ?? "";
    if (name.toLowerCase() === wanted.toLowerCase()) return decodeXml(match[2]);
  }
  return "";
}

function parseMoney(value: string): number | null {
  if (!value) return null;
  let s = value.replace(/\s/g, "").replace(/[^0-9,.-]/g, "");
  if (!s) return null;
  if (s.includes(",") && s.includes(".")) {
    if (s.lastIndexOf(",") > s.lastIndexOf(".")) s = s.replace(/\./g, "").replace(",", ".");
    else s = s.replace(/,/g, "");
  } else if (s.includes(",")) s = s.replace(",", ".");
  const n = Number(s);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
}

function categoryFor(category: string, name: string, size: string): string {
  const s = (category + " " + name).toLowerCase();
  if (/skarpet|rękawic|rekawic|czapk|plecak|torb|akcesor/.test(s)) return "Akcesoria";
  const sizeText = size.replace(",", ".").trim();
  const numericSize = Number.parseFloat(sizeText);
  if (/sneaker|shoe|footwear|buty|obuwie|trainer|klapk|adilette|sandal|slide|boot/.test(s)
      || size.includes("/")
      || (Number.isFinite(numericSize) && numericSize >= 39 && numericSize <= 55)) return "Buty";
  if (/hoodie|sweatshirt|bluzy|bluza|fleece/.test(s)) return "Bluzy";
  if (/trouser|pants|jogger|spodnie|leggings|leggins/.test(s)) return "Spodnie";
  if (/jacket|coat|kurtka|parka|puffer/.test(s)) return "Kurtki";
  if (/t-shirt|tee|shirt|koszulka|top/.test(s)) return "Koszulki";
  if (/shorts|szorty|spodenki/.test(s)) return "Szorty";
  return "Odzież";
}

function cleanProductName(value: string, size: string): string {
  let name = value.replace(/^.*?\s\/\s/, "").trim();
  if (size && name.toLowerCase().endsWith(size.toLowerCase())) {
    name = name.slice(0, -size.length).trim();
  }
  return name
    .replace(/\s+(XXS|XS|S|M|L|XL|XXL|XXXL|2XL|3XL|4XL|SM|MD|LG)\s*$/i, "")
    .trim();
}

function normalizeBrand(value: string): string {
  const brand = value.trim();
  if (/^adidas(?:\s|$)/i.test(brand)) return "adidas";
  if (/^nike(?:\s|$)/i.test(brand)) return "Nike";
  if (/^under armour/i.test(brand)) return "Under Armour";
  if (/^jordan/i.test(brand)) return "Jordan";
  return brand;
}

function extractProducts(xml: string, shop: string) {
  const groups = new Map<string, { name: string; brand: string; category: string; image: string; offers: Record<string, unknown>[] }>();
  let offerCount = 0;
  for (const match of xml.matchAll(/<offer\b[^>]*>([\s\S]*?)<\/offer>/gi)) {
    offerCount++;
    const block = match[1];
    const id = readTag(block, "id") || readProperty(block, "ShopProductId");
    const rawName = readTag(block, "name") || readTag(block, "title");
    const size = readProperty(block, "Rozmiar") || readTag(block, "size");
    const name = cleanProductName(rawName, size);
    const price = parseMoney(readTag(block, "price"));
    const affiliateUrl = readTag(block, "url");
    const productUrl = readProperty(block, "ProductUrl") || affiliateUrl;
    const image = readProperty(block, "ImageOriginalUrl") || readTag(block, "image");
    const brand = normalizeBrand(readTag(block, "producer") || readProperty(block, "Producent"));
    const categoryRaw = readTag(block, "category") || readTag(block, "shopcategory") || readProperty(block, "ShopProductCategory");
    const color = readProperty(block, "Kolor") || readTag(block, "color") || readTag(block, "colour");
    const availability = readTag(block, "availability");
    const inStock = !availability || ["y", "1", "true", "available", "instock", "in stock"].includes(availability.toLowerCase());
    if (!name || !price || !productUrl || !inStock) continue;

    const modelId = id ? id.split("-")[0] : (brand.toLowerCase() + "|" + name.toLowerCase());
    const groupKey = "model:" + modelId;
    const group = groups.get(groupKey) ?? {
      name,
      brand,
      category: categoryFor(categoryRaw, name, size),
      image,
      offers: [],
    };
    if (!group.image && image) group.image = image;

    if (!group.offers.some((offer) => offer.url === productUrl && offer.size === size && offer.color === color)) {
      group.offers.push({
        shop,
        url: productUrl,
        aff: affiliateUrl || productUrl,
        price,
        image,
        color,
        size,
        sku: id,
        currency: "PLN",
        availability,
        price_status: "ok",
      });
    }
    groups.set(groupKey, group);
  }

  return [...groups.entries()].map(([groupKey, product]) => ({
    name: product.name,
    brand: product.brand,
    category: product.category,
    image: product.image,
    offers: product.offers,
    feed_group: groupKey,
    feed_offer_count: product.offers.length,
    feed_total_offers: offerCount,
  }));
}

async function syncSource(source: string, shop: string, feedUrl: string) {
  if (!feedUrl || !feedUrl.startsWith("https://xml.weben1.com/xml/")) {
    throw new Error("Brak prawidłowego adresu feedu.");
  }
  const response = await fetch(feedUrl, {
    headers: { "User-Agent": "GHOSTLINE-Catalog-Sync/1.0" },
    signal: AbortSignal.timeout(90000),
  });
  if (!response.ok) throw new Error(`Feed ${shop} zwrócił HTTP ${response.status}.`);
  const xml = await response.text();
  if (!xml || xml.length > 35_000_000) throw new Error(`Nieprawidłowy rozmiar feedu ${shop}.`);
  const products = extractProducts(xml, shop);
  if (!products.length) throw new Error(`Nie rozpoznano produktów w feedzie ${shop}; poprzedni katalog pozostawiono bez zmian.`);

  const batchId = crypto.randomUUID();
  const rows = products.map((product) => {
    const key = String(product.feed_group || product.name)
      .normalize("NFKD")
      .replace(/[^a-zA-Z0-9._-]+/g, "_")
      .slice(0, 180);
    delete (product as Record<string, unknown>).feed_group;
    delete (product as Record<string, unknown>).feed_offer_count;
    delete (product as Record<string, unknown>).feed_total_offers;
    return {
      id: `${source}:${key}`,
      source,
      product,
      sync_batch_id: batchId,
      updated_at: new Date().toISOString(),
    };
  });

  for (let i = 0; i < rows.length; i += 200) {
    const chunk = rows.slice(i, i + 200);
    const write = await fetch(`${PROJECT_URL}/rest/v1/${TABLE}?on_conflict=id`, {
      method: "POST",
      headers: dbHeaders({ Prefer: "resolution=merge-duplicates,return=minimal" }),
      body: JSON.stringify(chunk),
    });
    if (!write.ok) throw new Error(`Nie udało się zapisać katalogu ${shop} (HTTP ${write.status}).`);
  }

  const cleanup = await fetch(
    `${PROJECT_URL}/rest/v1/${TABLE}?source=eq.${encodeURIComponent(source)}&sync_batch_id=neq.${batchId}`,
    { method: "DELETE", headers: dbHeaders({ Prefer: "return=minimal" }) },
  );
  if (!cleanup.ok) throw new Error(`Nie udało się posprzątać starych produktów ${shop} (HTTP ${cleanup.status}).`);
  return { shop, products: rows.length };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (!PROJECT_URL || !SERVICE_KEY) return json({ error: "Brak konfiguracji Supabase." }, 500);

  try {
    if (req.method === "GET") {
      const rows: { product: unknown; updated_at: string }[] = [];
      for (let offset = 0; offset < 10000; offset += 1000) {
        const response = await fetch(
          `${PROJECT_URL}/rest/v1/${TABLE}?select=product,updated_at&order=updated_at.desc&limit=1000&offset=${offset}`,
          { headers: dbHeaders() },
        );
        if (!response.ok) return json({ error: "Nie udało się pobrać katalogu." }, 502);
        const page = await response.json();
        rows.push(...page);
        if (page.length < 1000) break;
      }
      return json({
        products: rows.map((row) => row.product),
        count: rows.length,
        updatedAt: rows[0]?.updated_at ?? null,
      });
    }

    if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
    const config = await getConfig();
    const supplied = req.headers.get("x-sync-secret") ?? "";
    if (!config.sync_token || supplied !== config.sync_token) return json({ error: "Unauthorized" }, 401);

    const results: Record<string, unknown>[] = [];
    const errors: Record<string, string>[] = [];
    const sources = [
      { source: "under_armour", shop: "Under Armour", url: config.under_armour },
      { source: "50style", shop: "50 Style", url: config.fifty_style },
    ];
    for (const item of sources) {
      try {
        results.push(await syncSource(item.source, item.shop, item.url));
      } catch (error) {
        errors.push({ shop: item.shop, error: error instanceof Error ? error.message : "Błąd synchronizacji." });
      }
    }
    return json({ ok: results.length > 0, synced: results, errors }, results.length > 0 ? 200 : 502);
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Błąd serwera." }, 500);
  }
});
