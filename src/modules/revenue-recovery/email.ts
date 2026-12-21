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
    ? `${shop} tem uma vaga para ${service} com ${staff} em ${day} às ${time}. Consulte os detalhes e confirme através da ligação privada. Responda se precisar de ajuda. A vaga ainda não está reservada.`
    : `${shop} has an opening for ${service} with ${staff} on ${day} at ${time}. Review and confirm using your private link. Reply if you need help. The time is not reserved.`;
}

export async function deliverOffer(
  config: NonNullable<ReturnType<typeof emailConfig>>,
  offer: {
    id: string;
    email: string;
    message: string;
    token: string;
    bookingLink: string;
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
          (pt ? "Ver e confirmar marcação" : "Review and confirm appointment") +
          ": " +
          offer.bookingLink +
          "\n" +
          (pt
            ? "Ligação válida por 24 horas ou até 30 minutos antes da marcação, conforme o que ocorrer primeiro. Não partilhe."
            : "Private link expires in 24 hours or 30 minutes before the appointment, whichever comes first. Do not share.") +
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
