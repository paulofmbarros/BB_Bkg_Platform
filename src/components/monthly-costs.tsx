"use client";
import { useActionState } from "react";
import { saveCosts } from "@/modules/revenue-intelligence/save-costs";
import type { Costs } from "@/modules/revenue-intelligence/break-even";

export function MonthlyCosts({
  slug,
  month,
  costs,
  pt,
}: {
  slug: string;
  month: string;
  costs: Costs | null;
  pt: boolean;
}) {
  const [state, action, pending] = useActionState(
    saveCosts.bind(null, slug, month),
    "",
  );
  return (
    <form action={action}>
      <label className="field">
        {pt ? "Custos fixos (€)" : "Fixed costs (€)"}
        <input
          name="fixed"
          inputMode="decimal"
          required
          pattern="[0-9]{1,7}([.,][0-9]{1,2})?"
          placeholder="2400"
          defaultValue={costs ? costs.fixed_minor / 100 : ""}
        />
      </label>
      <label className="field">
        {pt ? "Custos variáveis (%)" : "Variable costs (%)"}
        <input
          name="variable"
          inputMode="decimal"
          required
          pattern="[0-9]{1,2}([.,][0-9]{1,2})?"
          defaultValue={(costs?.variable_bps ?? 0) / 100}
        />
      </label>
      <button className="button secondary" disabled={pending}>
        {pt ? "Guardar custos" : "Save costs"}
      </button>
      <span role="status">
        {state === "saved"
          ? pt
            ? "Custos guardados."
            : "Costs saved."
          : state === "invalid"
            ? pt
              ? "Verifique os valores."
              : "Check the amounts."
            : state === "error"
              ? pt
                ? "Erro ao guardar. Tente novamente."
                : "Could not save. Try again."
              : ""}
      </span>
    </form>
  );
}
