"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { Category } from "./api";
import { useAuth } from "./auth";

import { t } from "@/lib/i18n";
export function useCategories() {
  const { user, org, authFetch } = useAuth();
  const [categories, setCategories] = useState<Category[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const fetchList = useCallback(
    () => authFetch<Category[]>("/organizations/current/categories"),
    [authFetch],
  );

  useEffect(() => {
    let cancelled = false;
    fetchList()
      .then((list) => !cancelled && setCategories(list))
      .catch(
        (err) =>
          !cancelled &&
          setError(
            err instanceof Error ? err.message : t("Une erreur est survenue."),
          ),
      );
    return () => {
      cancelled = true;
    };
  }, [fetchList]);

  const reload = useCallback(
    () => fetchList().then(setCategories),
    [fetchList],
  );

  return useMemo(() => {
    const isClinicAdmin = org?.role === "owner" || org?.role === "admin";
    const mine = new Set<string>();
    const leadOf = new Set<string>();
    for (const c of categories ?? []) {
      const me = c.members.find((m) => m.userId === user?.id);
      if (me) mine.add(c.id);
      if (me?.isLead) leadOf.add(c.id);
    }
    return {
      categories,
      setCategories,
      error,
      reload,
      isClinicAdmin,
      mine,
      leadOf,
      canManage: (categoryId: string) =>
        isClinicAdmin || leadOf.has(categoryId),
      name: (categoryId: string | null) =>
        categories?.find((c) => c.id === categoryId)?.name ?? null,
    };
  }, [categories, error, reload, org?.role, user?.id]);
}
