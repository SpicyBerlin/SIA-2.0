const DEFAULT_SEARCH_URL = "https://api.stockx.com/v2/catalog/search";

export default async function handler(request, response) {
  setCorsHeaders(response);

  if (request.method === "OPTIONS") {
    response.status(204).end();
    return;
  }

  if (request.method !== "GET") {
    response.status(405).json({ error: "Method not allowed" });
    return;
  }

  const apiKey = process.env.STOCKX_API_KEY;
  if (!apiKey) {
    response.status(500).json({ error: "Missing STOCKX_API_KEY environment variable" });
    return;
  }

  const barcode = clean(request.query.barcode);
  const sku = clean(request.query.sku);
  const q = clean(request.query.q);
  const searchTerm = barcode || sku || q;

  if (!searchTerm) {
    response.status(400).json({ error: "Missing barcode, sku or q" });
    return;
  }

  try {
    const stockxPayload = await searchStockx(searchTerm, apiKey);
    const normalized = normalizeStockxPayload(stockxPayload, { barcode, sku, q: searchTerm });
    response.status(200).json(normalized);
  } catch (error) {
    response.status(502).json({
      error: "StockX lookup failed",
      detail: error.message,
    });
  }
}

async function searchStockx(searchTerm, apiKey) {
  const searchUrl = process.env.STOCKX_CATALOG_SEARCH_URL || DEFAULT_SEARCH_URL;
  const searchParam = process.env.STOCKX_SEARCH_PARAM || "query";
  const url = new URL(searchUrl);
  url.searchParams.set(searchParam, searchTerm);

  const response = await fetch(url, {
    headers: stockxHeaders(apiKey),
  });

  const text = await response.text();
  let payload;
  try {
    payload = text ? JSON.parse(text) : {};
  } catch {
    payload = { raw: text };
  }

  if (!response.ok) {
    throw new Error(`StockX HTTP ${response.status}: ${JSON.stringify(payload).slice(0, 240)}`);
  }

  return payload;
}

function stockxHeaders(apiKey) {
  const authHeader = process.env.STOCKX_AUTH_HEADER || "x-api-key";
  const headers = {
    accept: "application/json",
    "content-type": "application/json",
    "user-agent": "SIA/1.0",
  };

  if (authHeader.toLowerCase() === "authorization") {
    const scheme = process.env.STOCKX_AUTH_SCHEME || "Bearer";
    headers.authorization = `${scheme} ${apiKey}`;
  } else {
    headers[authHeader] = apiKey;
  }

  return headers;
}

function normalizeStockxPayload(payload, identifiers) {
  const product = firstProduct(payload);
  const market = product.market || product.marketData || product.market_data || {};
  const variants = product.variants || product.children || product.sizes || [];
  const variant = variants[0] || {};

  return {
    product,
    sku:
      product.sku ||
      product.styleId ||
      product.style_id ||
      product.styleNumber ||
      identifiers.sku ||
      "",
    barcode:
      product.barcode ||
      product.upc ||
      product.gtin ||
      variant.barcode ||
      variant.upc ||
      identifiers.barcode ||
      "",
    name: product.name || product.title || product.productName || product.product_name || "",
    colorway: product.colorway || product.color || product.colors || "",
    sizeEu: variant.sizeEu || variant.euSize || "",
    sizeUs: variant.sizeUs || variant.usSize || variant.size || "",
    retailPrice: numberFrom(product.retailPrice || product.retail_price || product.msrp),
    lowestAsk: numberFrom(market.lowestAsk || market.lowest_ask || product.lowestAsk),
    highestBid: numberFrom(market.highestBid || market.highest_bid || product.highestBid),
    stockxBuyNow: numberFrom(market.lowestAsk || market.lowest_ask || product.lowestAsk),
    stockxSellNow: numberFrom(market.highestBid || market.highest_bid || product.highestBid),
  };
}

function firstProduct(payload) {
  if (payload.product) return payload.product;
  if (payload.data?.product) return payload.data.product;
  if (Array.isArray(payload.products)) return payload.products[0] || {};
  if (Array.isArray(payload.data?.products)) return payload.data.products[0] || {};
  if (Array.isArray(payload.data)) return payload.data[0] || {};
  if (Array.isArray(payload.results)) return payload.results[0] || {};
  if (Array.isArray(payload.hits)) return payload.hits[0] || {};
  return payload.data || payload || {};
}

function numberFrom(value) {
  const number = Number(value?.amount ?? value);
  return Number.isFinite(number) ? number : 0;
}

function clean(value) {
  return String(value || "").trim();
}

function setCorsHeaders(response) {
  response.setHeader("Access-Control-Allow-Origin", "*");
  response.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
  response.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
}
