"use client";
import { Notice } from "@/components/feedback";
import { useRef, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { LoaderCircle, X } from "lucide-react";
import type { ActionResult } from "@/modules/businesses/actions";
import { useTranslations } from "@/i18n/provider";

export function SubmitButton({
  children = "Save changes",
  className = "button primary",
}: {
  children?: ReactNode;
  className?: string;
}) {
  const { pending } = useFormStatus();
  const t = useTranslations();
  return (
    <button
      className={className}
      type="submit"
      disabled={pending}
      aria-busy={pending}
    >
      {pending ? (
        <LoaderCircle aria-hidden="true" size={16} className="spin" />
      ) : null}
      {pending ? t("Saving…") : children}
    </button>
  );
}
export function FormNotice({ state }: { state: ActionResult }) {
  const t = useTranslations();
  if (!state.message) return null;
  return <Notice ok={state.ok}>{t(state.message)}</Notice>;
}
export function Modal({
  label,
  title,
  children,
  className = "button secondary",
  icon,
}: {
  label: string;
  title: string;
  children: ReactNode;
  className?: string;
  icon?: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const t = useTranslations();
  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        className={className}
        onClick={() => ref.current?.showModal()}
      >
        {icon}
        {label}
      </button>
      <dialog
        ref={ref}
        className="modal"
        aria-label={title}
        onClick={(event) => {
          if (event.target === event.currentTarget) ref.current?.close();
        }}
      >
        <div className="modal-head">
          <h2>{title}</h2>
          <button
            type="button"
            className="icon-button"
            aria-label={t("Close dialog")}
            onClick={() => ref.current?.close()}
          >
            <X size={20} />
          </button>
        </div>
        {children}
      </dialog>
    </>
  );
}
