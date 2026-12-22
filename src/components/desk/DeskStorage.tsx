import React, { useState } from "react";
import { CheckCircle2, HardDrive, Loader2, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { fetchOrphanedMedia, purgeOrphanedMedia, SWEEPABLE_BUCKETS, type OrphanedMediaReport } from "@/lib/supabase";
import { countLabel } from "@/lib/article-utils";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { DeskHeading } from "./DeskLines";
import type { DeskConfirm } from "./types";

const formatBytes = (bytes: number) => {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB"];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toFixed(value >= 10 || unit === 0 ? 0 : 1)} ${units[unit]}`;
};

const scanAll = () => Promise.all(SWEEPABLE_BUCKETS.map((bucket) => fetchOrphanedMedia(bucket)));

/**
 * The desk's Storage: files nothing on the site uses any more. The editors
 * clean up after themselves, but a tab closed in the middle of an edit skips
 * that, and the storage fills with files nobody can see. admin-api does the
 * search (list_orphaned_article_media and its twin for profile pictures) and
 * only counts files older than a day, so work in progress is never at risk.
 */
export const DeskStorage: React.FC<{ language: "en" | "ro"; confirm: DeskConfirm }> = ({ language, confirm }) => {
  const en = language === "en";
  const [reports, setReports] = useState<OrphanedMediaReport[] | null>(null);
  const [busy, setBusy] = useState<"scan" | "purge" | null>(null);
  const count = reports?.reduce((n, r) => n + r.count, 0) ?? 0;
  const bytes = reports?.reduce((n, r) => n + r.totalBytes, 0) ?? 0;
  const bucketName = { articles: en ? "Story files" : "Fișierele poveștilor", avatars: en ? "Profile pictures" : "Pozele de profil" };

  const scan = async () => {
    setBusy("scan");
    try {
      setReports(await scanAll());
    } catch {
      toast.error(en ? "The storage could not be checked." : "Stocarea nu a putut fi verificată.");
    } finally {
      setBusy(null);
    }
  };

  const askPurge = () => confirm({
    title: en ? `Delete ${countLabel(count, "unusedFile", "en")}?` : `Ștergi ${countLabel(count, "unusedFile", "ro")}?`,
    description: en
      ? "No story and no profile uses them. They are removed from storage for good. This cannot be undone."
      : "Nicio poveste și niciun profil nu le folosește. Sunt șterse definitiv din stocare. Nu poate fi anulat.",
    confirmLabel: en ? "Delete" : "Șterge",
    onConfirm: async () => {
      setBusy("purge");
      try {
        // One after the other: each deletion goes out in batches, and running
        // both at once only makes a partial failure harder to place.
        let removed = 0;
        let freed = 0;
        for (const report of reports ?? []) {
          if (report.count === 0) continue;
          const result = await purgeOrphanedMedia(report.bucket);
          removed += result.removed;
          freed += result.freedBytes;
        }
        toast.success(en ? `${countLabel(removed, "file", "en")} deleted, ${formatBytes(freed)} freed.` : `${countLabel(removed, "file", "ro")} ${removed === 1 ? "șters" : "șterse"}, ${formatBytes(freed)} eliberați.`);
        // Looked at again rather than taken as empty: some may have failed.
        setReports(await scanAll());
      } catch {
        toast.error(en ? "The files could not be deleted." : "Fișierele nu au putut fi șterse.");
      } finally {
        setBusy(null);
      }
    },
  });

  return (
    <Card className="rs-desk-card shadow-none">
      <div className="flex items-center gap-3 mb-3">
        <div className="grid place-items-center h-10 w-10 shrink-0 rounded-full bg-[color:var(--glow)] text-[color:var(--gold)]">
          <HardDrive className="h-5 w-5" />
        </div>
        <DeskHeading>{en ? "Storage" : "Stocare"}</DeskHeading>
      </div>
      <p className="m-0 mb-6 max-w-[680px]" style={{ fontSize: 16, lineHeight: 1.6, color: "var(--text-dim)" }}>
        {en
          ? "Finds files nothing uses any more: pictures and films replaced in a story, left behind by an interrupted upload, or old profile pictures. Only files older than 24 hours are listed, so work in progress is never among them."
          : "Găsește fișierele care nu mai sunt folosite: imagini și filme înlocuite într-o poveste, rămase după o încărcare întreruptă sau poze de profil vechi. Apar doar fișierele mai vechi de 24 de ore, așa că ce e în lucru nu este niciodată printre ele."}
      </p>

      <div className="flex flex-col sm:flex-row sm:items-center gap-3">
        <Button variant="outline" onClick={scan} disabled={!!busy}>
          {busy === "scan" ? <Loader2 className="animate-spin" /> : <HardDrive />}
          {busy === "scan" ? (en ? "Checking…" : "Se verifică…") : (en ? "Look for unused files" : "Caută fișiere nefolosite")}
        </Button>
        {count > 0 && (
          <Button variant="destructive" onClick={askPurge} disabled={!!busy}>
            {busy === "purge" ? <Loader2 className="animate-spin" /> : <Trash2 />}
            {busy === "purge" ? (en ? "Deleting…" : "Se șterg…") : (en ? "Delete unused files" : "Șterge fișierele nefolosite")}
          </Button>
        )}
      </div>

      <div role="status" className="font-ui text-[14px]">
        {reports && (count === 0 ? (
          <p className="m-0 mt-6 flex items-center gap-2" style={{ color: "var(--text-dim)" }}>
            <CheckCircle2 className="h-4 w-4 text-[color:var(--gold)] shrink-0" />
            {en ? "Nothing to clean up: every file is in use." : "Nimic de curățat: fiecare fișier este folosit."}
          </p>
        ) : (
          <p className="m-0 mt-6 font-bold" style={{ color: "var(--parchment)" }}>{countLabel(count, "unusedFile", language)} · {formatBytes(bytes)}</p>
        ))}
      </div>
      {count > 0 && (
        <div className="grid grid-cols-1 gap-4 mt-4">
          {reports?.filter((r) => r.count > 0).map((report) => (
            <div key={report.bucket}>
              <p className="m-0 mb-2 font-ui text-[13px]" style={{ color: "var(--text-dim)" }}>{bucketName[report.bucket]} · {report.count} · {formatBytes(report.totalBytes)}</p>
              {/* Focusable, so the arrow keys can scroll a long list. */}
              <ul tabIndex={0} aria-label={`${bucketName[report.bucket]} · ${countLabel(report.count, "unusedFile", language)}`} className="list-none m-0 p-0 grid gap-1 max-h-48 overflow-y-auto text-muted-foreground font-mono text-xs">
                {report.files.map((file) => (
                  <li key={file.name} className="flex justify-between gap-4">
                    <span className="truncate">{file.name}</span>
                    <span className="shrink-0">{formatBytes(file.bytes)}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
};
