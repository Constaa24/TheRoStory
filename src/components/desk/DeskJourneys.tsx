import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowDown, ArrowUp, Loader2, Pencil, Plus, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import type { ArticleCard, Journey } from "@/lib/data/story";
import { fetchAtlasArticles } from "@/lib/data/archive";
import { deleteJourney, fetchAdminJourneys, saveJourney, JOURNEY_LIMITS, SLUG_PATTERN, slugify } from "@/lib/data/desk";
import { countLabel } from "@/lib/article-utils";
import { cn, isAbortError, resting, scrollBehavior } from "@/lib/utils";
import { useDiscardGuard } from "@/hooks/use-discard-guard";
import { useFocusAfter } from "@/hooks/use-focus-after";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { DeskEmpty, DeskFailed, DeskHeading, DeskLoading } from "./DeskLines";
import type { DeskConfirm } from "./types";

const EMPTY: Journey = { id: "", titleEn: "", titleRo: "", introEn: "", introRo: "", sortOrder: 0, isPublished: false, stops: [] };

const label = "font-ui text-[13px] font-bold text-[color:var(--text-dim)]";

/**
 * The desk's Journeys: curated walks through published stories, shown on the
 * Atlas. Admins only (the database enforces it; writers don't see the
 * section). The form opens beside the list, or under it on a phone.
 */
export const DeskJourneys: React.FC<{ language: "en" | "ro"; confirm: DeskConfirm }> = ({ language, confirm }) => {
  const en = language === "en";
  const [journeys, setJourneys] = useState<Journey[] | undefined>(undefined);
  const [stories, setStories] = useState<ArticleCard[]>([]);
  const [loadFailed, setLoadFailed] = useState(false);
  const [draft, setDraft] = useState<Journey | null>(null);
  const [originalId, setOriginalId] = useState<string | undefined>(undefined);
  const [idTouched, setIdTouched] = useState(false);
  const [saving, setSaving] = useState(false);
  // Why the journey was not saved, said in the form itself.
  const [problem, setProblem] = useState<string | null>(null);
  const [addStop, setAddStop] = useState("");
  // The journey as it was when the form opened, to tell whether Cancel would lose anything.
  const openedAs = useRef("");
  const dirty = draft !== null && JSON.stringify(draft) !== openedAs.current;
  const mayDiscard = useDiscardGuard(dirty, en ? "Discard your changes to this journey?" : "Renunți la modificările făcute acestui traseu?");

  // The form can open below the screen: it is brought into view, and the
  // keyboard goes with it. Closing it goes back to the button that opened it.
  const formTitle = useRef<HTMLHeadingElement>(null);
  const openedBy = useRef<HTMLElement | null>(null);
  const [opened, setOpened] = useState(0);
  useEffect(() => {
    const title = formTitle.current;
    if (!opened || !title) return;
    title.focus({ preventScroll: true });
    const { top } = title.getBoundingClientRect();
    if (top < 90 || top > window.innerHeight * 0.6) title.scrollIntoView({ block: "start", behavior: scrollBehavior() });
  }, [opened]);
  const shut = () => {
    setDraft(null);
    const button = openedBy.current;
    requestAnimationFrame(() => { if (button?.isConnected) button.focus(); });
  };
  const close = () => { if (mayDiscard()) shut(); };

  const load = useCallback(async () => {
    setLoadFailed(false);
    try {
      const [js, articles] = await Promise.all([fetchAdminJourneys(), fetchAtlasArticles()]);
      setJourneys(js);
      setStories(articles.slice().sort((a, b) => a.titleEn.localeCompare(b.titleEn)));
    } catch (e) {
      if (!isAbortError(e)) {
        console.error("Error loading journeys:", e);
        setLoadFailed(true);
      }
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const storyById = useMemo(() => new Map(stories.map((s) => [s.id, s])), [stories]);
  const title = (id: string) => {
    const s = storyById.get(id);
    return s ? (en ? s.titleEn : s.titleRo) : (en ? "(unpublished or deleted story)" : "(poveste nepublicată sau ștearsă)");
  };

  const openForm = (journey: Journey, id: string | undefined, button: HTMLElement) => {
    if (!mayDiscard()) return;
    openedAs.current = JSON.stringify(journey);
    openedBy.current = button;
    setDraft(journey);
    setOriginalId(id);
    setIdTouched(id !== undefined);
    setAddStop("");
    setProblem(null);
    setOpened((n) => n + 1);
  };
  const set = (patch: Partial<Journey>) => { setProblem(null); setDraft((d) => (d ? { ...d, ...patch } : d)); };
  const stopList = useRef<HTMLDivElement>(null);
  const focusAfter = useFocusAfter(stopList);
  const move = (i: number, by: -1 | 1) => {
    focusAfter(`[data-stop="${i + by}"] [data-move="${by}"]`);
    setDraft((d) => {
      if (!d) return d;
      const stops = d.stops.slice();
      const [s] = stops.splice(i, 1);
      stops.splice(i + by, 0, s);
      return { ...d, stops };
    });
  };
  const takeOff = (i: number, stops: string[]) => {
    focusAfter(stops.length > 1 ? `[data-stop="${Math.min(i, stops.length - 2)}"] [data-remove]` : "select");
    set({ stops: stops.filter((_, k) => k !== i) });
  };

  const idValid = !!draft && SLUG_PATTERN.test(draft.id);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft || saving) return;
    const missing = [
      !draft.titleEn.trim() && (en ? "the English title" : "titlul în engleză"),
      !draft.titleRo.trim() && (en ? "the Romanian title" : "titlul în română"),
      !idValid && (en ? "a link id that works" : "un id valid pentru link"),
      draft.stops.length < 2 && (en ? "at least two stops" : "cel puțin două opriri"),
    ].filter(Boolean);
    if (missing.length) { setProblem(`${en ? "Still missing" : "Mai lipsesc"}: ${missing.join(", ")}.`); return; }
    setSaving(true);
    try {
      await saveJourney(draft, originalId);
      toast.success(en ? "Journey saved." : "Traseu salvat.");
      shut();
      await load();
    } catch (error) {
      console.error("Error saving journey:", error);
      const code = (error as { code?: string } | null)?.code;
      setProblem(code === "23505"
        ? (en ? "Another journey already has this link id." : "Un alt traseu are deja acest id.")
        // The database's own errors are English and technical; ours are not.
        : !code && error instanceof Error && error.message ? error.message
          : (en ? "The journey could not be saved. Try again." : "Traseul nu a putut fi salvat. Încearcă din nou."));
    } finally {
      setSaving(false);
    }
  };

  const askDelete = (j: Journey) => confirm({
    title: en ? "Delete this journey?" : "Ștergi acest traseu?",
    description: en
      ? `“${j.titleEn}” will disappear from the Atlas. The stories themselves are not affected.`
      : `„${j.titleRo}” va dispărea de pe Atlas. Poveștile în sine nu sunt afectate.`,
    confirmLabel: en ? "Delete" : "Șterge",
    onConfirm: async () => {
      try {
        await deleteJourney(j.id);
        toast.success(en ? "Journey deleted." : "Traseu șters.");
        if (originalId === j.id) setDraft(null);
        await load();
      } catch (e) {
        console.error("Error deleting journey:", e);
        toast.error(en ? "The journey could not be deleted." : "Traseul nu a putut fi șters.");
      }
    },
  });

  const heading = (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <DeskHeading>{en ? "Journeys" : "Trasee"}</DeskHeading>
        {journeys && (
          <Button size="sm" onClick={(e) => openForm({ ...EMPTY, sortOrder: journeys.length + 1 }, undefined, e.currentTarget)}>
            <Plus />{en ? "New journey" : "Traseu nou"}
          </Button>
        )}
      </div>
      <p className="m-0 mt-3" style={{ fontSize: 16, lineHeight: 1.6, color: "var(--text-dim)" }}>
        {en
          ? "Curated walks through published stories, shown on the Atlas in this order. Only published journeys appear there."
          : "Trasee curate prin poveștile publicate, afișate pe Atlas în această ordine. Doar traseele publicate apar acolo."}
      </p>
    </div>
  );
  if (loadFailed) return <>{heading}<DeskFailed language={language} onRetry={() => { void load(); }}>{en ? "The journeys could not be loaded." : "Traseele nu au putut fi încărcate."}</DeskFailed></>;
  if (!journeys) return <>{heading}<DeskLoading>{en ? "Gathering the journeys…" : "Adunăm traseele…"}</DeskLoading></>;

  const available = stories.filter((s) => !draft?.stops.includes(s.id));

  return (
    <>
      {heading}
      <div className={cn("grid grid-cols-1 gap-6 items-start", draft && "lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]")}>
        {/* The whole width while no form is open, one column beside it when one is. */}
        <div className={cn("grid grid-cols-1 gap-3", !draft && "sm:grid-cols-2 min-[1480px]:grid-cols-3")}>
          {journeys.length === 0 && <div className="rs-desk-card col-span-full"><DeskEmpty>{en ? "No journeys yet." : "Încă nu există trasee."}</DeskEmpty></div>}
          {journeys.map((j) => (
            <div key={j.id} className="rs-desk-card" style={{ borderColor: draft && originalId === j.id ? "var(--gold-deep)" : undefined }}>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="m-0 font-display text-[20px] leading-tight" style={{ color: "var(--parchment)", overflowWrap: "anywhere" }}>{en ? j.titleEn : j.titleRo}</p>
                  <p className="m-0 mt-1.5 font-mono text-[12px]" style={{ color: "var(--text-mute)", overflowWrap: "anywhere" }}>{j.id}</p>
                  <p className="m-0 mt-0.5 font-ui text-[12px]" style={{ color: "var(--text-mute)" }}>{countLabel(j.stops.length, "stop", language)} · {j.isPublished ? (en ? "Published" : "Publicat") : (en ? "Draft" : "Ciornă")}</p>
                </div>
                <div className="flex gap-1.5 shrink-0">
                  <button type="button" className="rs-icon-act" onClick={(e) => openForm({ ...j, stops: j.stops.slice() }, j.id, e.currentTarget)} aria-label={en ? `Edit ${j.titleEn}` : `Editează ${j.titleRo}`} title={en ? "Edit" : "Editează"}><Pencil className="h-4 w-4" /></button>
                  <button type="button" className="rs-icon-act is-danger" onClick={() => askDelete(j)} aria-label={en ? `Delete ${j.titleEn}` : `Șterge ${j.titleRo}`} title={en ? "Delete" : "Șterge"}><Trash2 className="h-4 w-4" /></button>
                </div>
              </div>
            </div>
          ))}
        </div>

        {draft && (
          <form onSubmit={save} noValidate className="rs-desk-card grid grid-cols-1 gap-4">
            <div className="flex items-center justify-between gap-3">
              <h3 ref={formTitle} tabIndex={-1} className="rs-display outline-none" style={{ fontSize: 26, lineHeight: 1.15, letterSpacing: 0 }}>{originalId ? (en ? "Edit journey" : "Editează traseul") : (en ? "New journey" : "Traseu nou")}</h3>
              <button type="button" className="rs-icon-act" onClick={close} disabled={saving} aria-label={en ? "Close" : "Închide"}><X className="h-4 w-4" /></button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-2">
                <label htmlFor="jr-title-en" className={label}>{en ? "Title (English)" : "Titlu (engleză)"}</label>
                <Input id="jr-title-en" lang="en" value={draft.titleEn} maxLength={JOURNEY_LIMITS.TITLE_MAX}
                  onChange={(e) => set({ titleEn: e.target.value, ...(idTouched ? {} : { id: slugify(e.target.value, JOURNEY_LIMITS.ID_MAX) }) })} />
              </div>
              <div className="space-y-2">
                <label htmlFor="jr-title-ro" className={label}>{en ? "Title (Romanian)" : "Titlu (română)"}</label>
                <Input id="jr-title-ro" lang="ro" value={draft.titleRo} maxLength={JOURNEY_LIMITS.TITLE_MAX} onChange={(e) => set({ titleRo: e.target.value })} />
              </div>
            </div>
            <div className="space-y-2">
              <label htmlFor="jr-id" className={label}>{en ? "Link id" : "Id pentru link"}</label>
              <Input id="jr-id" value={draft.id} maxLength={JOURNEY_LIMITS.ID_MAX} className="font-mono" autoCapitalize="none" spellCheck={false} aria-describedby="jr-id-help"
                onChange={(e) => { setIdTouched(true); set({ id: e.target.value.toLowerCase() }); }} aria-invalid={!!draft.id && !idValid} />
              {originalId && draft.id !== originalId && (
                <p role="alert" className="m-0 font-ui text-[13px]" style={{ color: "var(--danger)" }}>
                  {en ? "Changing the id breaks links already shared (/map?journey=" : "Schimbarea id-ului strică linkurile deja distribuite (/map?journey="}{originalId})
                </p>
              )}
              <p id="jr-id-help" className="m-0 font-ui text-[12.5px]" style={{ color: "var(--text-mute)", overflowWrap: "anywhere" }}>
                {draft.id && !idValid
                  ? (en ? "Lowercase letters, digits and single hyphens only." : "Doar litere mici fără diacritice, cifre și cratime simple.")
                  : `/map?journey=${draft.id || "…"}`}
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-2">
                <label htmlFor="jr-intro-en" className={label}>{en ? "Intro (English)" : "Introducere (engleză)"}</label>
                <Textarea id="jr-intro-en" lang="en" rows={3} value={draft.introEn} maxLength={JOURNEY_LIMITS.INTRO_MAX} onChange={(e) => set({ introEn: e.target.value })} />
              </div>
              <div className="space-y-2">
                <label htmlFor="jr-intro-ro" className={label}>{en ? "Intro (Romanian)" : "Introducere (română)"}</label>
                <Textarea id="jr-intro-ro" lang="ro" rows={3} value={draft.introRo} maxLength={JOURNEY_LIMITS.INTRO_MAX} onChange={(e) => set({ introRo: e.target.value })} />
              </div>
            </div>

            <div ref={stopList} className="space-y-2">
              <p className={cn("m-0", label)}>{en ? "Stops, in walking order" : "Opriri, în ordinea parcurgerii"}</p>
              {draft.stops.length === 0 && <p className="m-0 font-ui text-[13px]" style={{ color: "var(--text-mute)" }}>{en ? "Add at least two stories." : "Adaugă cel puțin două povești."}</p>}
              <ol className="list-none m-0 p-0 grid grid-cols-1 gap-1.5">
                {draft.stops.map((id, i) => (
                  <li key={id} data-stop={i} className="flex items-center gap-1.5 rounded-xl px-3 py-1.5" style={{ border: "1px solid var(--line-soft)", background: "var(--paper)" }}>
                    <span className="font-ui text-[12px] font-bold w-5 shrink-0" style={{ color: "var(--gold)" }}>{i + 1}</span>
                    <span className="flex-1 min-w-0 truncate font-display text-[17px]" title={title(id)}>{title(id)}</span>
                    <Button variant="ghost" size="icon" className="h-8 w-8" data-move="-1" {...resting(i === 0, () => move(i, -1))} aria-label={en ? `Move ${title(id)} up` : `Mută ${title(id)} mai sus`}><ArrowUp /></Button>
                    <Button variant="ghost" size="icon" className="h-8 w-8" data-move="1" {...resting(i === draft.stops.length - 1, () => move(i, 1))} aria-label={en ? `Move ${title(id)} down` : `Mută ${title(id)} mai jos`}><ArrowDown /></Button>
                    <Button variant="ghost" size="icon" className="h-8 w-8" style={{ color: "var(--danger)" }} data-remove onClick={() => takeOff(i, draft.stops)} aria-label={en ? `Remove ${title(id)}` : `Elimină ${title(id)}`}><X /></Button>
                  </li>
                ))}
              </ol>
              <div className="flex items-center gap-2">
                <label htmlFor="jr-add" className="sr-only">{en ? "Story to add" : "Poveste de adăugat"}</label>
                <select id="jr-add" value={addStop} onChange={(e) => setAddStop(e.target.value)} className="rs-select flex-1 min-w-0">
                  <option value="">{en ? "Choose a published story…" : "Alege o poveste publicată…"}</option>
                  {available.map((s) => <option key={s.id} value={s.id}>{en ? s.titleEn : s.titleRo}</option>)}
                </select>
                <Button variant="outline" size="sm"
                  {...resting(!addStop || draft.stops.length >= JOURNEY_LIMITS.STOPS_MAX, () => { focusAfter("select"); set({ stops: [...draft.stops, addStop] }); setAddStop(""); })}>
                  <Plus />{en ? "Add" : "Adaugă"}
                </Button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
              <div className="space-y-2">
                <label htmlFor="jr-order" className={label}>{en ? "Position in the list" : "Poziția în listă"}</label>
                <Input id="jr-order" type="number" min={0} max={999} value={draft.sortOrder}
                  onChange={(e) => set({ sortOrder: Math.max(0, Math.min(999, Math.trunc(Number(e.target.value) || 0))) })} />
              </div>
              <label className="flex items-center gap-2 font-ui text-[13px] font-semibold cursor-pointer h-11">
                <input type="checkbox" checked={draft.isPublished} onChange={(e) => set({ isPublished: e.target.checked })} className="rs-check" />
                {en ? "Published on the Atlas" : "Publicat pe Atlas"}
              </label>
            </div>

            {problem && <p role="alert" className="m-0 font-ui text-[13.5px]" style={{ color: "var(--danger)" }}>{problem}</p>}
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={close} disabled={saving}>{en ? "Cancel" : "Anulează"}</Button>
              <Button type="submit" aria-disabled={saving || undefined}>
                {saving && <Loader2 className="animate-spin" aria-hidden="true" />}
                {en ? "Save journey" : "Salvează traseul"}
              </Button>
            </div>
          </form>
        )}
      </div>
    </>
  );
};
