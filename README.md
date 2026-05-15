# SIA - Sneaker Inventory App

Web-App fuer Sneaker-Reseller. Die reine Oberflaeche kann ueber GitHub Pages laufen; fuer echte StockX-Daten wird ein Serverless-Proxy benoetigt.

## Features

- Dashboard mit Bestand, verkauften Artikeln, Warenwert und Profit/Loss
- Erfassung von Sneakern, Kleidung und Accessoires
- iPhone-Kamera-Flow mit Barcode-Erkennung, Foto-Fallback und manueller SKU-Erkennung
- OCR-Texterkennung fuer Boxlabels, z. B. Nike SKU, Modellname, Colorway und EU/US-Groesse
- Getrennte Erfassung von SKU/Stylecode und Barcode/UPC, damit Adidas, Puma und andere Marken zuerst ueber den Barcode gesucht werden koennen
- StockX-Proxy-Schnittstelle fuer SKU-Lookups
- Kaufpreis, Store, EU/US-Groesse, Retailpreis, StockX Sofortkauf und Sofortverkauf
- 19% MwSt.-Ausweisung fuer Einkauf und Verkauf
- Store-Dropdown mit gespeicherten neuen Stores
- Verkaufsdialog mit Verkaufspreis, MwSt. und Kaeufer
- CSV-Export fuer Bestand und Verkaeufe

## GitHub Pages ohne StockX-Key

1. Repository bei GitHub erstellen.
2. `index.html`, `styles.css`, `app.js`, `manifest.webmanifest` und `README.md` committen.
3. In GitHub unter `Settings` -> `Pages` als Source den Branch `main` und den Root-Ordner auswaehlen.

GitHub Pages kann keinen geheimen StockX API-Key schuetzen. Fuer Live-Daten bitte Vercel oder einen anderen Serverless-Host nutzen.

## StockX API mit Vercel

Die App speichert keinen StockX API-Key im Browser. Der Proxy liegt in `api/stockx.js` und liest den Key aus `STOCKX_API_KEY`.

Die App ruft den Proxy so auf:

```text
GET /api/stockx?sku=FD2596-021&barcode=196155825361&q=FD2596-021
```

Der Proxy sollte zuerst nach `barcode`/UPC suchen und danach nach `sku`/Stylecode. Er kann JSON mit Feldern wie `sku`, `barcode`, `name`, `colorway`, `retailPrice`, `lowestAsk` und `highestBid` liefern. Alternativ akzeptiert die App auch verschachtelte `product`- oder `market`-Objekte.

Ohne Proxy kann der Demo-Modus in der App genutzt werden, damit der komplette Workflow testbar bleibt.

### Vercel Environment Variables

Pflicht:

```text
STOCKX_API_KEY=dein_geheimer_key
```

Optional, falls die StockX-Doku fuer deinen Account andere Werte nennt:

```text
STOCKX_CATALOG_SEARCH_URL=https://api.stockx.com/v2/catalog/search
STOCKX_SEARCH_PARAM=query
STOCKX_AUTH_HEADER=x-api-key
```

## Scan-Hinweis

Barcode-Erkennung liest oft nur UPC/EAN. Fuer Labels wie Nike Boxlabels nutzt die App zusaetzlich OCR ueber Tesseract.js. Auf dem iPhone das Label moeglichst gerade, hell und nah fotografieren und danach `Kamerabild lesen` oder `Foto automatisch lesen` verwenden.
