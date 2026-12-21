"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { CategoryPicker } from "@/components/category-picker";
import { PatientForm } from "@/components/patient-form";
import { PageSpinner } from "@/components/ui";
import type { PatientDetail } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useCategories } from "@/lib/categories";

import { t } from "@/lib/i18n";
export function NewPatient() {
  const { user, authFetch } = useAuth();
  const router = useRouter();
  const cats = useCategories();
  const [picked, setPicked] = useState<string[] | null>(null);
  if (!user || !cats.categories) return <PageSpinner />;

  const options = cats.categories.filter(
    (c) => cats.isClinicAdmin || cats.mine.has(c.id),
  );
  const selected = picked ?? (cats.isClinicAdmin ? [] : [...cats.mine]);
  const showPicker = options.length > 0;

  return (
    <div className="max-w-3xl">
      <Link
        href="/app/patients"
        className="text-sm font-medium text-ink/55 hover:text-ink"
      >
        {t("← Patients")}
      </Link>
      <h1 className="mt-4 font-display text-3xl font-medium tracking-tight text-ink">
        {t("Nouveau patient")}
      </h1>
      <p className="mt-2 text-ink/60">
        {t("Seuls le prénom et le nom sont obligatoires.")}
      </p>

      <div className="mt-8 space-y-6 rounded-2xl border border-sand-200 bg-white p-6 sm:p-8">
        {showPicker && (
          <CategoryPicker
            options={options}
            value={selected}
            onChange={setPicked}
            hint={
              selected.length
                ? t(
                    "Seuls les membres de ces catégories (et les administrateurs) verront ce dossier.",
                  )
                : t(
                    "Sans catégorie, le dossier est visible par tout le cabinet.",
                  )
            }
          />
        )}
        <PatientForm
          withGuardian
          submitLabel={t("Créer le dossier")}
          onCancel={() => router.push("/app/patients")}
          onSubmit={async (input, guardian) => {
            const created = await authFetch<PatientDetail>("/patients", {
              method: "POST",
              body: {
                ...input,
                ...(showPicker ? { categoryIds: selected } : {}),
                guardians: guardian
                  ? [
                      {
                        relationship: guardian.relationship,
                        fullName: guardian.fullName,
                        phone: guardian.phone || null,
                      },
                    ]
                  : [],
              },
            });
            router.push(`/app/patients/${created.id}`);
          }}
        />
      </div>
    </div>
  );
}
