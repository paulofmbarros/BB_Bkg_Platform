import { createHash } from "node:crypto";
import { z } from "zod";
import { appointmentDate, slotLabel } from "../bookings/types";

export function emailConfig(slug: string, demo: boolean) {
  const {
    RESEND_API_KEY: key,
    RECOVERY_EMAIL_FROM: from,
    RECOVERY_EMAIL_TENANT: tenant,
    APP_ORIGIN: origin,
  } = process.env;
  if (
    demo ||
    tenant !== slug ||
    !key ||
    !origin ||
    !process.env.SUPABASE_SERVICE_ROLE_KEY ||
    !z.email().safeParse(from).success ||
    !from ||
    !URL.canParse(origin) ||
    new URL(origin).origin !== origin ||
    !origin.startsWith("https://")
  )
    return null;
  return { key, from, origin };
}

export function tokenHash(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export function offerMessage(
  shop: string,
  service: string,
  staff: string,
  start: string,
  locale: "en" | "pt",
) {
  const day = appointmentDate(start, locale);
  const time = slotLabel(start, locale);
  return locale === "pt"
    ? `${shop} tem uma vaga para ${service} com ${staff} em ${day} às ${time}. Responda a este email se tiver interesse. A vaga ainda não está reservada.`
    : `${shop} has an opening for ${service} with ${staff} on ${day} at ${time}. Reply to this email if interested. The time is not reserved.`;
}

export async function deliverOffer(
  config: NonNullable<ReturnType<typeof emailConfig>>,
  offer: {
    id: string;
    email: string;
    message: string;
    token: string;
    locale: "en" | "pt";
  },
  send = fetch,
) {
  const pt = offer.locale === "pt";
  const link =
    config.origin +
    "/unsubscribe?token=" +
    offer.token +
    "&lang=" +
    offer.locale;
  try {
    const response = await send("https://api.resend.com/emails", {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(10000),
      headers: {
        Authorization: "Bearer " + config.key,
        "Content-Type": "application/json",
        "Idempotency-Key": "recovery/" + offer.id,
      },
      body: JSON.stringify({
        from: config.from,
        to: [offer.email],
        subject: pt ? "Horário disponível" : "Appointment available",
        text:
          offer.message +
          "\n\n" +
          (pt
            ? "Cancelar emails de marketing"
            : "Unsubscribe from marketing emails") +
          ": " +
          link,
        headers: {
          "List-Unsubscribe": "<" + link + ">",
          "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
        },
      }),
    });
    if ([400, 401, 403, 422, 429].includes(response.status))
      return { state: "failed", provider: "" };
    if (response.ok) {
      const result = z
        .object({ id: z.string().min(1) })
        .safeParse(await response.json());
      if (result.success)
        return { state: "accepted", provider: result.data.id };
    }
  } catch {
    // The provider may already have accepted the request. Suppress repeat sends.
  }
  return { state: "unknown", provider: "" };
}
