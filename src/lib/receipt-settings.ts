import { supabase } from "./supabase";
import { STORE } from "./store";
import {
  sanitizeHttpUrl,
  sanitizeText,
  verifyImageMagicBytes,
} from "./security";

export interface ReceiptSettings {
  shop_name: string;
  logo_url: string;
  address: string;
  contact_number: string;
  email: string;
  gst_number: string;
  footer_message: string;
  updated_at?: string;
}

const DEFAULT_FOOTER_MESSAGE = "Thank You! Visit Again";
const SETTINGS_ROW_ID = "default";
const CACHE_TTL_MS = 60_000;
const MAX_LOGO_BYTES = 2 * 1024 * 1024; // 2 MB
const ALLOWED_LOGO_TYPES: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
};

let cachedSettings: ReceiptSettings | null = null;
let cacheTimestamp = 0;

export function getDefaultReceiptSettings(): ReceiptSettings {
  return {
    shop_name: STORE.name,
    logo_url: "",
    address: STORE.addressLines.join("\n"),
    contact_number: STORE.phone,
    email: "",
    gst_number: STORE.gst,
    footer_message: DEFAULT_FOOTER_MESSAGE,
  };
}

export function getAddressLines(address: string): string[] {
  return address
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

export function normalizeReceiptSettings(
  row?: Partial<ReceiptSettings> | null,
): ReceiptSettings {
  const defaults = getDefaultReceiptSettings();
  if (!row) return defaults;

  const shopName = sanitizeText(row.shop_name, 120) || defaults.shop_name;
  const logoUrl = row.logo_url ? sanitizeHttpUrl(row.logo_url) : "";
  const address =
    row.address !== undefined
      ? sanitizeText(row.address, 400, true)
      : defaults.address;
  const contactNumber = sanitizeText(row.contact_number, 40);
  const email = sanitizeText(row.email, 120);
  const gstNumber = sanitizeText(row.gst_number, 40);
  const footerMessage =
    sanitizeText(row.footer_message, 200) || defaults.footer_message;

  return {
    shop_name: shopName,
    logo_url: logoUrl,
    address,
    contact_number: contactNumber,
    email,
    gst_number: gstNumber,
    footer_message: footerMessage,
    updated_at: row.updated_at,
  };
}

export function invalidateReceiptSettingsCache(): void {
  cachedSettings = null;
  cacheTimestamp = 0;
}

export async function fetchReceiptSettings(
  forceRefresh = false,
): Promise<ReceiptSettings> {
  if (
    !forceRefresh &&
    cachedSettings &&
    Date.now() - cacheTimestamp < CACHE_TTL_MS
  ) {
    return cachedSettings;
  }

  try {
    const { data, error } = await supabase
      .from("receipt_settings")
      .select(
        "shop_name, logo_url, address, contact_number, email, gst_number, footer_message, updated_at",
      )
      .eq("id", SETTINGS_ROW_ID)
      .maybeSingle();

    if (error) {
      // Gracefully fall back to STORE defaults if table hasn't been migrated yet
      return cachedSettings ?? getDefaultReceiptSettings();
    }

    const resolved = data
      ? normalizeReceiptSettings(data)
      : getDefaultReceiptSettings();

    cachedSettings = resolved;
    cacheTimestamp = Date.now();
    return resolved;
  } catch {
    return cachedSettings ?? getDefaultReceiptSettings();
  }
}

export async function saveReceiptSettings(
  input: ReceiptSettings,
): Promise<ReceiptSettings> {
  const normalized = normalizeReceiptSettings(input);
  const updatedAt = new Date().toISOString();

  const { data, error } = await supabase
    .from("receipt_settings")
    .upsert(
      {
        id: SETTINGS_ROW_ID,
        shop_name: normalized.shop_name,
        logo_url: normalized.logo_url,
        address: normalized.address,
        contact_number: normalized.contact_number,
        email: normalized.email,
        gst_number: normalized.gst_number,
        footer_message: normalized.footer_message,
        updated_at: updatedAt,
      },
      { onConflict: "id" },
    )
    .select(
      "shop_name, logo_url, address, contact_number, email, gst_number, footer_message, updated_at",
    )
    .single();

  if (error) {
    const msg = error.message || "Failed to save receipt settings.";
    if (error.code === "PGRST205" || error.code === "42P01") {
      throw new Error(
        "Receipt settings table is missing in Supabase. Please run RECEIPT_SETTINGS_MIGRATION.sql in Supabase SQL Editor first.",
      );
    }
    throw new Error(msg);
  }

  const saved = normalizeReceiptSettings(data);
  cachedSettings = saved;
  cacheTimestamp = Date.now();
  return saved;
}

export async function uploadCompanyLogo(file: File): Promise<string> {
  const ext = ALLOWED_LOGO_TYPES[file.type];
  if (!ext) {
    throw new Error("Please upload a PNG, JPG, or WEBP logo image.");
  }
  if (file.size > MAX_LOGO_BYTES) {
    throw new Error("Logo file must be smaller than 2 MB.");
  }
  const validMagic = await verifyImageMagicBytes(file);
  if (!validMagic) {
    throw new Error("Invalid image file content. Please upload a real PNG, JPG, or WEBP image.");
  }

  const path = `logos/company-logo.${ext}`;
  const { error } = await supabase.storage
    .from("invoices")
    .upload(path, file, {
      contentType: file.type,
      upsert: true,
    });

  if (error) {
    throw new Error(error.message || "Failed to upload company logo.");
  }

  const { data } = supabase.storage.from("invoices").getPublicUrl(path);
  // Bust browser/CDN cache whenever a logo is re-uploaded
  return `${data.publicUrl}?v=${Date.now()}`;
}
