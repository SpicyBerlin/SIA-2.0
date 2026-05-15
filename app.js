const DEFAULT_STORES = [
  "Nike",
  "adidas",
  "SNIPES",
  "Foot Locker",
  "JD Sports",
  "Size?",
  "43einhalb",
  "Asphaltgold",
  "BSTN",
  "Solebox",
  "Overkill",
  "AFEW",
  "Kickz",
  "Zalando",
  "About You",
  "END.",
  "SNS",
  "StockX",
  "GOAT",
  "Klekt",
  "eBay",
  "Vinted",
  "Privat",
];

const STORAGE = {
  inventory: "sia.inventory.v1",
  sales: "sia.sales.v1",
  stores: "sia.stores.v1",
  settings: "sia.settings.v1",
};

const VAT_RATE = 0.19;

const $ = (selector) => document.querySelector(selector);

function defaultStockxEndpoint() {
  if (window.location.protocol === "file:") return "";
  if (window.location.hostname.endsWith("github.io")) return "";
  return "/api/stockx";
}

const state = {
  inventory: load(STORAGE.inventory, []),
  sales: load(STORAGE.sales, []),
  stores: load(STORAGE.stores, DEFAULT_STORES),
  settings: load(STORAGE.settings, {
    stockxEndpoint: defaultStockxEndpoint(),
    currency: "EUR",
    demoStockx: true,
  }),
  filter: "",
};

const els = {
  form: $("#inventoryForm"),
  editingId: $("#editingId"),
  sku: $("#sku"),
  barcode: $("#barcode"),
  category: $("#category"),
  name: $("#name"),
  colorway: $("#colorway"),
  sizeEu: $("#sizeEu"),
  sizeUs: $("#sizeUs"),
  retailPrice: $("#retailPrice"),
  stockxBuyNow: $("#stockxBuyNow"),
  stockxSellNow: $("#stockxSellNow"),
  purchasePrice: $("#purchasePrice"),
  purchaseVat: $("#purchaseVat"),
  purchaseVatNote: $("#purchaseVatNote"),
  store: $("#store"),
  storeOptions: $("#storeOptions"),
  inventoryRows: $("#inventoryRows"),
  salesRows: $("#salesRows"),
  inventoryEmpty: $("#inventoryEmpty"),
  salesEmpty: $("#salesEmpty"),
  search: $("#search"),
  scanDialog: $("#scanDialog"),
  scanStatus: $("#scanStatus"),
  camera: $("#camera"),
  labelText: $("#labelText"),
  saleDialog: $("#saleDialog"),
  saleForm: $("#saleForm"),
  saleItemId: $("#saleItemId"),
  saleTitle: $("#saleTitle"),
  salePrice: $("#salePrice"),
  buyer: $("#buyer"),
  saleVat: $("#saleVat"),
  saleVatNote: $("#saleVatNote"),
  stockxEndpoint: $("#stockxEndpoint"),
  currency: $("#currency"),
  demoStockx: $("#demoStockx"),
};

let cameraStream = null;
let scanInterval = null;
let autoOcrTimer = null;
let isReadingLabel = false;
let isResolvingScan = false;
let barcodeDetector = null;
let zxingReader = null;

boot();

function boot() {
  applySettingsToForm();
  renderStores();
  renderAll();
  bindEvents();
  updateTaxNotes();
  prepareBarcodeDetector();
}

function bindEvents() {
  $("#scanOpen").addEventListener("click", openScanner);
  $("#scanFromForm").addEventListener("click", openScanner);
  $("#scanClose").addEventListener("click", closeScanner);
  $("#startCamera").addEventListener("click", startCamera);
  $("#readCameraFrame").addEventListener("click", readCameraFrame);
  $("#stopCamera").addEventListener("click", stopCamera);
  $("#extractSku").addEventListener("click", extractSkuFromDialog);
  $("#useDetectedSku").addEventListener("click", useDetectedSku);
  $("#photoInput").addEventListener("change", readPhotoLabel);
  $("#stockxLookup").addEventListener("click", lookupCurrentSku);
  $("#resetForm").addEventListener("click", resetInventoryForm);
  $("#exportCsv").addEventListener("click", exportCsv);
  $("#saveSettings").addEventListener("click", saveSettings);
  $("#clearLocalData").addEventListener("click", clearLocalData);
  $("#saleCancel").addEventListener("click", () => els.saleDialog.close());

  els.form.addEventListener("submit", saveInventoryItem);
  els.saleForm.addEventListener("submit", saveSale);
  els.purchasePrice.addEventListener("input", updateTaxNotes);
  els.purchaseVat.addEventListener("change", updateTaxNotes);
  els.salePrice.addEventListener("input", updateTaxNotes);
  els.saleVat.addEventListener("change", updateTaxNotes);
  els.search.addEventListener("input", (event) => {
    state.filter = event.target.value.trim().toLowerCase();
    renderAll();
  });

  document.querySelectorAll(".tab").forEach((tab) => {
    tab.addEventListener("click", () => switchTab(tab.dataset.tab));
  });

  els.inventoryRows.addEventListener("click", (event) => {
    const button = event.target.closest("button[data-action]");
    if (!button) return;
    const itemId = button.closest("tr")?.dataset.id;
    const item = state.inventory.find((entry) => entry.id === itemId);
    if (!item) return;
    if (button.dataset.action === "edit") editItem(item);
    if (button.dataset.action === "sell") openSaleDialog(item);
  });

  window.addEventListener("beforeunload", stopCamera);
}

function load(key, fallback) {
  try {
    const value = localStorage.getItem(key);
    return value ? JSON.parse(value) : fallback;
  } catch {
    return fallback;
  }
}

function save(key, value) {
  localStorage.setItem(key, JSON.stringify(value));
}

function uid() {
  return crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`;
}

function parseMoney(value) {
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  let normalized = String(value || "")
    .trim()
    .replace(/[^\d,.-]/g, "");

  const hasComma = normalized.includes(",");
  const hasDot = normalized.includes(".");

  if (hasComma && hasDot) {
    normalized =
      normalized.lastIndexOf(",") > normalized.lastIndexOf(".")
        ? normalized.replace(/\./g, "").replace(",", ".")
        : normalized.replace(/,/g, "");
  } else if (hasComma) {
    normalized = normalized.replace(",", ".");
  }

  const parsed = Number.parseFloat(normalized);
  return Number.isFinite(parsed) ? parsed : 0;
}

function money(value) {
  return new Intl.NumberFormat("de-DE", {
    style: "currency",
    currency: state.settings.currency || "EUR",
  }).format(Number(value) || 0);
}

function taxBreakdown(amount, hasVat) {
  const gross = Number(amount) || 0;
  if (!hasVat || gross <= 0) {
    return { gross, net: gross, vat: 0 };
  }
  const net = gross / (1 + VAT_RATE);
  return { gross, net, vat: gross - net };
}

function updateTaxNotes() {
  const purchase = taxBreakdown(parseMoney(els.purchasePrice.value), els.purchaseVat.checked);
  els.purchaseVatNote.textContent = `MwSt.: ${money(purchase.vat)} · Netto: ${money(purchase.net)}`;

  const sale = taxBreakdown(parseMoney(els.salePrice.value), els.saleVat.checked);
  els.saleVatNote.textContent = `MwSt.: ${money(sale.vat)} · Netto: ${money(sale.net)}`;
}

function saveInventoryItem(event) {
  event.preventDefault();
  if (!els.sku.value.trim() && !normalizeBarcode(els.barcode.value)) {
    els.scanStatus.textContent = "Bitte zuerst SKU oder Barcode erfassen.";
    els.sku.focus();
    return;
  }
  const store = els.store.value.trim();
  if (store) rememberStore(store);

  const purchasePrice = parseMoney(els.purchasePrice.value);
  const purchaseTax = taxBreakdown(purchasePrice, els.purchaseVat.checked);
  const item = {
    id: els.editingId.value || uid(),
    sku: els.sku.value.trim().toUpperCase(),
    barcode: normalizeBarcode(els.barcode.value),
    category: els.category.value,
    name: els.name.value.trim(),
    colorway: els.colorway.value.trim(),
    sizeEu: els.sizeEu.value.trim(),
    sizeUs: els.sizeUs.value.trim(),
    retailPrice: parseMoney(els.retailPrice.value),
    stockxBuyNow: parseMoney(els.stockxBuyNow.value),
    stockxSellNow: parseMoney(els.stockxSellNow.value),
    purchasePrice,
    purchaseVat: els.purchaseVat.checked,
    purchaseVatAmount: purchaseTax.vat,
    purchaseNet: purchaseTax.net,
    store,
    status: "stock",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  const existingIndex = state.inventory.findIndex((entry) => entry.id === item.id);
  if (existingIndex >= 0) {
    item.createdAt = state.inventory[existingIndex].createdAt;
    state.inventory[existingIndex] = item;
  } else {
    state.inventory.unshift(item);
  }

  save(STORAGE.inventory, state.inventory);
  resetInventoryForm();
  renderAll();
}

function rememberStore(store) {
  const exists = state.stores.some((entry) => entry.toLowerCase() === store.toLowerCase());
  if (!exists) {
    state.stores.push(store);
    state.stores.sort((a, b) => a.localeCompare(b, "de"));
    save(STORAGE.stores, state.stores);
    renderStores();
  }
}

function renderStores() {
  els.storeOptions.innerHTML = state.stores
    .map((store) => `<option value="${escapeHtml(store)}"></option>`)
    .join("");
}

function resetInventoryForm() {
  els.form.reset();
  els.editingId.value = "";
  updateTaxNotes();
}

function editItem(item) {
  els.editingId.value = item.id;
  els.sku.value = item.sku;
  els.barcode.value = item.barcode || "";
  els.category.value = item.category || "Sneaker";
  els.name.value = item.name;
  els.colorway.value = item.colorway || "";
  els.sizeEu.value = item.sizeEu || "";
  els.sizeUs.value = item.sizeUs || "";
  els.retailPrice.value = item.retailPrice || "";
  els.stockxBuyNow.value = item.stockxBuyNow || "";
  els.stockxSellNow.value = item.stockxSellNow || "";
  els.purchasePrice.value = item.purchasePrice || "";
  els.purchaseVat.checked = Boolean(item.purchaseVat);
  els.store.value = item.store || "";
  updateTaxNotes();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function renderAll() {
  renderMetrics();
  renderInventory();
  renderSales();
}

function renderMetrics() {
  const stocked = state.inventory.filter((item) => item.status === "stock");
  const sold = state.sales;
  const stockValue = stocked.reduce((sum, item) => sum + Number(item.purchasePrice || 0), 0);
  const profit = sold.reduce((sum, sale) => sum + Number(sale.profit || 0), 0);

  $("#metricInventory").textContent = stocked.length;
  $("#metricSold").textContent = sold.length;
  $("#metricStockValue").textContent = money(stockValue);
  $("#metricProfit").textContent = money(profit);
}

function renderInventory() {
  const rows = state.inventory
    .filter((item) => item.status === "stock")
    .filter(matchesFilter)
    .map((item) => {
      const stockxSpread = Number(item.stockxBuyNow || 0) - Number(item.stockxSellNow || 0);
      return `
        <tr data-id="${item.id}">
          <td>
            <div class="item-title">
              ${escapeHtml(item.name)}
              <span>${escapeHtml(item.sku)}${item.barcode ? ` · UPC ${escapeHtml(item.barcode)}` : ""} · ${escapeHtml(item.colorway || "Keine Farbe")}</span>
            </div>
          </td>
          <td>EU ${escapeHtml(item.sizeEu || "-")}<div class="cell-sub">US ${escapeHtml(item.sizeUs || "-")}</div></td>
          <td>${money(item.purchasePrice)}<div class="cell-sub">${escapeHtml(item.store || "Unbekannt")}</div></td>
          <td>${money(item.stockxSellNow)}<div class="cell-sub">Buy now ${money(item.stockxBuyNow)} · Spread ${money(stockxSpread)}</div></td>
          <td><span class="badge stock">Bestand</span></td>
          <td>${rowActions()}</td>
        </tr>
      `;
    });

  els.inventoryRows.innerHTML = rows.join("");
  els.inventoryEmpty.classList.toggle("active", rows.length === 0);
}

function renderSales() {
  const rows = state.sales.filter(matchesFilter).map((sale) => {
    const profitClass = Number(sale.profit) >= 0 ? "" : "color: var(--danger);";
    return `
      <tr>
        <td>
          <div class="item-title">
            ${escapeHtml(sale.name)}
            <span>${escapeHtml(sale.sku)}${sale.barcode ? ` · UPC ${escapeHtml(sale.barcode)}` : ""} · ${escapeHtml(sale.colorway || "")}</span>
          </div>
        </td>
        <td>${escapeHtml(sale.buyer)}</td>
        <td>${money(sale.salePrice)}</td>
        <td>${sale.saleVat ? money(sale.saleVatAmount) : "-"}</td>
        <td style="${profitClass}">${money(sale.profit)}</td>
        <td>${new Intl.DateTimeFormat("de-DE").format(new Date(sale.soldAt))}</td>
      </tr>
    `;
  });

  els.salesRows.innerHTML = rows.join("");
  els.salesEmpty.classList.toggle("active", rows.length === 0);
}

function rowActions() {
  return $("#rowActionsTemplate").innerHTML;
}

function matchesFilter(entry) {
  if (!state.filter) return true;
  const haystack = [
    entry.sku,
    entry.barcode,
    entry.name,
    entry.colorway,
    entry.store,
    entry.buyer,
    entry.category,
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  return haystack.includes(state.filter);
}

function openSaleDialog(item) {
  els.saleItemId.value = item.id;
  els.saleTitle.textContent = `${item.name} verkaufen`;
  els.salePrice.value = item.stockxBuyNow || item.stockxSellNow || "";
  els.buyer.value = "";
  els.saleVat.checked = false;
  updateTaxNotes();
  els.saleDialog.showModal();
}

function saveSale(event) {
  event.preventDefault();
  const item = state.inventory.find((entry) => entry.id === els.saleItemId.value);
  if (!item) return;

  const salePrice = parseMoney(els.salePrice.value);
  const saleTax = taxBreakdown(salePrice, els.saleVat.checked);
  const purchaseNet = Number(item.purchaseNet || item.purchasePrice || 0);
  const profit = saleTax.net - purchaseNet;

  const sale = {
    id: uid(),
    itemId: item.id,
    sku: item.sku,
    barcode: item.barcode,
    name: item.name,
    colorway: item.colorway,
    sizeEu: item.sizeEu,
    sizeUs: item.sizeUs,
    buyer: els.buyer.value.trim(),
    salePrice,
    saleVat: els.saleVat.checked,
    saleVatAmount: saleTax.vat,
    saleNet: saleTax.net,
    purchasePrice: item.purchasePrice,
    purchaseNet,
    profit,
    soldAt: new Date().toISOString(),
  };

  item.status = "sold";
  item.soldAt = sale.soldAt;
  state.sales.unshift(sale);

  save(STORAGE.inventory, state.inventory);
  save(STORAGE.sales, state.sales);
  els.saleDialog.close();
  renderAll();
}

function switchTab(tabName) {
  document.querySelectorAll(".tab").forEach((tab) => {
    tab.classList.toggle("active", tab.dataset.tab === tabName);
  });
  document.querySelectorAll(".tab-view").forEach((view) => {
    view.classList.toggle("active", view.id === `${tabName}View`);
  });
}

function applySettingsToForm() {
  els.stockxEndpoint.value = state.settings.stockxEndpoint || "";
  els.currency.value = state.settings.currency || "EUR";
  els.demoStockx.checked = Boolean(state.settings.demoStockx);
}

function saveSettings() {
  state.settings = {
    stockxEndpoint: els.stockxEndpoint.value.trim(),
    currency: els.currency.value,
    demoStockx: els.demoStockx.checked,
  };
  save(STORAGE.settings, state.settings);
  renderAll();
}

function clearLocalData() {
  if (!confirm("Alle lokal gespeicherten Artikel, Verkäufe und Stores löschen?")) return;
  state.inventory = [];
  state.sales = [];
  state.stores = DEFAULT_STORES;
  save(STORAGE.inventory, state.inventory);
  save(STORAGE.sales, state.sales);
  save(STORAGE.stores, state.stores);
  renderStores();
  resetInventoryForm();
  renderAll();
}

async function lookupCurrentSku() {
  const sku = els.sku.value.trim();
  const barcode = normalizeBarcode(els.barcode.value);
  const identifier = sku || barcode;
  if (!identifier) {
    els.sku.focus();
    return;
  }
  const data = await fetchStockx({ sku, barcode, identifier });
  if (data) fillStockxData(data);
}

async function fetchStockx({ sku = "", barcode = "", identifier = "" } = {}) {
  const searchValue = sku || barcode || identifier;
  const endpoint = state.settings.stockxEndpoint;
  if (endpoint) {
    try {
      const url = new URL(endpoint, window.location.href);
      if (sku) url.searchParams.set("sku", sku);
      if (barcode) url.searchParams.set("barcode", barcode);
      url.searchParams.set("q", searchValue);
      const response = await fetch(url.toString(), { headers: { accept: "application/json" } });
      if (!response.ok) throw new Error(`StockX Proxy HTTP ${response.status}`);
      const json = await response.json();
      return normalizeStockxResponse(json, { sku, barcode, identifier: searchValue });
    } catch (error) {
      console.warn(error);
    }
  }

  if (state.settings.demoStockx) {
    return demoStockxData(searchValue, barcode);
  }

  alert("Keine StockX Daten gefunden. Bitte manuell erfassen.");
  return null;
}

function normalizeStockxResponse(payload, identifiers = {}) {
  const product = payload.product || payload.data?.product || payload.data || payload;
  const market = product.market || product.marketData || payload.market || {};
  const variants = product.variants || product.children || [];
  const variant = variants[0] || {};

  return {
    sku: product.sku || product.styleId || product.style_id || identifiers.sku || "",
    barcode:
      product.barcode ||
      product.upc ||
      product.gtin ||
      variant.barcode ||
      variant.upc ||
      identifiers.barcode ||
      "",
    name: product.name || product.title || product.productName || "",
    colorway: product.colorway || product.color || product.colors || "",
    sizeEu: variant.sizeEu || variant.euSize || product.sizeEu || "",
    sizeUs: variant.sizeUs || variant.usSize || product.sizeUs || "",
    retailPrice: product.retailPrice || product.retail_price || product.msrp || 0,
    stockxBuyNow:
      market.lowestAsk || market.lowest_ask || product.lowestAsk || product.lowest_ask || 0,
    stockxSellNow:
      market.highestBid || market.highest_bid || product.highestBid || product.highest_bid || 0,
  };
}

function demoStockxData(identifier, barcode = "") {
  const seed = Array.from(identifier).reduce((sum, char) => sum + char.charCodeAt(0), 0);
  const retail = 120 + (seed % 160);
  const bid = retail + (seed % 90) - 25;
  const ask = bid + 18 + (seed % 70);
  return {
    sku: barcode ? "" : identifier,
    barcode,
    name: `StockX Match ${identifier}`,
    colorway: ["Black / White", "Sail / University Red", "Grey / Navy", "Cream / Green"][seed % 4],
    sizeEu: "",
    sizeUs: "",
    retailPrice: retail,
    stockxBuyNow: ask,
    stockxSellNow: bid,
  };
}

function fillStockxData(data) {
  els.sku.value = (data.sku || els.sku.value).toUpperCase();
  els.barcode.value = data.barcode || els.barcode.value;
  els.name.value = data.name || els.name.value;
  els.colorway.value = data.colorway || els.colorway.value;
  els.sizeEu.value = data.sizeEu || els.sizeEu.value;
  els.sizeUs.value = data.sizeUs || els.sizeUs.value;
  els.retailPrice.value = data.retailPrice || els.retailPrice.value;
  els.stockxBuyNow.value = data.stockxBuyNow || els.stockxBuyNow.value;
  els.stockxSellNow.value = data.stockxSellNow || els.stockxSellNow.value;
}

function openScanner() {
  els.scanDialog.showModal();
  els.scanStatus.textContent = "Barcode gross in den Rahmen halten. Die App sucht automatisch StockX-Daten.";
  startCamera();
}

function closeScanner() {
  isResolvingScan = false;
  stopCamera();
  els.scanDialog.close();
}

async function prepareBarcodeDetector() {
  if (!("BarcodeDetector" in window)) return;
  try {
    const supported = await window.BarcodeDetector.getSupportedFormats();
    barcodeDetector = new window.BarcodeDetector({
      formats: supported.filter((format) =>
        ["ean_13", "ean_8", "code_128", "code_39", "upc_a", "upc_e", "qr_code"].includes(format),
      ),
    });
  } catch {
    barcodeDetector = null;
  }
}

async function startCamera() {
  isResolvingScan = false;
  if (!navigator.mediaDevices?.getUserMedia) {
    els.scanStatus.textContent = "Kamera im Browser nicht verfügbar. Nutze Foto oder manuelle Eingabe.";
    return;
  }

  if (window.ZXing?.BrowserMultiFormatReader) {
    startZxingScanner();
    return;
  }

  try {
    cameraStream = await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: { ideal: "environment" },
        width: { ideal: 1280 },
        height: { ideal: 720 },
      },
      audio: false,
    });
    els.camera.srcObject = cameraStream;
    await els.camera.play();
    els.scanStatus.textContent = barcodeDetector
      ? "Kamera läuft. Nur den Barcode gross und scharf in den Rahmen halten."
      : "Barcode-Scanner konnte nicht geladen werden. Bitte Seite neu laden oder Foto-Fallback nutzen.";
    startBarcodeLoop();
  } catch {
    els.scanStatus.textContent = "Kamera konnte nicht gestartet werden. Bitte Browser-Zugriff erlauben.";
  }
}

function startZxingScanner() {
  stopCamera();
  isResolvingScan = false;
  els.scanStatus.textContent = "Scanner läuft. Bitte nur den Barcode gross und scharf in den Rahmen halten.";

  try {
    zxingReader = zxingReader || new window.ZXing.BrowserMultiFormatReader();
    const started = zxingReader.decodeFromVideoDevice(null, els.camera, (result) => {
      if (!result || isResolvingScan) return;
      const text = typeof result.getText === "function" ? result.getText() : String(result.text || "");
      if (text) void handleDetectedCode(text);
    });
    Promise.resolve(started).catch(() => {
      els.scanStatus.textContent = "Barcode-Scanner konnte nicht starten. Bitte Foto-Fallback nutzen.";
    });
  } catch {
    els.scanStatus.textContent = "Barcode-Scanner konnte nicht geladen werden. Bitte Seite neu laden.";
  }
}

function startBarcodeLoop() {
  stopBarcodeLoop();
  if (!barcodeDetector) return;
  scanInterval = window.setInterval(async () => {
    if (!els.camera.videoWidth) return;
    try {
      const codes = await barcodeDetector.detect(els.camera);
      if (codes.length > 0) {
        void handleDetectedCode(codes[0].rawValue);
      }
    } catch {
      stopBarcodeLoop();
    }
  }, 500);
}

function stopCamera() {
  stopBarcodeLoop();
  stopAutoOcrLoop();
  if (zxingReader) {
    try {
      zxingReader.reset();
    } catch {
      // ZXing reset is best-effort across mobile browsers.
    }
  }
  if (cameraStream) {
    cameraStream.getTracks().forEach((track) => track.stop());
    cameraStream = null;
  }
  const videoStream = els.camera.srcObject;
  if (videoStream?.getTracks) {
    videoStream.getTracks().forEach((track) => track.stop());
  }
  els.camera.srcObject = null;
}

function stopBarcodeLoop() {
  if (scanInterval) {
    window.clearInterval(scanInterval);
    scanInterval = null;
  }
}

function startAutoOcrLoop() {
  stopAutoOcrLoop();
  autoOcrTimer = window.setTimeout(runAutoOcr, 1600);
}

function stopAutoOcrLoop() {
  if (autoOcrTimer) {
    window.clearTimeout(autoOcrTimer);
    autoOcrTimer = null;
  }
}

async function runAutoOcr() {
  if (!cameraStream || isReadingLabel) return;
  await readCameraFrame({ automatic: true });
  if (cameraStream && !els.sku.value && !els.barcode.value) {
    autoOcrTimer = window.setTimeout(runAutoOcr, 4200);
  }
}

async function handleDetectedCode(value) {
  if (isResolvingScan) return;
  isResolvingScan = true;
  stopBarcodeLoop();

  const barcode = normalizeBarcode(value);
  const sku = extractSku(value);
  const identifier = sku || barcode || value;
  els.labelText.value = identifier;

  if (barcode) {
    els.barcode.value = barcode;
    els.scanStatus.textContent = `Barcode erkannt: ${barcode}. StockX-Daten werden geladen...`;
  } else if (sku) {
    els.sku.value = sku.toUpperCase();
    els.scanStatus.textContent = `SKU erkannt: ${sku}. StockX-Daten werden geladen...`;
  }

  const data = await fetchStockx({ sku, barcode, identifier });
  if (data) fillStockxData(data);
  els.scanStatus.textContent = data
    ? "Daten übernommen. Fehlende Felder ergänzen und speichern."
    : "Erkannt, aber keine Produktdaten gefunden. Fehlende Felder manuell ergänzen.";
  stopCamera();
  window.setTimeout(() => {
    if (els.scanDialog.open) closeScanner();
    isResolvingScan = false;
  }, 600);
}

async function readPhotoLabel(event) {
  const file = event.target.files?.[0];
  if (!file) return;

  try {
    const bitmap = await createImageBitmap(file);
    if (barcodeDetector) {
      const codes = await barcodeDetector.detect(bitmap);
      if (codes.length > 0) {
        void handleDetectedCode(codes[0].rawValue);
      }
    }
    await readLabelFromImage(bitmap);
  } catch {
    els.scanStatus.textContent = "Foto konnte nicht ausgewertet werden.";
  }
}

function extractSkuFromDialog() {
  const labelData = parseLabelData(els.labelText.value);
  const sku = labelData.sku;
  if (sku || labelData.barcode) {
    fillLabelData(labelData);
    els.scanStatus.textContent = sku
      ? `SKU erkannt: ${sku}.`
      : `Barcode erkannt: ${labelData.barcode}.`;
  } else {
    els.scanStatus.textContent = "Keine klare SKU gefunden. Bitte SKU manuell eintragen.";
  }
}

async function useDetectedSku() {
  const labelData = parseLabelData(els.labelText.value);
  fillLabelData(labelData);
  const identifier = labelData.sku || labelData.barcode || els.labelText.value.trim();
  if (!identifier) {
    els.scanStatus.textContent = "Bitte zuerst SKU, Barcode oder Labeltext erfassen.";
    return;
  }
  if (labelData.sku) els.sku.value = labelData.sku.toUpperCase();
  if (labelData.barcode) els.barcode.value = labelData.barcode;
  closeScanner();
  const data = await fetchStockx({
    sku: labelData.sku || els.sku.value.trim(),
    barcode: labelData.barcode || normalizeBarcode(els.barcode.value),
    identifier,
  });
  if (data) fillStockxData(data);
}

async function readCameraFrame(options = {}) {
  if (!els.camera.videoWidth || !els.camera.videoHeight) {
    els.scanStatus.textContent = "Bitte zuerst Kamera starten und das Label sichtbar in den Rahmen halten.";
    return;
  }

  const canvas = document.createElement("canvas");
  canvas.width = els.camera.videoWidth;
  canvas.height = els.camera.videoHeight;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  context.drawImage(els.camera, 0, 0, canvas.width, canvas.height);
  await readLabelFromImage(canvas, options);
}

async function readLabelFromImage(imageSource, options = {}) {
  if (!window.Tesseract?.recognize) {
    els.scanStatus.textContent = "Texterkennung konnte nicht geladen werden. Bitte Internet prüfen oder SKU manuell eingeben.";
    return;
  }

  if (isReadingLabel) return;
  isReadingLabel = true;

  try {
    els.scanStatus.textContent = options.automatic
      ? "Automatischer Scan läuft... Label bitte ruhig halten."
      : "Label wird gelesen... bitte kurz warten.";
    const text = await readLabelTextWithOcr(imageSource, options);
    els.labelText.value = cleanupOcrText(text);
    const labelData = parseLabelData(text);
    fillLabelData(labelData);
    const foundIdentifier = labelData.sku || labelData.barcode;
    els.scanStatus.textContent = foundIdentifier
      ? `Erkannt: ${foundIdentifier}${labelData.name ? ` · ${labelData.name}` : ""}`
      : "Keine sichere SKU gefunden. Bitte näher an die SKU unten links gehen oder Foto automatisch lesen.";
    if (foundIdentifier && options.automatic) {
      stopCamera();
    }
    return labelData;
  } catch {
    els.scanStatus.textContent = "Texterkennung fehlgeschlagen. Bitte näher, heller und gerader fotografieren.";
    return null;
  } finally {
    isReadingLabel = false;
  }
}

async function readLabelTextWithOcr(imageSource, options = {}) {
  const basePrefix = options.automatic ? "Automatischer Scan" : "Label wird gelesen";
  const generalCanvas = prepareOcrImage(imageSource, { invert: true, threshold: 142 });
  const generalText = await runOcr(generalCanvas, {
    prefix: basePrefix,
    pageSegMode: "6",
  });

  if (extractSku(generalText)) return generalText;

  els.scanStatus.textContent = "SKU-Fokus läuft... bitte weiter ruhig halten.";
  const focusCanvases = createSkuFocusImages(imageSource);
  const focusTexts = [];

  for (const [index, canvas] of focusCanvases.entries()) {
    const focusText = await runOcr(canvas, {
      prefix: `SKU-Fokus ${index + 1}/${focusCanvases.length}`,
      pageSegMode: index === 0 ? "7" : "6",
      whitelist: "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 -",
    });
    focusTexts.push(focusText);
    if (extractSku(focusText)) break;
  }

  return [generalText, ...focusTexts].join("\n");
}

async function runOcr(canvas, { prefix, pageSegMode, whitelist } = {}) {
  const result = await window.Tesseract.recognize(canvas, "eng", {
    logger: (event) => {
      if (event.status === "recognizing text") {
        els.scanStatus.textContent = `${prefix || "Scan"}... ${Math.round(event.progress * 100)}%`;
      }
    },
    tessedit_char_whitelist: whitelist,
    tessedit_pageseg_mode: pageSegMode,
  });
  return result.data?.text || "";
}

function createSkuFocusImages(imageSource) {
  return [
    prepareOcrImage(imageSource, {
      crop: { x: 0.18, y: 0.55, width: 0.55, height: 0.28 },
      invert: true,
      threshold: 136,
      targetWidth: 2200,
    }),
    prepareOcrImage(imageSource, {
      crop: { x: 0.2, y: 0.48, width: 0.62, height: 0.4 },
      invert: true,
      threshold: 136,
      targetWidth: 2200,
    }),
    prepareOcrImage(imageSource, {
      crop: { x: 0.1, y: 0.45, width: 0.8, height: 0.45 },
      invert: true,
      threshold: 136,
      targetWidth: 2400,
    }),
  ];
}

function prepareOcrImage(imageSource, options = {}) {
  const sourceWidth = imageSource.videoWidth || imageSource.width;
  const sourceHeight = imageSource.videoHeight || imageSource.height;
  const crop = options.crop || { x: 0, y: 0, width: 1, height: 1 };
  const cropX = Math.round(sourceWidth * crop.x);
  const cropY = Math.round(sourceHeight * crop.y);
  const cropWidth = Math.round(sourceWidth * crop.width);
  const cropHeight = Math.round(sourceHeight * crop.height);
  const targetWidth = options.targetWidth || 1800;
  const scale = Math.min(4, Math.max(1, targetWidth / Math.max(cropWidth, 1)));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(cropWidth * scale);
  canvas.height = Math.round(cropHeight * scale);
  const context = canvas.getContext("2d", { willReadFrequently: true });
  context.drawImage(
    imageSource,
    cropX,
    cropY,
    cropWidth,
    cropHeight,
    0,
    0,
    canvas.width,
    canvas.height,
  );

  const imageData = context.getImageData(0, 0, canvas.width, canvas.height);
  const data = imageData.data;
  const threshold = options.threshold ?? 145;
  for (let index = 0; index < data.length; index += 4) {
    const gray = data[index] * 0.299 + data[index + 1] * 0.587 + data[index + 2] * 0.114;
    const boosted = gray > threshold ? 255 : 0;
    const value = options.invert ? 255 - boosted : boosted;
    data[index] = value;
    data[index + 1] = value;
    data[index + 2] = value;
  }
  context.putImageData(imageData, 0, 0);
  return canvas;
}

function cleanupOcrText(text) {
  return String(text || "")
    .replace(/[|]/g, "I")
    .replace(/[“”]/g, '"')
    .replace(/[^\S\r\n]+/g, " ")
    .trim();
}

function parseLabelData(input) {
  const raw = cleanupOcrText(input);
  const upper = raw.toUpperCase();
  const lines = upper
    .split(/\n+/)
    .map((line) => line.replace(/\s{2,}/g, " ").trim())
    .filter(Boolean);
  const sku = extractSku(upper);
  const barcode = extractBarcode(upper);
  const colorway = findColorway(lines);
  const name = findProductName(lines, colorway, sku);
  const sizeEu = findSize(upper, "EUR") || findSize(upper, "EU");
  const sizeUs = findUsSize(upper);

  return {
    sku,
    barcode,
    name,
    colorway,
    sizeEu,
    sizeUs,
  };
}

function fillLabelData(data) {
  if (!data) return;
  if (data.sku) els.sku.value = data.sku.toUpperCase();
  if (data.barcode) els.barcode.value = data.barcode;
  if (data.name) els.name.value = toDisplayText(data.name);
  if (data.colorway) els.colorway.value = toDisplayText(data.colorway);
  if (data.sizeEu) els.sizeEu.value = data.sizeEu;
  if (data.sizeUs) els.sizeUs.value = data.sizeUs;
}

function findProductName(lines, colorway, sku) {
  const skuLoose = String(sku || "").replace("-", " ");
  return (
    lines.find((line) => {
      if (line === colorway || line.includes(skuLoose)) return false;
      if (/(EUR|UK|CM|BR|MENS|WOMENS|MADE IN|FABRIQUE|HECHO|BARCODE)/.test(line)) return false;
      return /(NIKE|ADIDAS|JORDAN|YEEZY|NEW BALANCE|ASICS|PUMA|REEBOK|DUNK|AIR|FORCE|SB)/.test(line);
    }) || ""
  );
}

function findColorway(lines) {
  return (
    lines.find((line) => {
      if (!line.includes("/")) return false;
      if (/(EUR|UK|CM|BR|HTTP|WWW)/.test(line)) return false;
      return /[A-Z]{3,}/.test(line);
    }) || ""
  );
}

function findSize(text, label) {
  const match = text.match(new RegExp(`\\b${label}\\s*([0-9]{2}(?:[.,][05])?)\\b`));
  return match ? match[1].replace(",", ".") : "";
}

function findUsSize(text) {
  const labeled = text.match(/\b(?:US|USA)\s*(\d{1,2}(?:[.,][05])?)\b/);
  if (labeled) return labeled[1].replace(",", ".");

  const beforeMens = text.match(/\b(\d{1,2}(?:[.,][05])?)\s*(?:MENS|MEN'S|MEN)\b/);
  if (beforeMens) return beforeMens[1].replace(",", ".");

  const firstSizeLine = text
    .split(/\n+/)
    .map((line) => line.trim())
    .find((line) => /\b(EUR|UK|CM|BR|MENS)\b/.test(line));
  const firstNumber = firstSizeLine?.match(/\b(\d{1,2}(?:[.,][05])?)\b/);
  return firstNumber ? firstNumber[1].replace(",", ".") : "";
}

function toDisplayText(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/\b\w/g, (letter) => letter.toUpperCase())
    .replace(/\bQs\b/g, "QS")
    .replace(/\bSb\b/g, "SB")
    .replace(/\bUk\b/g, "UK")
    .replace(/\bEu\b/g, "EU");
}

function extractSku(input) {
  const text = normalizeSkuOcrText(input);
  const nikeFuzzy = text.match(/\b([A-Z]{2})\s*([0-9OQDISBGLZ]{4})\s*[- ]?\s*([0-9OQDISBGLZ]{3})\b/);
  if (nikeFuzzy && !["BR", "CM", "EU", "UK", "US"].includes(nikeFuzzy[1])) {
    return `${nikeFuzzy[1]}${normalizeSkuDigits(nikeFuzzy[2])}-${normalizeSkuDigits(nikeFuzzy[3])}`;
  }

  const labeled = text.match(
    /\b(?:SKU|STYLE|STYLE NO|ART|ARTICLE|ITEM|MODEL|MODELL|NO|NR)[:\s#-]*([A-Z0-9]{2,8}[- ]?[A-Z0-9]{2,8})\b/,
  );
  if (labeled) return labeled[1].replace(" ", "-");

  const nikeStyle = text.match(/\b[A-Z]{1,3}\d{3,5}[- ]\d{3}\b/);
  if (nikeStyle) return nikeStyle[0].replace(" ", "-");

  const numericDashStyle = text.match(/\b\d{5,7}[- ]\d{2,3}\b/);
  if (numericDashStyle) return numericDashStyle[0].replace(" ", "-");

  const asicsStyle = text.match(/\b\d{4}[A-Z]\d{3}[- ]\d{3}\b/);
  if (asicsStyle) return asicsStyle[0].replace(" ", "-");

  const adidasStyle = text.match(/\b(?:[A-Z]{1,3}\d{4}|[A-Z]{2}\d{3,4}|[A-Z]\d{5})\b/);
  if (adidasStyle) return adidasStyle[0];

  return "";
}

function extractBarcode(input) {
  const match = String(input || "").match(/\b\d{8,14}\b/);
  return match ? match[0] : "";
}

function normalizeBarcode(input) {
  return String(input || "").replace(/\D/g, "").slice(0, 14);
}

function normalizeSkuOcrText(input) {
  return String(input || "")
    .toUpperCase()
    .replace(/[|]/g, "I")
    .replace(/[^\w\s-]/g, " ")
    .replace(/\s+/g, " ");
}

function normalizeSkuDigits(value) {
  return String(value || "")
    .replace(/[OQD]/g, "0")
    .replace(/[IL]/g, "1")
    .replace(/Z/g, "2")
    .replace(/S/g, "5")
    .replace(/G/g, "6")
    .replace(/B/g, "8");
}

function exportCsv() {
  const rows = [
    [
      "typ",
      "sku",
      "barcode",
      "name",
      "farbe",
      "groesse_eu",
      "groesse_us",
      "status",
      "store",
      "kaufpreis",
      "kauf_mwst",
      "retailpreis",
      "stockx_sofortkauf",
      "stockx_sofortverkauf",
      "kaeufer",
      "verkaufspreis",
      "verkauf_mwst",
      "profit",
      "datum",
    ],
  ];

  state.inventory.forEach((item) => {
    rows.push([
      "inventory",
      item.sku,
      item.barcode,
      item.name,
      item.colorway,
      item.sizeEu,
      item.sizeUs,
      item.status,
      item.store,
      item.purchasePrice,
      item.purchaseVatAmount,
      item.retailPrice,
      item.stockxBuyNow,
      item.stockxSellNow,
      "",
      "",
      "",
      "",
      item.createdAt,
    ]);
  });

  state.sales.forEach((sale) => {
    rows.push([
      "sale",
      sale.sku,
      sale.barcode,
      sale.name,
      sale.colorway,
      sale.sizeEu,
      sale.sizeUs,
      "sold",
      "",
      sale.purchasePrice,
      "",
      "",
      "",
      "",
      sale.buyer,
      sale.salePrice,
      sale.saleVatAmount,
      sale.profit,
      sale.soldAt,
    ]);
  });

  const csv = rows.map((row) => row.map(csvCell).join(";")).join("\n");
  const blob = new Blob([`\ufeff${csv}`], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `sia-export-${new Date().toISOString().slice(0, 10)}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}

function csvCell(value) {
  const stringValue = String(value ?? "");
  return `"${stringValue.replace(/"/g, '""')}"`;
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}
