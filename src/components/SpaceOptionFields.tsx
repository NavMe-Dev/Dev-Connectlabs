import { useEffect, useMemo, useRef, useState } from "react";

import { t, useTranslation } from "../i18n";
import {
  SPACE_CATEGORIES,
  spaceTypesForCategory,
} from "../lib/space-categories";
import "./SpaceOptionFields.css";
import type { Row } from "../lib/types";

type SpaceOptionKind = "category" | "type";

type Option = { name: string };

export function SpaceOptionFields({
  category,
  type,
  onCategoryChange,
  onTypeChange,
  categories = [],
  types = [],
  managed = false,
}: {
  category: string;
  type: string;
  onCategoryChange: (value: string) => void;
  onTypeChange: (value: string) => void;
  categories?: Row[];
  types?: Row[];
  managed?: boolean;
}) {
  useTranslation();
  // Capture only the saved pair: a legacy type must never become a new-space option.
  const [saved] = useState(() => ({ category, type }));
  const [open, setOpen] = useState<SpaceOptionKind | null>(null);
  const [search, setSearch] = useState("");
  const categoryTrigger = useRef<HTMLButtonElement>(null);
  const typeTrigger = useRef<HTMLButtonElement>(null);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopImmediatePropagation();
      setOpen(null);
      (open === "category" ? categoryTrigger : typeTrigger).current?.focus();
    };
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !root.current?.contains(event.target))
        setOpen(null);
    };
    window.addEventListener("keydown", onKeyDown, true);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [open]);

  const categoryOptions = useMemo(() => {
    const names: string[] = managed
      ? categories
          .filter((row) => row.is_active !== false)
          .sort((a, b) => Number(a.sort_order || 0) - Number(b.sort_order || 0))
          .map((row) => String(row.name))
      : [...SPACE_CATEGORIES];
    if (saved.category && !names.includes(saved.category))
      names.unshift(saved.category);
    return names.map((name) => ({ name }));
  }, [saved.category, managed, categories]);
  const typeOptions = useMemo(() => {
    const names = managed
      ? types
          .filter(
            (row) =>
              row.is_active !== false &&
              row.category_id ===
                categories.find((item) => item.name === category)?.id,
          )
          .sort((a, b) => Number(a.sort_order || 0) - Number(b.sort_order || 0))
          .map((row) => String(row.name))
      : [...spaceTypesForCategory(category)];
    if (
      category === saved.category &&
      saved.type &&
      !names.includes(saved.type)
    )
      names.unshift(saved.type);
    return names.map((name) => ({ name }));
  }, [category, saved, managed, categories, types]);

  function showMenu(kind: SpaceOptionKind) {
    setSearch("");
    setOpen((current) => (current === kind ? null : kind));
  }

  function chooseCategory(value: string) {
    onCategoryChange(value);
    if (
      !(
        managed
          ? types
              .filter(
                (row) =>
                  row.is_active !== false &&
                  row.category_id ===
                    categories.find((item) => item.name === value)?.id,
              )
              .map((row) => row.name)
          : spaceTypesForCategory(value)
      ).includes(type) &&
      !(value === saved.category && type === saved.type)
    )
      onTypeChange("");
    setOpen(null);
  }

  function dropdown(kind: SpaceOptionKind, value: string, options: Option[]) {
    const label = kind === "category" ? "Category" : "Space type";
    const choices = options.filter((option) =>
      `${option.name} ${t(option.name)}`
        .toLocaleLowerCase()
        .includes(search.toLocaleLowerCase()),
    );
    const trigger = kind === "category" ? categoryTrigger : typeTrigger;
    return (
      <div className="space-option-control">
        <span className="space-option-label">{t(label)} *</span>
        <button
          ref={trigger}
          id={`space-option-${kind}`}
          type="button"
          className="space-option-trigger"
          aria-label={t(label)}
          aria-required="true"
          aria-haspopup="dialog"
          aria-expanded={open === kind}
          aria-controls={`space-option-menu-${kind}`}
          onClick={() => showMenu(kind)}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown" && open !== kind) {
              event.preventDefault();
              showMenu(kind);
            }
          }}
        >
          <span>{value ? t(value) : `${t("Select")} ${t(label)}`}</span>
          <span aria-hidden="true">⌄</span>
        </button>
        <input
          type="hidden"
          name={kind === "category" ? "category" : "type"}
          value={value}
        />
        {open === kind && (
          <div
            id={`space-option-menu-${kind}`}
            className="space-option-menu"
            role="dialog"
            aria-label={t(label)}
          >
            <label className="space-option-search">
              <span className="visually-hidden">
                {t("Search {{value0}}", { value0: t(label) })}
              </span>
              <input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder={t("Search {{value0}}", { value0: t(label) })}
                autoFocus
              />
            </label>
            <div className="space-option-list">
              {choices.map((option) => (
                <div className="space-option-row" key={option.name}>
                  <button
                    type="button"
                    className="space-option-choice"
                    aria-pressed={value === option.name}
                    onClick={() =>
                      kind === "category"
                        ? chooseCategory(option.name)
                        : (onTypeChange(option.name), setOpen(null))
                    }
                  >
                    {t(option.name)}
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-option-fields" ref={root}>
      {dropdown("category", category, categoryOptions)}
      {dropdown("type", type, typeOptions)}
    </div>
  );
}
