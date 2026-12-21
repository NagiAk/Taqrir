"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { PatientPicker } from "@/components/patient-picker";
import { useAuth } from "@/lib/auth";
import { InvoiceEditor } from "../invoice-editor";

import { t } from "@/lib/i18n";
export function NewInvoice() {
  const router = useRouter();
  const params = useSearchParams();
  const { authFetch } = useAuth();
  const patientId = params.get("patientId");

  return (
    <>
      <Link
        href="/app/invoices"
        className="text-sm font-medium text-ink/55 hover:text-ink"
      >
        {t("← Factures")}
      </Link>
      <h1 className="mt-4 mb-8 font-display text-4xl font-medium tracking-tight text-ink">
        {t("Nouvelle facture")}
      </h1>
      {patientId ? (
        <InvoiceEditor
          key={patientId}
          patientId={patientId}
          onSaved={(i) => router.push(`/app/invoices/${i.id}`)}
          onCancel={() => router.back()}
        />
      ) : (
        <div className="max-w-md">
          <PatientPicker
            value={null}
            onChange={(p) =>
              p && router.replace(`/app/invoices/new?patientId=${p.id}`)
            }
            authFetch={authFetch}
          />
        </div>
      )}
    </>
  );
}
