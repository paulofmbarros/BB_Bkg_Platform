"use client";
import { useEffect, useState, useRef } from "react";
import { money } from "@/lib/format";
import { appointmentDate, slotLabel } from "@/modules/bookings/types";
import { offerQuote, type OfferQuote } from "@/modules/revenue-recovery/offer";

async function requestOffer(body: unknown) {
  const response = await fetch("/api/booking/offer", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (response.status === 409) return null;
  if (!response.ok) throw new Error("Offer unavailable");
  return response.json();
}

export function OfferReview({ locale }: { locale: "en" | "pt" }) {
  const pt = locale === "pt";
  const [quote, setQuote] = useState<OfferQuote>();
  const [state, setState] = useState<
    "loading" | "ready" | "busy" | "unavailable" | "used" | "error"
  >("loading");
  const token = useRef("");
  const management = useRef("");
  useEffect(() => {
    let active = true;
    const reload = () => window.location.reload();
    window.addEventListener("hashchange", reload);
    token.current = window.location.hash.slice(1);
    if (!/^[a-f0-9]{64}$/.test(token.current)) setState("unavailable");
    else
      requestOffer({ action: "review", token: token.current })
        .then((data) => {
          if (!active) return;
          if (!data) return setState("unavailable");
          if (data.booked) return setState("used");
          setQuote(offerQuote.parse(data));
          setState("ready");
        })
        .catch(() => {
          if (active) setState("error");
        });
    return () => {
      active = false;
      window.removeEventListener("hashchange", reload);
    };
  }, []);
  async function confirm() {
    if (!quote || state !== "ready") return;
    setState("busy");
    management.current ||= Array.from(
      crypto.getRandomValues(new Uint8Array(32)),
      (b) => b.toString(16).padStart(2, "0"),
    ).join("");
    try {
      const result = await requestOffer({
        action: "confirm",
        token: token.current,
        quote,
        management: management.current,
      });
      if (!result?.booked) return setState("unavailable");
      if (result.used) return setState("used");
      window.location.replace("/manage#" + management.current);
    } catch {
      setState("error");
    }
  }
  if (state === "loading")
    return (
      <p role="status">
        {pt ? "A verificar disponibilidade…" : "Checking availability…"}
      </p>
    );
  if (state === "used")
    return (
      <p role="status">
        {pt
          ? "Esta ligação já foi utilizada. Consulte a ligação de gestão guardada ou contacte o espaço."
          : "This offer has already been booked. Use your saved management link or contact the shop."}
      </p>
    );
  if (state === "error")
    return (
      <div role="alert">
        <p>
          {pt
            ? "Não foi possível verificar a marcação."
            : "We couldn’t verify the appointment."}
        </p>
        <button
          className="button shop-button"
          onClick={() => (quote ? setState("ready") : window.location.reload())}
        >
          {pt ? "Tentar novamente" : "Try again"}
        </button>
      </div>
    );
  if (!quote || state === "unavailable")
    return (
      <div role="alert">
        <p>
          {pt
            ? "A oferta expirou, o horário deixou de estar disponível ou as condições mudaram. Abra novamente a ligação para verificar."
            : "The offer expired, the time is unavailable or the terms changed. Reopen the link to check again."}
        </p>
        <a className="button shop-button" href="/book">
          {pt ? "Ver outros horários" : "Find another time"}
        </a>
      </div>
    );
  const when = (date: string) =>
    appointmentDate(date, locale) + " · " + slotLabel(date, locale);
  return (
    <section className="panel offer-review">
      <h2>
        {quote.service} · {money(quote.price, locale)}
      </h2>
      <strong>{when(quote.starts_at)}</strong>
      <p>
        {quote.staff} · {quote.minutes} min
      </p>
      <p>{quote.address}</p>
      {quote.deposit > 0 ? (
        <p>
          {pt
            ? `Depósito após confirmação: ${money(quote.deposit, locale)}. Reembolsável até ${quote.window} h antes da marcação.`
            : `Deposit due after confirmation: ${money(quote.deposit, locale)}. Refundable until ${quote.window} hours before the appointment.`}
        </p>
      ) : (
        <p>{pt ? "Sem depósito." : "No deposit required."}</p>
      )}
      <p>
        {pt
          ? "O horário só fica reservado após confirmação. Oferta válida até "
          : "The time is only reserved once confirmed. Offer expires "}
        {when(quote.expires)}.
      </p>
      <button
        className="button shop-button"
        disabled={state === "busy"}
        onClick={confirm}
      >
        {pt ? "Confirmar marcação" : "Confirm appointment"}
      </button>
    </section>
  );
}
