import { supabase } from "./supabase";
import type { Product } from "./types";

export const PERFUME_CATEGORY = "PERFUMES";

export const STANDARD_PERFUME_PRICING: ReadonlyArray<{
  ml: string;
  numericMl: number;
  selling_price: number;
}> = [
  { ml: "30 ml", numericMl: 30, selling_price: 500 },
  { ml: "50 ml", numericMl: 50, selling_price: 800 },
  { ml: "100 ml", numericMl: 100, selling_price: 1500 },
];

export interface ParsedPerfumeVariant {
  ml: string;
  selling_price: number;
}

export interface ParsedPerfumeProduct {
  product_name: string;
  category: string;
  selling_price: number;
  variants: ParsedPerfumeVariant[];
  alreadyExists: boolean;
}

export interface PerfumeImportResult {
  insertedProducts: number;
  insertedVariants: number;
  skippedDuplicates: number;
}

export function normalizeProductKey(name: string): string {
  return name.trim().replace(/\s+/g, " ").toLowerCase();
}

function cleanDisplayName(name: string): string {
  return name.trim().replace(/\s+/g, " ");
}

function parseSizeAndPrice(
  rawSize: string | undefined,
  rawPrice: string | undefined,
): ParsedPerfumeVariant | null {
  const sizeStr = (rawSize ?? "").trim();
  const numMatch = sizeStr.match(/(\d+(?:\.\d+)?)/);
  if (!numMatch) return null;

  const numericMl = Number(numMatch[1]);
  if (!Number.isFinite(numericMl) || numericMl <= 0) return null;

  const ml = `${numericMl} ml`;
  const parsedPrice = Number((rawPrice ?? "").replace(/[^\d.]/g, ""));
  const standard = STANDARD_PERFUME_PRICING.find(
    (p) => p.numericMl === numericMl,
  );
  const selling_price =
    Number.isFinite(parsedPrice) && parsedPrice > 0
      ? parsedPrice
      : (standard?.selling_price ?? 500);

  return { ml, selling_price };
}

function sortVariantsBySize(
  variants: ParsedPerfumeVariant[],
): ParsedPerfumeVariant[] {
  return [...variants].sort((a, b) => {
    const aNum = parseFloat(a.ml) || 0;
    const bNum = parseFloat(b.ml) || 0;
    return aNum - bNum;
  });
}

// ─── Minimal ZIP + XLSX XML Reader (no external dependencies) ─────────────────
async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  const ds = new DecompressionStream("deflate-raw");
  const writer = ds.writable.getWriter();
  const chunk = new Uint8Array(data.byteLength);
  chunk.set(data);
  await writer.write(chunk);
  await writer.close();
  const buf = await new Response(ds.readable).arrayBuffer();
  return new Uint8Array(buf);
}

async function extractZipEntries(
  buffer: ArrayBuffer,
): Promise<Map<string, Uint8Array>> {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);

  // Locate End of Central Directory signature (0x06054b50)
  let eocdOffset = -1;
  const minOffset = Math.max(0, bytes.length - 65557);
  for (let i = bytes.length - 22; i >= minOffset; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new Error("Invalid .xlsx archive (missing ZIP directory).");
  }

  const totalEntries = view.getUint16(eocdOffset + 10, true);
  let cdOffset = view.getUint32(eocdOffset + 16, true);
  const entries = new Map<string, Uint8Array>();
  const decoder = new TextDecoder("utf-8");

  for (let i = 0; i < totalEntries; i++) {
    if (view.getUint32(cdOffset, true) !== 0x02014b50) break;

    const method = view.getUint16(cdOffset + 10, true);
    const compressedSize = view.getUint32(cdOffset + 20, true);
    const nameLen = view.getUint16(cdOffset + 28, true);
    const extraLen = view.getUint16(cdOffset + 30, true);
    const commentLen = view.getUint16(cdOffset + 32, true);
    const localHeaderOffset = view.getUint32(cdOffset + 42, true);

    const fileName = decoder.decode(
      bytes.subarray(cdOffset + 46, cdOffset + 46 + nameLen),
    );
    cdOffset += 46 + nameLen + extraLen + commentLen;

    // Only inflate XML files we need for spreadsheets
    if (
      !fileName.endsWith(".xml") &&
      !fileName.startsWith("xl/")
    ) {
      continue;
    }

    if (view.getUint32(localHeaderOffset, true) !== 0x04034b50) continue;
    const localNameLen = view.getUint16(localHeaderOffset + 26, true);
    const localExtraLen = view.getUint16(localHeaderOffset + 28, true);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const rawSlice = bytes.subarray(dataStart, dataStart + compressedSize);

    if (method === 0) {
      entries.set(fileName, rawSlice);
    } else if (method === 8) {
      entries.set(fileName, await inflateRaw(rawSlice));
    }
  }

  return entries;
}

function colRefToIndex(ref: string): number {
  const letters = ref.replace(/\d+/g, "").toUpperCase();
  let col = 0;
  for (let i = 0; i < letters.length; i++) {
    col = col * 26 + (letters.charCodeAt(i) - 64);
  }
  return Math.max(0, col - 1);
}

function parseSharedStrings(xmlText: string): string[] {
  const doc = new DOMParser().parseFromString(xmlText, "application/xml");
  const sis = Array.from(doc.getElementsByTagNameNS("*", "si"));
  return sis.map((si) => {
    const ts = Array.from(si.getElementsByTagNameNS("*", "t"));
    return ts.map((t) => t.textContent ?? "").join("");
  });
}

function parseWorksheetRows(xmlText: string, sharedStrings: string[]): string[][] {
  const doc = new DOMParser().parseFromString(xmlText, "application/xml");
  const rowEls = Array.from(doc.getElementsByTagNameNS("*", "row"));
  const rows: string[][] = [];

  for (const rowEl of rowEls) {
    const rowValues: string[] = [];
    const cells = Array.from(rowEl.getElementsByTagNameNS("*", "c"));
    for (let idx = 0; idx < cells.length; idx++) {
      const cell = cells[idx];
      const ref = cell.getAttribute("r");
      const colIdx = ref ? colRefToIndex(ref) : idx;
      const cellType = cell.getAttribute("t") ?? "";

      let val = "";
      if (cellType === "inlineStr") {
        const ts = Array.from(cell.getElementsByTagNameNS("*", "t"));
        val = ts.map((t) => t.textContent ?? "").join("");
      } else {
        const vEl = cell.getElementsByTagNameNS("*", "v")[0];
        const raw = vEl?.textContent ?? "";
        if (cellType === "s") {
          const ssIndex = Number(raw);
          val = Number.isInteger(ssIndex) ? (sharedStrings[ssIndex] ?? "") : "";
        } else {
          val = raw;
        }
      }
      rowValues[colIdx] = val;
    }
    if (rowValues.some((v) => v && v.trim() !== "")) {
      rows.push(rowValues);
    }
  }

  return rows;
}

function parseCsvRows(text: string): string[][] {
  return text
    .split(/\r?\n/)
    .map((line) =>
      line.split(",").map((cell) => cell.trim().replace(/^"|"$/g, "")),
    )
    .filter((row) => row.some((c) => c !== ""));
}

async function readSpreadsheetRows(file: File): Promise<string[][]> {
  if (file.name.toLowerCase().endsWith(".csv")) {
    return parseCsvRows(await file.text());
  }

  const buffer = await file.arrayBuffer();
  const magic = new Uint8Array(buffer.slice(0, 4));
  const isZip = magic[0] === 0x50 && magic[1] === 0x4b;
  if (!isZip) {
    throw new Error("Please select a valid .xlsx Excel or .csv file.");
  }

  const entries = await extractZipEntries(buffer);
  const decoder = new TextDecoder("utf-8");

  const sharedBytes = entries.get("xl/sharedStrings.xml");
  const sharedStrings = sharedBytes
    ? parseSharedStrings(decoder.decode(sharedBytes))
    : [];

  let sheetBytes = entries.get("xl/worksheets/sheet1.xml");
  if (!sheetBytes) {
    for (const [key, val] of entries.entries()) {
      if (key.startsWith("xl/worksheets/sheet") && key.endsWith(".xml")) {
        sheetBytes = val;
        break;
      }
    }
  }
  if (!sheetBytes) {
    throw new Error("No worksheet found inside the Excel file.");
  }

  return parseWorksheetRows(decoder.decode(sheetBytes), sharedStrings);
}

export async function parsePerfumeSpreadsheet(
  file: File,
  existingProducts: Product[],
): Promise<ParsedPerfumeProduct[]> {
  const rows = await readSpreadsheetRows(file);
  if (rows.length === 0) {
    throw new Error("The selected file has no rows.");
  }

  const existingKeys = new Set(
    existingProducts.map((p) => normalizeProductKey(p.product_name)),
  );

  // Detect header row indices
  let startIndex = 0;
  let nameCol = 0;
  let sizeCol = 1;
  let priceCol = 2;

  const firstRow = rows[0].map((c) => (c ?? "").toLowerCase().trim());
  const looksLikeHeader = firstRow.some(
    (c) => c.includes("perfume") || c.includes("product") || c.includes("name"),
  );
  if (looksLikeHeader) {
    startIndex = 1;
    const foundName = firstRow.findIndex(
      (c) => c.includes("perfume") || c.includes("product") || c.includes("name"),
    );
    const foundSize = firstRow.findIndex(
      (c) => c.includes("size") || c.includes("ml") || c.includes("volume"),
    );
    const foundPrice = firstRow.findIndex(
      (c) => c.includes("price") || c.includes("inr") || c.includes("rate"),
    );
    if (foundName >= 0) nameCol = foundName;
    if (foundSize >= 0) sizeCol = foundSize;
    if (foundPrice >= 0) priceCol = foundPrice;
  }

  const grouped = new Map<
    string,
    { product_name: string; variantMap: Map<string, ParsedPerfumeVariant> }
  >();

  for (let i = startIndex; i < rows.length; i++) {
    const row = rows[i];
    const rawName = row[nameCol] ?? "";
    const cleanName = cleanDisplayName(rawName);
    if (!cleanName) continue;

    const key = normalizeProductKey(cleanName);
    let entry = grouped.get(key);
    if (!entry) {
      entry = { product_name: cleanName, variantMap: new Map() };
      grouped.set(key, entry);
    }

    const parsedVariant = parseSizeAndPrice(row[sizeCol], row[priceCol]);
    if (parsedVariant) {
      entry.variantMap.set(parsedVariant.ml.toLowerCase(), parsedVariant);
    }
  }

  if (grouped.size === 0) {
    throw new Error("No perfume names found in the spreadsheet.");
  }

  const results: ParsedPerfumeProduct[] = [];
  for (const [key, entry] of grouped.entries()) {
    // Ensure all three standard perfume options (30 ml, 50 ml, 100 ml) exist
    for (const std of STANDARD_PERFUME_PRICING) {
      if (!entry.variantMap.has(std.ml)) {
        entry.variantMap.set(std.ml, {
          ml: std.ml,
          selling_price: std.selling_price,
        });
      }
    }

    const variants = sortVariantsBySize(Array.from(entry.variantMap.values()));
    const basePrice = Math.min(...variants.map((v) => v.selling_price));

    results.push({
      product_name: entry.product_name,
      category: PERFUME_CATEGORY,
      selling_price: basePrice,
      variants,
      alreadyExists: existingKeys.has(key),
    });
  }

  return results;
}

export async function importPerfumesToDatabase(
  items: ParsedPerfumeProduct[],
): Promise<PerfumeImportResult> {
  // 1. Ensure PERFUMES category exists
  await supabase
    .from("categories")
    .upsert({ category_name: PERFUME_CATEGORY }, { onConflict: "category_name" });

  // 2. Re-check live database products right before writing to guarantee no duplicates
  const { data: liveProducts, error: fetchErr } = await supabase
    .from("products")
    .select("id, product_name");
  if (fetchErr) throw fetchErr;

  const liveKeys = new Set(
    (liveProducts ?? []).map((p: { product_name: string }) =>
      normalizeProductKey(p.product_name),
    ),
  );

  const toInsert: ParsedPerfumeProduct[] = [];
  const batchSeen = new Set<string>();
  let skippedDuplicates = 0;

  for (const item of items) {
    const key = normalizeProductKey(item.product_name);
    if (liveKeys.has(key) || batchSeen.has(key)) {
      skippedDuplicates += 1;
      continue;
    }
    batchSeen.add(key);
    toInsert.push(item);
  }

  if (toInsert.length === 0) {
    return { insertedProducts: 0, insertedVariants: 0, skippedDuplicates };
  }

  let insertedProducts = 0;
  let insertedVariants = 0;
  const CHUNK_SIZE = 50;

  for (let i = 0; i < toInsert.length; i += CHUNK_SIZE) {
    const chunk = toInsert.slice(i, i + CHUNK_SIZE);
    const productRows = chunk.map((p) => ({
      product_name: p.product_name,
      category: p.category,
      selling_price: p.selling_price,
      description: null,
    }));

    const { data: created, error: prodErr } = await supabase
      .from("products")
      .insert(productRows)
      .select("id, product_name");

    if (prodErr) throw prodErr;
    const createdList = (created ?? []) as Array<{
      id: string;
      product_name: string;
    }>;
    insertedProducts += createdList.length;

    const idByKey = new Map<string, string>();
    for (const row of createdList) {
      idByKey.set(normalizeProductKey(row.product_name), row.id);
    }

    const variantRows: Array<{
      product_id: string;
      ml: string;
      selling_price: number;
      is_active: boolean;
    }> = [];

    for (const item of chunk) {
      const productId = idByKey.get(normalizeProductKey(item.product_name));
      if (!productId) continue;
      for (const v of item.variants) {
        variantRows.push({
          product_id: productId,
          ml: v.ml,
          selling_price: v.selling_price,
          is_active: true,
        });
      }
    }

    if (variantRows.length > 0) {
      const { error: varErr } = await supabase
        .from("product_variants")
        .insert(variantRows);
      if (varErr) throw varErr;
      insertedVariants += variantRows.length;
    }
  }

  return { insertedProducts, insertedVariants, skippedDuplicates };
}
