import React, { useCallback, useEffect, useRef, useState } from "react";
import { Loader2, Trash2 } from "lucide-react";
import { toast } from "sonner";
import type { Category } from "@/lib/data/story";
import { fetchArticleCategoryCounts, fetchCategories, invalidatePublicContentCache } from "@/lib/data/archive";
import { SLUG_PATTERN, addShelf, deleteShelf, saveShelfOrder, slugify, updateShelf, SHELF_DESCRIPTION_MAX, SHELF_NAME_MAX } from "@/lib/data/desk";
import { countLabel } from "@/lib/article-utils";
import { categoryDescription, shelfBlurb } from "@/lib/category-copy";
import { resting } from "@/lib/utils";
import { useDiscardGuard } from "@/hooks/use-discard-guard";
import { useFocusAfter } from "@/hooks/use-focus-after";
import { DeskFailed, DeskHeading, DeskLoading } from "./DeskLines";
import type { DeskConfirm } from "./types";

type Lang = "en" | "ro";

/**
 * The desk's Shelves (the redesign's AdminApp): the order here is the order
 * on the site, and each shelf's description shows on its page. A new shelf
 * goes last.
 */
export const DeskShelves: React.FC<{ language: Lang; confirm: DeskConfirm }> = ({ language, confirm }) => {
  const en = language === "en";
  const [shelves, setShelves] = useState<Category[] | null>(null);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState({ en: "", ro: "" });
  const openedAs = useRef({ en: "", ro: "" });
  const dirty = editing !== null && (draft.en !== openedAs.current.en || draft.ro !== openedAs.current.ro);
  const mayDiscard = useDiscardGuard(dirty, en ? "Discard your changes to this shelf?" : "Renunți la modificările făcute acestui raft?");
  const [busy, setBusy] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const focusAfter = useFocusAfter(list);

  const [failed, setFailed] = useState(false);
  const load = useCallback(async () => {
    invalidatePublicContentCache();
    try {
      setFailed(false);
      const [cats, n] = await Promise.all([fetchCategories(), fetchArticleCategoryCounts().catch(() => ({} as Record<string, number>))]);
      setShelves(cats);
      setCounts(n);
    } catch {
      setShelves(null);
      setFailed(true);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const move = async (i: number, d: -1 | 1) => {
    if (!shelves || busy) return;
    const j = i + d;
    if (j < 0 || j >= shelves.length) return;
    const next = shelves.slice();
    [next[i], next[j]] = [next[j], next[i]];
    const before = shelves;
    focusAfter(`[data-shelf="${shelves[i].id}"] [data-move="${d}"]`);
    setShelves(next);
    setBusy(true);
    try {
      await saveShelfOrder(next.map((c) => c.id));
    } catch {
      setShelves(before);
      toast.error(en ? "The order could not be saved." : "Ordinea nu a putut fi salvată.");
    } finally {
      setBusy(false);
    }
  };

  const save = async (id: string) => {
    setBusy(true);
    try {
      await updateShelf(id, { descriptionEn: draft.en, descriptionRo: draft.ro });
      focusAfter(`[data-shelf="${id}"] [data-edit]`);
      setEditing(null);
      toast.success(en ? "Saved." : "Salvat.");
      await load();
    } catch {
      toast.error(en ? "The description could not be saved." : "Descrierea nu a putut fi salvată.");
    } finally {
      setBusy(false);
    }
  };

  const askDelete = (c: Category) => {
    const stories = counts[c.id] || 0;
    confirm({
      title: en ? `Delete the shelf “${c.nameEn}”?` : `Ștergi raftul „${c.nameRo}”?`,
      description: stories > 0
        ? (en
          ? `Its stories stay on the site (${countLabel(stories, "story", "en")}), but without a shelf until you give each one another.`
          : `Poveștile de pe el rămân pe site (${countLabel(stories, "story", "ro")}), dar fără raft până îi dai fiecăreia altul.`)
        : (en ? "There are no published stories on it." : "Nu are povești publicate."),
      confirmLabel: en ? "Delete" : "Șterge",
      onConfirm: async () => {
        try {
          await deleteShelf(c.id);
          toast.success(en ? "Shelf deleted." : "Raft șters.");
          await load();
        } catch {
          toast.error(en ? "The shelf could not be deleted." : "Raftul nu a putut fi șters.");
        }
      },
    });
  };

  const heading = <DeskHeading>{en ? "Shelves" : "Rafturi"}</DeskHeading>;
  if (failed) return <>{heading}<DeskFailed language={language} onRetry={() => { void load(); }}>{en ? "The shelves could not be loaded." : "Rafturile nu au putut fi încărcate."}</DeskFailed></>;
  if (!shelves) return <>{heading}<DeskLoading>{en ? "Gathering the shelves…" : "Adunăm rafturile…"}</DeskLoading></>;

  return (
    <>
      <div>
        {heading}
        <p className="m-0 mt-3" style={{ fontSize: 16, lineHeight: 1.6, color: "var(--text-dim)" }}>
          {en ? "Order here is the order on the site. Descriptions show on each shelf page." : "Ordinea de aici e ordinea de pe site. Descrierile apar pe pagina fiecărui raft."}
        </p>
      </div>
      <div ref={list} className="grid gap-4 items-start grid-cols-[repeat(auto-fill,minmax(min(100%,340px),1fr))]">
        {shelves.map((c, i) => {
          const name = en ? c.nameEn : c.nameRo;
          const on = editing === c.id;
          return (
            <div key={c.id} data-shelf={c.id} className="rs-desk-card" style={{ padding: 18, borderColor: on ? "var(--gold-deep)" : undefined }}>
              <div className="flex items-baseline justify-between gap-3">
                <span className="font-display min-w-0" style={{ fontSize: 24, lineHeight: 1.1, color: "var(--parchment)", overflowWrap: "anywhere" }}>{name}</span>
                <span className="shrink-0" style={{ fontFamily: "var(--ui)", fontSize: 12, color: "var(--text-mute)" }}>{countLabel(counts[c.id] || 0, "story", language)}</span>
              </div>
              <p className="m-0 mt-1 mb-2 font-mono" style={{ fontSize: 12, color: "var(--text-mute)", overflowWrap: "anywhere" }}>{c.slug}</p>
              {on ? (
                <div className="grid grid-cols-1 gap-3">
                  {(["en", "ro"] as const).map((l) => (
                    <label key={l} className="rs-field-label grid grid-cols-1 gap-1.5">
                      {l === "en" ? (en ? "Description (English)" : "Descriere (engleză)") : (en ? "Description (Romanian)" : "Descriere (română)")}
                      <textarea
                        rows={3}
                        lang={l}
                        maxLength={SHELF_DESCRIPTION_MAX}
                        placeholder={categoryDescription(c.slug, l === "en" ? c.nameEn : c.nameRo, l)}
                        value={draft[l]}
                        onChange={(e) => setDraft((d) => ({ ...d, [l]: e.target.value }))}
                        className="rs-desk-input"
                        style={{ minHeight: 84, padding: "10px 12px", fontFamily: "var(--serif)", fontSize: 16, lineHeight: 1.5, resize: "vertical" }}
                      />
                    </label>
                  ))}
                  <p className="m-0" style={{ fontFamily: "var(--ui)", fontSize: 12, color: "var(--text-mute)" }}>
                    {en ? "Left empty, a language keeps the line shown in grey." : "Lăsată goală, o limbă păstrează rândul afișat cu gri."}
                  </p>
                  <div className="flex gap-2">
                    <button type="button" className="rs-btn" style={{ minHeight: 36, padding: "0 16px", fontSize: 12.5 }} {...resting(busy, () => { void save(c.id); })}>{en ? "Save" : "Salvează"}</button>
                    <button type="button" className="rs-link-quiet" onClick={() => { if (mayDiscard()) { focusAfter(`[data-shelf="${c.id}"] [data-edit]`); setEditing(null); } }}>{en ? "Cancel" : "Renunță"}</button>
                  </div>
                </div>
              ) : (
                <>
                  <p className="m-0 mb-3" style={{ fontSize: 15, lineHeight: 1.5, color: "var(--text-dim)" }}>{shelfBlurb(c, language)}</p>
                  <div className="flex items-center gap-2">
                    <button type="button" data-edit className="rs-btn rs-btn-ghost" style={{ minHeight: 36, padding: "0 14px", fontSize: 12.5 }}
                      onClick={() => {
                        if (!mayDiscard()) return;
                        focusAfter(`[data-shelf="${c.id}"] textarea`);
                        openedAs.current = { en: c.descriptionEn || "", ro: c.descriptionRo || "" };
                        setDraft(openedAs.current);
                        setEditing(c.id);
                      }}>
                      {en ? "Edit" : "Editează"}<span className="sr-only"> {name}</span>
                    </button>
                    <button type="button" className="rs-icon-act" data-move="-1" {...resting(busy || i === 0, () => { void move(i, -1); })} aria-label={en ? `Move ${name} up` : `Mută ${name} mai sus`}>↑</button>
                    <button type="button" className="rs-icon-act" data-move="1" {...resting(busy || i === shelves.length - 1, () => { void move(i, 1); })} aria-label={en ? `Move ${name} down` : `Mută ${name} mai jos`}>↓</button>
                    <button type="button" className="rs-icon-act is-danger ml-auto" onClick={() => askDelete(c)} aria-label={en ? `Delete ${name}` : `Șterge ${name}`} title={en ? "Delete" : "Șterge"}>
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </>
              )}
            </div>
          );
        })}
      </div>
      <AddShelf
        language={language}
        taken={shelves.map((c) => c.slug)}
        // A new shelf goes last in the site's order.
        nextOrder={Math.max(0, ...shelves.map((c) => c.sortOrder ?? 0)) + 1}
        onAdded={load}
      />
    </>
  );
};

/** The form under the list. The address follows the English name until it is written by hand. */
const AddShelf: React.FC<{ language: Lang; taken: string[]; nextOrder: number; onAdded: () => Promise<void> }> = ({ language, taken, nextOrder, onAdded }) => {
  const en = language === "en";
  const [names, setNames] = useState({ en: "", ro: "" });
  const [slug, setSlug] = useState("");
  const [ownSlug, setOwnSlug] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const slugTaken = en ? "Another shelf already has this address." : "Un alt raft are deja această adresă.";

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const shelf = { nameEn: names.en.trim(), nameRo: names.ro.trim(), slug: slug.trim(), sortOrder: nextOrder };
    if (!shelf.nameEn || !shelf.nameRo || !shelf.slug) { setError(en ? "Fill in both names and the address." : "Completează ambele nume și adresa."); return; }
    if (!SLUG_PATTERN.test(shelf.slug)) { setError(en ? "The address takes lowercase letters, digits and single hyphens, like old-maps." : "Adresa poate avea litere mici fără diacritice, cifre și cratime simple, ca harti-vechi."); return; }
    if (taken.includes(shelf.slug)) { setError(slugTaken); return; }
    setBusy(true);
    setError(null);
    try {
      await addShelf(shelf);
      setNames({ en: "", ro: "" });
      setSlug("");
      setOwnSlug(false);
      toast.success(en ? "Shelf added." : "Raft adăugat.");
      await onAdded();
    } catch (err) {
      setError((err as { code?: string } | null)?.code === "23505" ? slugTaken : (en ? "The shelf could not be added. Try again." : "Raftul nu a putut fi adăugat. Încearcă din nou."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="rs-desk-card grid grid-cols-1 gap-4 max-w-[520px]" noValidate>
      <h3 className="rs-display" style={{ fontSize: 26, lineHeight: 1.15, letterSpacing: 0 }}>{en ? "Add a shelf" : "Adaugă un raft"}</h3>
      {(["en", "ro"] as const).map((l) => (
        <label key={l} className="rs-field-label grid grid-cols-1 gap-1.5">
          {l === "en" ? (en ? "Name (English)" : "Nume (engleză)") : (en ? "Name (Romanian)" : "Nume (română)")}
          <input
            type="text"
            lang={l}
            maxLength={SHELF_NAME_MAX}
            value={names[l]}
            onChange={(e) => {
              setNames((n) => ({ ...n, [l]: e.target.value }));
              if (l === "en" && !ownSlug) setSlug(slugify(e.target.value, SHELF_NAME_MAX));
            }}
            className="rs-desk-input"
          />
        </label>
      ))}
      <label className="rs-field-label grid grid-cols-1 gap-1.5">
        {en ? "Address on the site" : "Adresa pe site"}
        <input
          type="text"
          maxLength={SHELF_NAME_MAX}
          autoCapitalize="none"
          spellCheck={false}
          placeholder={en ? "e.g. old-maps" : "ex. harti-vechi"}
          value={slug}
          onChange={(e) => { setOwnSlug(e.target.value !== ""); setSlug(e.target.value.toLowerCase()); }}
          className="rs-desk-input font-mono"
        />
      </label>
      {error && <p role="alert" className="m-0 font-ui text-[13.5px]" style={{ color: "var(--danger)" }}>{error}</p>}
      <button type="submit" className="rs-btn justify-center" style={{ minHeight: 44 }} aria-disabled={busy || undefined}>
        {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
        {en ? "Add shelf" : "Adaugă raftul"}
      </button>
    </form>
  );
};
