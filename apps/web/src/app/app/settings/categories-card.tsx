"use client";

import { useEffect, useState, type FormEvent } from "react";
import {
  Alert,
  Button,
  Card,
  SelectField,
  Spinner,
  TextField,
} from "@/components/ui";
import type { Category, Member } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useCategories } from "@/lib/categories";
import { ROLE_LABELS } from "@/lib/labels";

import { t } from "@/lib/i18n";
const message = (err: unknown) =>
  err instanceof Error ? err.message : t("Une erreur est survenue.");
const plural = (n: number, one: string, many: string) =>
  `${n} ${n > 1 ? many : one}`;

export function CategoriesCard() {
  const { authFetch } = useAuth();
  const cats = useCategories();
  const [members, setMembers] = useState<Member[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const base = "/organizations/current/categories";

  useEffect(() => {
    let cancelled = false;
    authFetch<Member[]>("/organizations/current/members")
      .then((m) => !cancelled && setMembers(m))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [authFetch]);

  async function run(fn: () => Promise<unknown>) {
    setError(null);
    try {
      const res = await fn();
      if (Array.isArray(res)) cats.setCategories(res as Category[]);
      else await cats.reload();
    } catch (err) {
      setError(message(err));
    }
  }

  const list = cats.categories;
  const assigned = new Set(
    list?.flatMap((c) => c.members.map((m) => m.userId)),
  );
  // Owners and admins see every file anyway; only the others are limited by having no category.
  const unassigned =
    members?.filter(
      (m) =>
        !assigned.has(m.userId) && m.role !== "owner" && m.role !== "admin",
    ) ?? [];

  return (
    <Card title={t("Catégories")} className="lg:col-span-2">
      <div className="space-y-5">
        <p className="text-sm text-ink/60">
          {t(
            "Regroupez l’équipe (par exemple « Orthophonie », « Psychologie », « Pôle adultes »). Chaque membre ne voit que les patients de ses catégories, plus ceux qui n’en ont aucune ; le titulaire et les administrateurs voient tout. Les responsables gèrent les membres et les modèles de leur catégorie.",
          )}
        </p>
        {cats.isClinicAdmin && (
          <NewCategory
            onCreate={(name) =>
              run(() => authFetch(base, { method: "POST", body: { name } }))
            }
          />
        )}
        {error && <Alert>{error}</Alert>}
        {cats.error && <Alert>{cats.error}</Alert>}

        {!list ? (
          <Spinner className="text-brand-700" />
        ) : list.length === 0 ? (
          <p className="rounded-xl bg-sand-50 px-4 py-3 text-sm text-ink/60">
            {t(
              "Aucune catégorie pour l’instant : tout le cabinet voit tous les patients.",
            )}
          </p>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {list.map((c) => (
              <CategoryBlock
                key={c.id}
                category={c}
                members={members ?? []}
                isClinicAdmin={cats.isClinicAdmin}
                canManage={cats.canManage(c.id)}
                onRename={(name) =>
                  run(() =>
                    authFetch(`${base}/${c.id}`, {
                      method: "PATCH",
                      body: { name },
                    }),
                  )
                }
                onDelete={() =>
                  run(() => authFetch(`${base}/${c.id}`, { method: "DELETE" }))
                }
                onSet={(userId, isLead) =>
                  run(() =>
                    authFetch<Category[]>(`${base}/${c.id}/members/${userId}`, {
                      method: "PUT",
                      body: isLead === undefined ? {} : { isLead },
                    }),
                  )
                }
                onRemove={(userId) =>
                  run(() =>
                    authFetch<Category[]>(`${base}/${c.id}/members/${userId}`, {
                      method: "DELETE",
                    }),
                  )
                }
              />
            ))}
          </div>
        )}

        {list &&
          list.length > 0 &&
          cats.isClinicAdmin &&
          unassigned.length > 0 && (
            <div className="rounded-xl border border-dashed border-sand-200 px-4 py-3">
              <p className="text-sm font-medium text-ink/70">
                {t("Sans catégorie")}
              </p>
              <p className="mt-1 text-sm text-ink/55">
                {unassigned
                  .map((m) => `${m.firstName} ${m.lastName}`)
                  .join(", ")}{" "}
                {t(": ne voient que les patients sans catégorie.")}
              </p>
            </div>
          )}
      </div>
    </Card>
  );
}

function NewCategory({
  onCreate,
}: {
  onCreate: (name: string) => Promise<void>;
}) {
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    await onCreate(name.trim());
    setBusy(false);
    setName("");
  }
  return (
    <form onSubmit={submit} className="flex flex-wrap items-end gap-2">
      <TextField
        label={t("Nouvelle catégorie")}
        value={name}
        onChange={(e) => setName(e.target.value)}
        placeholder={t("Ex. Orthophonie")}
        className="min-w-56 flex-1"
        maxLength={80}
      />
      <Button type="submit" loading={busy} disabled={name.trim().length < 2}>
        {t("Créer")}
      </Button>
    </form>
  );
}

function CategoryBlock({
  category: c,
  members,
  isClinicAdmin,
  canManage,
  onRename,
  onDelete,
  onSet,
  onRemove,
}: {
  category: Category;
  members: Member[];
  isClinicAdmin: boolean;
  canManage: boolean;
  onRename: (name: string) => Promise<void>;
  onDelete: () => Promise<void>;
  onSet: (userId: string, isLead?: boolean) => Promise<void>;
  onRemove: (userId: string) => Promise<void>;
}) {
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(c.name);
  const [adding, setAdding] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const inside = new Set(c.members.map((m) => m.userId));
  const candidates = members.filter((m) => !inside.has(m.userId));

  const act = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    await fn();
    setBusy(null);
  };

  return (
    <section className="rounded-xl border border-sand-200">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-sand-100 px-4 py-3">
        {renaming ? (
          <form
            className="flex flex-1 gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void act("rename", async () => {
                await onRename(name.trim());
                setRenaming(false);
              });
            }}
          >
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              aria-label={t("Nom de la catégorie")}
              className="h-9 min-w-0 flex-1 rounded-lg border border-sand-200 px-3 text-sm focus:border-brand-500 focus:outline-none"
              autoFocus
            />
            <Button
              className="h-9"
              type="submit"
              loading={busy === "rename"}
              disabled={name.trim().length < 2}
            >
              {t("OK")}
            </Button>
          </form>
        ) : (
          <div>
            <h3 className="font-medium text-ink">{c.name}</h3>
            <p className="text-xs text-ink/50">
              {plural(c.members.length, "membre", "membres")} ·{" "}
              {plural(c.patientCount, "patient", "patients")} ·{" "}
              {plural(c.templateCount, t("modèle"), t("modèles"))}
            </p>
          </div>
        )}
        {isClinicAdmin && !renaming && (
          <div className="flex gap-1">
            <Button
              variant="ghost"
              className="h-8 px-3 text-sm"
              onClick={() => setRenaming(true)}
            >
              {t("Renommer")}
            </Button>
            <Button
              variant="ghost"
              className="h-8 px-3 text-sm text-clay-500 hover:bg-clay-500/10"
              loading={busy === "delete"}
              title={
                c.patientCount || c.templateCount
                  ? t("Retirez d’abord ses patients et modèles")
                  : undefined
              }
              onClick={() => void act("delete", onDelete)}
            >
              {t("Supprimer")}
            </Button>
          </div>
        )}
      </header>

      <ul className="divide-y divide-sand-100">
        {c.members.length === 0 && (
          <li className="px-4 py-3 text-sm text-ink/50">
            {t("Aucun membre.")}
          </li>
        )}
        {c.members.map((m) => (
          <li
            key={m.userId}
            className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5"
          >
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm text-ink">
                {m.firstName} {m.lastName}
                {m.isLead && (
                  <span className="ms-2 rounded-full bg-brand-50 px-2 py-0.5 text-xs font-medium text-brand-700">
                    {t("Responsable")}
                  </span>
                )}
              </p>
              <p className="truncate text-xs text-ink/50">
                {t(ROLE_LABELS[m.role])} · {m.email}
              </p>
            </div>
            {isClinicAdmin && (
              <Button
                variant="ghost"
                className="h-8 px-2.5 text-xs"
                loading={busy === `lead-${m.userId}`}
                onClick={() =>
                  void act(`lead-${m.userId}`, () => onSet(m.userId, !m.isLead))
                }
              >
                {m.isLead ? t("Retirer responsable") : t("Nommer responsable")}
              </Button>
            )}
            {canManage && (isClinicAdmin || !m.isLead) && (
              <Button
                variant="ghost"
                className="h-8 px-2.5 text-xs text-clay-500 hover:bg-clay-500/10"
                loading={busy === `rm-${m.userId}`}
                onClick={() =>
                  void act(`rm-${m.userId}`, () => onRemove(m.userId))
                }
              >
                {t("Retirer")}
              </Button>
            )}
          </li>
        ))}
      </ul>

      {canManage && candidates.length > 0 && (
        <form
          className="flex items-end gap-2 border-t border-sand-100 px-4 py-3"
          onSubmit={(e) => {
            e.preventDefault();
            void act("add", async () => {
              await onSet(adding);
              setAdding("");
            });
          }}
        >
          <SelectField
            label={t("Ajouter un membre")}
            value={adding}
            onChange={(e) => setAdding(e.target.value)}
            className="flex-1"
          >
            <option value="">{t("Choisir…")}</option>
            {candidates.map((m) => (
              <option key={m.userId} value={m.userId}>
                {m.firstName} {m.lastName} ({t(ROLE_LABELS[m.role])})
              </option>
            ))}
          </SelectField>
          <Button
            type="submit"
            className="h-11"
            loading={busy === "add"}
            disabled={!adding}
          >
            {t("Ajouter")}
          </Button>
        </form>
      )}
    </section>
  );
}
