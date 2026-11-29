"use client";

import { ArrowDown, ArrowUp, ArrowUpDown, CheckSquare, ChevronLeft, ChevronRight, Square } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useTranslations } from "next-intl";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useMemo, useState, type ReactNode } from "react";

/**
 * Phase 5 — reusable DataTable.
 *
 * Typed, generic over the row type. Features: client sorting
 * (asc/desc via column accessors), pagination with selectable page
 * size, row selection with a bulk-action bar that appears when at
 * least one row is selected, empty state and a loading skeleton.
 * With `urlSync`, sort + page live in the URL search params (shareable,
 * back-button friendly) — the page must wrap it in <Suspense>, like
 * the other URL-synced lists in this codebase.
 */

export interface DataTableColumn<T> {
  key: string;
  header: ReactNode;
  /** Sortable value for this column. */
  accessor: (row: T) => string | number;
  render?: (row: T) => ReactNode;
  sortable?: boolean;
}

export interface DataTableBulkAction<T> {
  id: string;
  label: string;
  onAction: (selected: T[]) => void;
  /** Return a reason string to disable the action for this selection, or null to enable it. */
  disabledReason?: (selected: T[]) => string | null;
}

interface DataTableProps<T> {
  rows: T[];
  columns: DataTableColumn<T>[];
  rowKey: (row: T) => string;
  emptyText: string;
  pageSizeOptions?: number[];
  selectable?: boolean;
  bulkActions?: DataTableBulkAction<T>[];
  rowActions?: (row: T) => ReactNode;
  urlSync?: boolean;
  loading?: boolean;
}

type SortDir = "asc" | "desc";

export function DataTable<T>(props: DataTableProps<T>) {
  const { rows, columns, rowKey, emptyText, selectable, bulkActions, rowActions, urlSync, loading } = props;
  const pageSizeOptions = props.pageSizeOptions ?? [10, 25, 50];
  const t = useTranslations("DataTable");
  const reduceMotion = useReducedMotion();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const urlSort = urlSync ? searchParams.get("sort") : null;
  const urlPage = urlSync ? Number(searchParams.get("page") ?? 1) : 1;
  const [localSort, setLocalSort] = useState<{ key: string; dir: SortDir } | null>(null);
  const [localPage, setLocalPage] = useState(1);
  const [pageSize, setPageSize] = useState(pageSizeOptions[0]);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());

  const sort = useMemo<{ key: string; dir: SortDir } | null>(() => {
    if (!urlSync) return localSort;
    if (!urlSort) return null;
    return { key: urlSort.split(":")[0], dir: (urlSort.split(":")[1] as SortDir) ?? "asc" };
  }, [urlSync, urlSort, localSort]);
  const page = urlSync ? (Number.isFinite(urlPage) && urlPage > 0 ? urlPage : 1) : localPage;

  function updateUrl(next: { sort?: string | null; page?: number }) {
    const params = new URLSearchParams(searchParams.toString());
    if (next.sort !== undefined) {
      if (next.sort) params.set("sort", next.sort);
      else params.delete("sort");
    }
    if (next.page !== undefined) {
      if (next.page > 1) params.set("page", String(next.page));
      else params.delete("page");
    }
    router.replace(`${pathname}${params.toString() ? `?${params}` : ""}`, { scroll: false });
  }

  function toggleSort(column: DataTableColumn<T>) {
    if (column.sortable === false) return;
    const next: { key: string; dir: SortDir } =
      sort?.key === column.key
        ? { key: column.key, dir: sort.dir === "asc" ? "desc" : "asc" }
        : { key: column.key, dir: "asc" };
    if (urlSync) updateUrl({ sort: `${next.key}:${next.dir}`, page: 1 });
    else {
      setLocalSort(next);
      setLocalPage(1);
    }
  }

  function setPage(next: number) {
    if (urlSync) updateUrl({ page: next });
    else setLocalPage(next);
  }

  const sorted = useMemo(() => {
    if (!sort) return rows;
    const column = columns.find((c) => c.key === sort.key);
    if (!column) return rows;
    const factor = sort.dir === "asc" ? 1 : -1;
    return [...rows].sort((a, b) => {
      const va = column.accessor(a);
      const vb = column.accessor(b);
      if (typeof va === "number" && typeof vb === "number") return (va - vb) * factor;
      return String(va).localeCompare(String(vb)) * factor;
    });
  }, [rows, columns, sort]);

  const pageCount = Math.max(1, Math.ceil(sorted.length / pageSize));
  const safePage = Math.min(page, pageCount);
  const pageRows = sorted.slice((safePage - 1) * pageSize, safePage * pageSize);
  const selectedRows = useMemo(() => rows.filter((r) => selected.has(rowKey(r))), [rows, selected, rowKey]);
  const allPageSelected = pageRows.length > 0 && pageRows.every((r) => selected.has(rowKey(r)));

  function toggleRow(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function togglePage() {
    setSelected((prev) => {
      const next = new Set(prev);
      if (allPageSelected) pageRows.forEach((r) => next.delete(rowKey(r)));
      else pageRows.forEach((r) => next.add(rowKey(r)));
      return next;
    });
  }

  return (
    <div>
      <div className="overflow-x-auto rounded-3xl border border-border bg-surface">
        <table className="w-full min-w-[640px] text-sm">
          <thead>
            <tr className="border-b border-border text-start">
              {selectable && (
                <th className="w-10 px-4 py-3">
                  <button type="button" onClick={togglePage} aria-label={t("selectPage")} className="text-muted transition hover:text-foreground">
                    {allPageSelected ? <CheckSquare className="h-4 w-4" /> : <Square className="h-4 w-4" />}
                  </button>
                </th>
              )}
              {columns.map((column) => {
                const isSorted = sort?.key === column.key;
                return (
                  <th key={column.key} className="px-4 py-3 font-semibold text-muted">
                    {column.sortable === false ? (
                      column.header
                    ) : (
                      <button
                        type="button"
                        onClick={() => toggleSort(column)}
                        className="inline-flex items-center gap-1 transition hover:text-foreground"
                        aria-label={t("sortBy")}
                      >
                        {column.header}
                        {isSorted ? (
                          sort.dir === "asc" ? (
                            <ArrowUp className="h-3.5 w-3.5 text-teal" />
                          ) : (
                            <ArrowDown className="h-3.5 w-3.5 text-teal" />
                          )
                        ) : (
                          <ArrowUpDown className="h-3.5 w-3.5 opacity-50" />
                        )}
                      </button>
                    )}
                  </th>
                );
              })}
              {rowActions && <th className="px-4 py-3" />}
            </tr>
          </thead>
          <tbody>
            {loading
              ? Array.from({ length: 5 }).map((_, i) => (
                  <tr key={i} className="border-b border-border last:border-0">
                    <td colSpan={columns.length + (selectable ? 1 : 0) + (rowActions ? 1 : 0)} className="px-4 py-3">
                      <div className="h-4 animate-pulse rounded bg-surface-muted" />
                    </td>
                  </tr>
                ))
              : pageRows.map((row) => {
                  const id = rowKey(row);
                  return (
                    <tr key={id} className="border-b border-border transition last:border-0 hover:bg-surface-muted/60">
                      {selectable && (
                        <td className="px-4 py-3">
                          <button
                            type="button"
                            onClick={() => toggleRow(id)}
                            aria-label={t("selectRow")}
                            aria-pressed={selected.has(id)}
                            className="text-muted transition hover:text-foreground"
                          >
                            {selected.has(id) ? <CheckSquare className="h-4 w-4 text-teal" /> : <Square className="h-4 w-4" />}
                          </button>
                        </td>
                      )}
                      {columns.map((column) => (
                        <td key={column.key} className="px-4 py-3">
                          {column.render ? column.render(row) : String(column.accessor(row))}
                        </td>
                      ))}
                      {rowActions && <td className="px-4 py-3 text-end">{rowActions(row)}</td>}
                    </tr>
                  );
                })}
          </tbody>
        </table>
        {!loading && pageRows.length === 0 && <p className="p-8 text-center text-sm text-muted">{emptyText}</p>}
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-3 text-sm text-muted">
        <p>
          {t("showing", {
            from: sorted.length === 0 ? 0 : (safePage - 1) * pageSize + 1,
            to: Math.min(sorted.length, safePage * pageSize),
            total: sorted.length,
          })}
        </p>
        <div className="flex items-center gap-3">
          <label className="flex items-center gap-2">
            {t("pageSize")}
            <select
              value={pageSize}
              onChange={(e) => {
                setPageSize(Number(e.target.value));
                setPage(1);
              }}
              className="rounded-lg border border-border bg-surface px-2 py-1 text-foreground"
            >
              {pageSizeOptions.map((size) => (
                <option key={size} value={size}>
                  {size}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            disabled={safePage <= 1}
            onClick={() => setPage(safePage - 1)}
            className="rounded-lg border border-border bg-surface p-1.5 text-foreground transition enabled:hover:bg-surface-muted disabled:opacity-40"
            aria-label={t("prevPage")}
          >
            <ChevronLeft className="h-4 w-4 rtl:rotate-180" />
          </button>
          <span>
            {safePage} / {pageCount}
          </span>
          <button
            type="button"
            disabled={safePage >= pageCount}
            onClick={() => setPage(safePage + 1)}
            className="rounded-lg border border-border bg-surface p-1.5 text-foreground transition enabled:hover:bg-surface-muted disabled:opacity-40"
            aria-label={t("nextPage")}
          >
            <ChevronRight className="h-4 w-4 rtl:rotate-180" />
          </button>
        </div>
      </div>

      <AnimatePresence>
        {selectable && selectedRows.length > 0 && bulkActions && bulkActions.length > 0 && (
          <motion.div
            initial={reduceMotion ? false : { opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduceMotion ? undefined : { opacity: 0, y: 16 }}
            className="sticky bottom-4 mt-4 flex flex-wrap items-center gap-3 rounded-2xl border border-border bg-surface p-4 shadow-lg"
          >
            <span className="text-sm font-semibold">{t("selectedCount", { count: selectedRows.length })}</span>
            {bulkActions.map((action) => {
              const reason = action.disabledReason?.(selectedRows) ?? null;
              return (
                <span key={action.id} className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={reason !== null}
                    title={reason ?? undefined}
                    onClick={() => action.onAction(selectedRows)}
                    className="rounded-xl bg-teal px-4 py-2 text-sm font-bold text-teal-foreground transition enabled:hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {action.label}
                  </button>
                  {reason && <span className="text-xs text-muted">{reason}</span>}
                </span>
              );
            })}
            <button type="button" onClick={() => setSelected(new Set())} className="text-sm font-semibold text-muted transition hover:text-foreground">
              {t("clearSelection")}
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
