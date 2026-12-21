"use client";

import Link from "next/link";
import { useId, useState, type ComponentProps, type ReactNode } from "react";

import { t } from "@/lib/i18n";
const cx = (...classes: (string | false | null | undefined)[]) =>
  classes.filter(Boolean).join(" ");

export function Button({
  variant = "primary",
  loading = false,
  className,
  children,
  disabled,
  ...props
}: ComponentProps<"button"> & { variant?: Variant; loading?: boolean }) {
  return (
    <button
      {...props}
      disabled={disabled || loading}
      className={buttonClass(variant, className)}
    >
      {loading && <Spinner />}
      {children}
    </button>
  );
}

type Variant = "primary" | "secondary" | "ghost";

const buttonClass = (variant: Variant, className?: string) =>
  cx(
    "inline-flex h-11 items-center justify-center gap-2 rounded-xl px-5 text-sm font-medium transition",
    "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500",
    "disabled:cursor-not-allowed disabled:opacity-60",
    variant === "primary" &&
      "bg-brand-700 text-white shadow-sm hover:bg-brand-800",
    variant === "secondary" &&
      "border border-sand-200 bg-white text-ink hover:bg-sand-100",
    variant === "ghost" && "text-brand-700 hover:bg-brand-50",
    className,
  );

/** A link that looks like a button (never nest a <button> inside a link). */
export function ButtonLink({
  variant = "primary",
  className,
  ...props
}: ComponentProps<typeof Link> & { variant?: Variant }) {
  return <Link {...props} className={buttonClass(variant, className)} />;
}

export function Spinner({ className }: { className?: string }) {
  return (
    <svg
      className={cx("size-4 animate-spin", className)}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden
    >
      <circle
        cx="12"
        cy="12"
        r="9"
        stroke="currentColor"
        strokeOpacity=".25"
        strokeWidth="3"
      />
      <path
        d="M21 12a9 9 0 0 0-9-9"
        stroke="currentColor"
        strokeWidth="3"
        strokeLinecap="round"
      />
    </svg>
  );
}

type FieldProps = ComponentProps<"input"> & {
  label: string;
  error?: string;
  hint?: ReactNode;
};

export function TextField({
  label,
  error,
  hint,
  className,
  id,
  ...props
}: FieldProps) {
  const autoId = useId();
  const inputId = id ?? autoId;
  return (
    <div className={className}>
      <label
        htmlFor={inputId}
        className="mb-1.5 block text-sm font-medium text-ink"
      >
        {label}
      </label>
      <input
        id={inputId}
        aria-invalid={!!error}
        aria-describedby={error || hint ? `${inputId}-desc` : undefined}
        {...props}
        className={cx(
          "h-11 w-full rounded-xl border bg-white px-3.5 text-[15px] text-ink placeholder:text-ink/35 transition",
          "focus:outline-none focus:ring-4",
          error
            ? "border-clay-500 focus:ring-clay-500/15"
            : "border-sand-200 hover:border-brand-200 focus:border-brand-500 focus:ring-brand-500/15",
        )}
      />
      {(error || hint) && (
        <p
          id={`${inputId}-desc`}
          className={cx(
            "mt-1.5 text-[13px]",
            error ? "text-clay-500" : "text-ink/55",
          )}
        >
          {error ?? hint}
        </p>
      )}
    </div>
  );
}

export function PasswordField(props: Omit<FieldProps, "type">) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="relative">
      <TextField {...props} type={visible ? "text" : "password"} />
      <button
        type="button"
        onClick={() => setVisible((v) => !v)}
        className="absolute right-2 top-[34px] rounded-lg px-2 py-1.5 text-xs font-medium text-ink/55 hover:bg-sand-100 hover:text-ink"
        aria-label={
          visible ? t("Masquer le mot de passe") : t("Afficher le mot de passe")
        }
      >
        {visible ? t("Masquer") : t("Afficher")}
      </button>
    </div>
  );
}

export function ChoiceCards<T extends string>({
  label,
  name,
  value,
  onChange,
  options,
  error,
}: {
  label: string;
  name: string;
  value: T | null;
  onChange: (value: T) => void;
  options: { value: T; title: string; description?: string }[];
  error?: string;
}) {
  return (
    <fieldset>
      <legend className="mb-1.5 text-sm font-medium text-ink">{label}</legend>
      <div className="grid grid-cols-2 gap-2.5">
        {options.map((o) => {
          const checked = value === o.value;
          return (
            <label
              key={o.value}
              className={cx(
                "cursor-pointer rounded-xl border bg-white p-3.5 transition",
                "has-[:focus-visible]:ring-4 has-[:focus-visible]:ring-brand-500/20",
                checked
                  ? "border-brand-500 bg-brand-50 ring-1 ring-brand-500"
                  : "border-sand-200 hover:border-brand-200",
              )}
            >
              <input
                type="radio"
                name={name}
                value={o.value}
                checked={checked}
                onChange={() => onChange(o.value)}
                className="sr-only"
              />
              <span className="block text-sm font-medium text-ink">
                {o.title}
              </span>
              {o.description && (
                <span className="mt-0.5 block text-[13px] leading-snug text-ink/55">
                  {o.description}
                </span>
              )}
            </label>
          );
        })}
      </div>
      {error && <p className="mt-1.5 text-[13px] text-clay-500">{error}</p>}
    </fieldset>
  );
}

export function Alert({ children }: { children: ReactNode }) {
  return (
    <div
      role="alert"
      className="rounded-xl border border-clay-500/25 bg-clay-500/8 px-4 py-3 text-sm text-clay-500"
    >
      {children}
    </div>
  );
}

export function Logo({ light = false }: { light?: boolean }) {
  return (
    <span className="inline-flex items-baseline gap-2">
      <span
        className={cx(
          "font-display text-2xl font-semibold tracking-tight",
          light ? "text-white" : "text-brand-800",
        )}
      >
        Taqrir
      </span>
      <span
        lang="ar"
        dir="rtl"
        className={cx("text-lg", light ? "text-brand-200" : "text-brand-500")}
      >
        تقرير
      </span>
    </span>
  );
}

const controlClass = (error?: string) =>
  cx(
    "w-full rounded-xl border bg-white px-3.5 text-[15px] text-ink transition focus:outline-none focus:ring-4",
    error
      ? "border-clay-500 focus:ring-clay-500/15"
      : "border-sand-200 hover:border-brand-200 focus:border-brand-500 focus:ring-brand-500/15",
  );

export function SelectField({
  label,
  error,
  hint,
  className,
  id,
  children,
  ...props
}: ComponentProps<"select"> & {
  label: string;
  error?: string;
  hint?: ReactNode;
}) {
  const autoId = useId();
  const selectId = id ?? autoId;
  return (
    <div className={className}>
      <label
        htmlFor={selectId}
        className="mb-1.5 block text-sm font-medium text-ink"
      >
        {label}
      </label>
      <select
        id={selectId}
        aria-invalid={!!error}
        {...props}
        className={cx(controlClass(error), "h-11")}
      >
        {children}
      </select>
      {(error || hint) && (
        <p
          className={cx(
            "mt-1.5 text-[13px]",
            error ? "text-clay-500" : "text-ink/55",
          )}
        >
          {error ?? hint}
        </p>
      )}
    </div>
  );
}

export function TextAreaField({
  label,
  error,
  hint,
  className,
  id,
  ...props
}: ComponentProps<"textarea"> & {
  label: string;
  error?: string;
  hint?: ReactNode;
}) {
  const autoId = useId();
  const areaId = id ?? autoId;
  return (
    <div className={className}>
      <label
        htmlFor={areaId}
        className="mb-1.5 block text-sm font-medium text-ink"
      >
        {label}
      </label>
      <textarea
        id={areaId}
        aria-invalid={!!error}
        {...props}
        className={cx(
          controlClass(error),
          "field-sizing-content min-h-24 py-3 leading-relaxed",
        )}
      />
      {(error || hint) && (
        <p
          className={cx(
            "mt-1.5 text-[13px]",
            error ? "text-clay-500" : "text-ink/55",
          )}
        >
          {error ?? hint}
        </p>
      )}
    </div>
  );
}

export function Card({
  title,
  action,
  children,
  className,
}: {
  title?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={cx("rounded-2xl border border-sand-200 bg-white", className)}
    >
      {(title || action) && (
        <header className="flex items-center justify-between gap-4 border-b border-sand-200 px-6 py-4">
          <h2 className="font-medium text-ink">{title}</h2>
          {action}
        </header>
      )}
      <div className="px-6 py-5">{children}</div>
    </section>
  );
}

export function PageSpinner() {
  return (
    <div className="flex justify-center py-24 text-brand-600" aria-busy>
      <Spinner className="size-6" />
      <span className="sr-only">{t("Chargement…")}</span>
    </div>
  );
}
