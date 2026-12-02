/**
 * WhatsAppService
 * Single responsibility: deliver a WhatsApp message payload safely.
 *
 * Uses wa.me deep-link (no sensitive API tokens are shipped to client browsers).
 * If WhatsApp Business Cloud API is ever added, invoke it via a server-side
 * endpoint or Supabase Edge Function with server-only secrets (never VITE_*).
 */

import type { WhatsAppPayload } from "./MessageBuilder";

export async function sendWhatsAppMessage(payload: WhatsAppPayload): Promise<void> {
  const url = `https://wa.me/${encodeURIComponent(payload.recipientPhone)}?text=${encodeURIComponent(payload.messageText)}`;
  window.open(url, "_blank", "noopener,noreferrer");
}
