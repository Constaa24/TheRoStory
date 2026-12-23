import React, { useEffect, useRef, useState } from "react";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";
import { fetchNoteCounts } from "@/lib/data/desk";
import { deleteUser, fetchAllUsers, setUserSuspended, updateUserRole, type AdminUserSummary } from "@/lib/data/admin";
import { countLabel, formatArticleDate, joinMeta } from "@/lib/article-utils";
import { storageCrop } from "@/lib/image-url";
import { cn, resting } from "@/lib/utils";
import { useLanguage } from "@/hooks/use-language";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { DeskEmpty, DeskFailed, DeskHeading, DeskLoading } from "./DeskLines";
import type { DeskConfirm } from "./types";

type Lang = "en" | "ro";
type Role = AdminUserSummary["role"];

const PER_PAGE = 25;

/**
 * The desk's Readers: everyone with an account, newest first, with their
 * role, how many notes they left, and the three things an admin can do:
 * change a role, suspend (or restore), delete. Nothing can be done to one's
 * own account from here. The list comes from admin-api, which checks the
 * admin role again on the server.
 */
export const DeskReaders: React.FC<{ language: Lang; ownId?: string; confirm: DeskConfirm }> = ({ language, ownId, confirm }) => {
  const en = language === "en";
  const { t } = useLanguage();
  const [readers, setReaders] = useState<AdminUserSummary[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState<number | null>(null);
  const [hasMore, setHasMore] = useState(false);
  // Asks for the same page again: after a failure, and after a deletion.
  const [attempt, setAttempt] = useState(0);
  const [notes, setNotes] = useState<Record<string, number>>({});
  const topRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    fetchNoteCounts().then((n) => { if (!cancelled) setNotes(n); }).catch(() => {});
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setFailed(false);
    fetchAllUsers(page, PER_PAGE)
      .then((r) => {
        if (cancelled) return;
        setReaders(r.users);
        setTotal(r.total);
        setHasMore(r.hasMore);
      })
      .catch(() => { if (!cancelled) setFailed(true); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [page, attempt]);

  // The buttons under the list would leave the reader of the desk at the foot
  // of the next page: that one starts from its top.
  const turn = (by: 1 | -1, fromFoot = false) => {
    setPage((p) => Math.max(1, p + by));
    if (!fromFoot) return;
    topRef.current?.scrollIntoView({ block: "start" });
    topRef.current?.focus({ preventScroll: true });
  };

  const nameOf = (u: AdminUserSummary) => u.displayName || (en ? "Anonymous" : "Anonim");
  const patch = (id: string, change: Partial<AdminUserSummary>) =>
    setReaders((list) => list?.map((u) => (u.id === id ? { ...u, ...change } : u)) ?? list);

  // A role decides what a person can do on the site: ask before changing one.
  const askRole = (u: AdminUserSummary, role: Role) => {
    const roleWord = { reader: en ? "reader" : "cititor", writer: en ? "writer" : "scriitor", admin: en ? "admin" : "administrator" }[role];
    confirm({
      title: en ? `Change ${nameOf(u)}'s role to ${roleWord}?` : `Schimbi rolul lui ${nameOf(u)} în ${roleWord}?`,
      description: en ? "This changes what they can do on the site straight away." : "Aceasta schimbă imediat ce poate face pe site.",
      confirmLabel: en ? "Change role" : "Schimbă rolul",
      tone: "gold",
      onConfirm: async () => {
        if (!(await updateUserRole(u.id, role))) {
          toast.error(en ? "The role could not be changed." : "Rolul nu a putut fi schimbat.");
          return;
        }
        patch(u.id, { role });
        toast.success(en ? "Role changed." : "Rol schimbat.");
      },
    });
  };

  // Suspend: no sign-in until restored. Asked first; restoring is not.
  const askSuspend = (u: AdminUserSummary) => {
    const suspended = !u.suspended;
    const apply = async () => {
      if (!(await setUserSuspended(u.id, suspended))) {
        toast.error(en ? "That could not be saved." : "Nu a putut fi salvat.");
        return;
      }
      patch(u.id, { suspended });
      toast.success(suspended ? (en ? "Suspended." : "Suspendat.") : (en ? "Restored." : "Restabilit."));
    };
    if (!suspended) { void apply(); return; }
    confirm({
      title: en ? `Suspend ${nameOf(u)}?` : `Suspendi contul lui ${nameOf(u)}?`,
      description: en
        ? "They won't be able to sign in until you restore them (a session already open ends within the hour). Nothing they wrote is removed."
        : "Nu se va mai putea autentifica până îl restabilești (o sesiune deja deschisă se încheie în cel mult o oră). Nimic din ce a scris nu este șters.",
      confirmLabel: en ? "Suspend" : "Suspendă",
      onConfirm: apply,
    });
  };

  // The question names everything that goes: an account takes its stories
  // (the published ones too), notes and favorites with it.
  const askDelete = (u: AdminUserSummary) => confirm({
    title: en ? `Delete ${nameOf(u)}?` : `Ștergi contul lui ${nameOf(u)}?`,
    description: en
      ? "This deletes the account and everything it holds: any stories they wrote, the published ones included, their notes and their saved stories. This cannot be undone."
      : "Se șterg contul și tot ce ține de el: poveștile scrise, inclusiv cele publicate, notele și poveștile salvate. Nu poate fi anulat.",
    confirmLabel: en ? "Delete" : "Șterge",
    onConfirm: async () => {
      if (!(await deleteUser(u.id))) {
        toast.error(en ? "The account could not be deleted." : "Contul nu a putut fi șters.");
        return;
      }
      toast.success(en ? "Account deleted." : "Cont șters.");
      setReaders((list) => list?.filter((r) => r.id !== u.id) ?? list);
      // The last one on a later page: back a page. Otherwise the same page is
      // read again, so the count and the page buttons stay right.
      if (readers?.length === 1 && page > 1) setPage(page - 1);
      else setAttempt((k) => k + 1);
    },
  });

  // ---------------------------------------------- what a row holds, in the
  // phone's cards and the table alike

  const portrait = (u: AdminUserSummary) => (
    <span className="rs-desk-thumb rs-desk-initial" aria-hidden="true">
      {u.avatarUrl
        ? <img src={storageCrop(u.avatarUrl, 96, "avatar")} alt="" className="rs-desk-thumb-img" loading="lazy" />
        : (u.displayName || u.email || "?").charAt(0).toUpperCase()}
    </span>
  );
  const unverified = (u: AdminUserSummary) => !u.emailVerified && (
    <Tooltip>
      <TooltipTrigger asChild>
        <span tabIndex={0} className="font-ui text-[12px] font-bold px-2 py-px rounded-full border border-dashed border-[color:var(--gold-deep)] text-[color:var(--gold-2)] shrink-0 cursor-help">
          {en ? "Unverified" : "Neverificat"}
        </span>
      </TooltipTrigger>
      <TooltipContent side="top" className="max-w-[220px] text-center">
        {en ? "Signed up, but never confirmed this email address." : "S-a înregistrat, dar nu a confirmat această adresă de email."}
      </TooltipContent>
    </Tooltip>
  );
  const suspendedTag = (u: AdminUserSummary) => u.suspended && <span className="rs-status is-suspended">{en ? "Suspended" : "Suspendat"}</span>;
  const joined = (u: AdminUserSummary) => (u.createdAt ? formatArticleDate(u.createdAt, language, "short") : null);
  const rolePicker = (u: AdminUserSummary) => (
    <Select value={u.role} onValueChange={(role) => askRole(u, role as Role)} disabled={u.id === ownId}>
      <SelectTrigger className="w-[136px] h-9 px-3 font-ui text-[13px] rounded-full" aria-label={en ? `Role of ${nameOf(u)}` : `Rolul lui ${nameOf(u)}`}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="admin">{t("role.admin")}</SelectItem>
        <SelectItem value="writer">{t("role.writer")}</SelectItem>
        <SelectItem value="reader">{t("role.reader")}</SelectItem>
      </SelectContent>
    </Select>
  );
  const suspendButton = (u: AdminUserSummary) => (
    <button type="button" className={cn("rs-btn rs-btn-ghost whitespace-nowrap", u.suspended ? "rs-btn-restore" : "rs-btn-danger")}
      style={{ minHeight: 36, padding: "0 13px", fontSize: 12.5 }} onClick={() => askSuspend(u)} disabled={u.id === ownId}>
      {u.suspended ? (en ? "Restore" : "Restabilește") : (en ? "Suspend" : "Suspendă")}
      <span className="sr-only"> {nameOf(u)}</span>
    </button>
  );
  const deleteButton = (u: AdminUserSummary) => (
    <button type="button" className="rs-icon-act is-danger shrink-0" onClick={() => askDelete(u)} disabled={u.id === ownId}
      aria-label={en ? `Delete ${nameOf(u)}` : `Șterge contul lui ${nameOf(u)}`} title={en ? "Delete" : "Șterge"}>
      <Trash2 className="h-4 w-4" />
    </button>
  );

  const first = (page - 1) * PER_PAGE + 1;
  const range = !readers?.length ? null
    : total !== null
      ? (en ? `${first}–${first + readers.length - 1} of ${total}` : `${first}–${first + readers.length - 1} din ${total}`)
      : (en ? `Page ${page}` : `Pagina ${page}`);
  const pager = (atFoot: boolean) => (page > 1 || hasMore) && (
    <div className="flex items-center gap-2">
      <Button variant="outline" size="sm" {...resting(page <= 1 || loading, () => turn(-1, atFoot))}>
        {en ? <>Previous<span className="sr-only">page</span></> : <><span className="sr-only">Pagina</span><span className="first-letter:uppercase">anterioară</span></>}
      </Button>
      <Button variant="outline" size="sm" {...resting(!hasMore || loading, () => turn(1, atFoot))}>
        {en ? <>Next<span className="sr-only">page</span></> : <><span className="sr-only">Pagina</span><span className="first-letter:uppercase">următoare</span></>}
      </Button>
    </div>
  );

  return (
    <TooltipProvider delayDuration={150}>
      <div ref={topRef} tabIndex={-1} className="flex flex-wrap items-center justify-between gap-3 outline-none">
        <DeskHeading>{en ? "Readers" : "Cititori"}</DeskHeading>
        <div className="flex flex-wrap items-center gap-3">
          {range && !failed && <span className="font-ui tabular-nums" style={{ fontSize: 13, color: "var(--text-mute)" }}>{range}</span>}
          {pager(false)}
        </div>
      </div>

      {failed ? (
        <DeskFailed language={language} onRetry={() => setAttempt((k) => k + 1)}>{en ? "The readers could not be loaded." : "Cititorii nu au putut fi încărcați."}</DeskFailed>
      ) : !readers ? (
        <DeskLoading>{en ? "Gathering the readers…" : "Adunăm cititorii…"}</DeskLoading>
      ) : readers.length === 0 ? (
        <div className="rs-desk-card"><DeskEmpty>{en ? "No readers yet." : "Încă niciun cititor."}</DeskEmpty></div>
      ) : (
        <div aria-busy={loading} className={cn("grid grid-cols-1 gap-5 transition-opacity", loading && "opacity-60")}>
          {/* Phones: a card per reader. */}
          <div className="md:hidden grid grid-cols-1 gap-3">
            {readers.map((u) => (
              <div key={u.id} className="rs-desk-card">
                <div className="flex items-start gap-3">
                  {portrait(u)}
                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <p className="m-0 font-ui font-bold text-sm truncate" style={{ color: "var(--parchment)" }}>{nameOf(u)}</p>
                      {unverified(u)}
                      {suspendedTag(u)}
                    </div>
                    <p className="m-0 font-ui text-[12.5px] truncate" style={{ color: "var(--text-mute)" }}>{u.email}</p>
                    <p className="m-0 mt-0.5 font-ui text-[12px]" style={{ color: "var(--text-mute)" }}>
                      {joinMeta([joined(u), countLabel(notes[u.id] || 0, "note", language)])}
                    </p>
                  </div>
                  {deleteButton(u)}
                </div>
                <div className="flex flex-wrap items-center gap-2 mt-3">
                  {rolePicker(u)}
                  {suspendButton(u)}
                </div>
              </div>
            ))}
          </div>

          {/* Wider: the design's table. The email sits under the name rather
              than in a column of its own, and the reader's column takes
              whatever room is left (its text truncates), so the role and the
              actions are never cut off. Below 1280px, beside the desk's
              sections, "Joined" and "Notes" fold under the email. */}
          <div className="rs-desk-card hidden md:block" style={{ padding: 0, overflow: "hidden" }}>
            <div className="relative overflow-x-auto">
              <table className="rs-desk-table" style={{ minWidth: 560 }}>
                <thead>
                  <tr>
                    <th>{en ? "Reader" : "Cititor"}</th>
                    <th className="hidden xl:table-cell">{en ? "Joined" : "Înregistrat"}</th>
                    <th className="hidden xl:table-cell" style={{ textAlign: "right" }}>{en ? "Notes" : "Note"}</th>
                    <th>{en ? "Role" : "Rol"}</th>
                    <th><span className="sr-only">{en ? "Actions" : "Acțiuni"}</span></th>
                  </tr>
                </thead>
                <tbody>
                  {readers.map((u) => (
                    <tr key={u.id}>
                      <td style={{ width: "100%", maxWidth: 0 }}>
                        <div className="flex items-center gap-3 min-w-0">
                          {portrait(u)}
                          <span className="flex-1 min-w-0">
                            <span className="flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0">
                              <span className="font-ui font-bold truncate min-w-0" style={{ fontSize: 14, color: "var(--parchment)" }}>{nameOf(u)}</span>
                              {suspendedTag(u)}
                            </span>
                            <span className="flex items-center gap-2 mt-0.5 min-w-0">
                              <span className="truncate min-w-0" style={{ fontFamily: "var(--ui)", fontSize: 12.5, color: "var(--text-mute)" }}>{u.email}</span>
                              {unverified(u)}
                            </span>
                            <span className="block xl:hidden mt-0.5" style={{ fontFamily: "var(--ui)", fontSize: 12, color: "var(--text-mute)" }}>
                              {joinMeta([joined(u) && (en ? `Joined ${joined(u)}` : `Înregistrat ${joined(u)}`), countLabel(notes[u.id] || 0, "note", language)])}
                            </span>
                          </span>
                        </div>
                      </td>
                      <td className="hidden xl:table-cell rs-desk-dim whitespace-nowrap tabular-nums">{joined(u) ?? "—"}</td>
                      <td className="hidden xl:table-cell rs-desk-dim tabular-nums" style={{ textAlign: "right" }}>{notes[u.id] || 0}</td>
                      <td>{rolePicker(u)}</td>
                      <td>
                        <div className="flex justify-end items-center gap-1.5">
                          {suspendButton(u)}
                          {deleteButton(u)}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="flex justify-center sm:justify-end">{pager(true)}</div>
        </div>
      )}
    </TooltipProvider>
  );
};
