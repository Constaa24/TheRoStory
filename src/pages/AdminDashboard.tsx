import React, { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  FileText, HardDrive, LayoutDashboard, Loader2, Lock, Mail, MessageSquare, Route, ShieldCheck, Tag, Users, type LucideIcon,
} from "lucide-react";
import { fetchDeskStats } from "@/lib/data/desk";
import { useAuth } from "@/hooks/use-auth";
import { useLanguage } from "@/hooks/use-language";
import { useMediaQuery } from "@/hooks/use-media-query";
import { mayLeaveSection } from "@/hooks/use-discard-guard";
import { PageHead } from "@/components/layout/PageHead";
import { DeskOverview, NewStoryMenu } from "@/components/desk/DeskOverview";
import { DeskStories } from "@/components/desk/DeskStories";
import { DeskShelves } from "@/components/desk/DeskShelves";
import { DeskJourneys } from "@/components/desk/DeskJourneys";
import { DeskComments } from "@/components/desk/DeskComments";
import { DeskReaders } from "@/components/desk/DeskReaders";
import { DeskNewsletter } from "@/components/desk/DeskNewsletter";
import { DeskStorage } from "@/components/desk/DeskStorage";
import { DeskPermissions } from "@/components/desk/DeskPermissions";
import { DeskHeading } from "@/components/desk/DeskLines";
import type { DeskConfirm } from "@/components/desk/types";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";

/** The desk's sections, in the order of its menu. A writer has the first two. */
const SECTIONS: { key: string; icon: LucideIcon; name: [en: string, ro: string]; forWriters?: true }[] = [
  { key: "overview", icon: LayoutDashboard, name: ["Overview", "Prezentare"], forWriters: true },
  { key: "articles", icon: FileText, name: ["Stories", "Povești"], forWriters: true },
  { key: "categories", icon: Tag, name: ["Shelves", "Rafturi"] },
  { key: "journeys", icon: Route, name: ["Journeys", "Trasee"] },
  { key: "comments", icon: MessageSquare, name: ["Notes", "Note"] },
  { key: "users", icon: Users, name: ["Readers", "Cititori"] },
  { key: "newsletter", icon: Mail, name: ["Newsletter", "Buletin"] },
  { key: "storage", icon: HardDrive, name: ["Storage", "Stocare"] },
  { key: "permissions", icon: ShieldCheck, name: ["Permissions", "Permisiuni"] },
];

/**
 * The editorial desk (the redesign's AdminApp): its sections down the side,
 * the one open beside them, and a new story always one click away. Each
 * section loads its own data when it opens. What anyone may do here is
 * decided by the database, whatever this page shows.
 */
const AdminDashboard: React.FC = () => {
  const { user, isAdmin, isWriter } = useAuth();
  const { language } = useLanguage();
  const en = language === "en";
  const navigate = useNavigate();
  // The desk's section is in the address (?section=newsletter), so a reload,
  // the Back button and a shared link all land where the editor was.
  const [searchParams, setSearchParams] = useSearchParams();
  const sections = isAdmin ? SECTIONS : SECTIONS.filter((s) => s.forWriters);
  // A section that doesn't exist, or isn't this person's, opens the overview.
  const wanted = searchParams.get("section") ?? "";
  const section = sections.some((s) => s.key === wanted) ? wanted : "overview";
  const refusedAt = useRef(0);
  const openSection = (next: string) => {
    // A shelf or journey being edited asks before it is thrown away. Once:
    // one press on a tab asks to change section twice (as the button goes
    // down, and as the tab takes focus).
    if (next !== section) {
      if (Date.now() - refusedAt.current < 400) return;
      if (!mayLeaveSection()) { refusedAt.current = Date.now(); return; }
    }
    setSearchParams(next === "overview" ? {} : { section: next }, { replace: true });
  };

  // Down the side from 1024px; before that, one row that scrolls sideways:
  // bring the open section into it (moving the row only, never the page).
  const wide = useMediaQuery("(min-width: 1024px)");
  const tabsRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const row = tabsRef.current;
    const on = row?.querySelector<HTMLElement>('[data-state="active"]');
    if (row && on && row.scrollWidth > row.clientWidth) row.scrollLeft = on.offsetLeft - (row.clientWidth - on.offsetWidth) / 2;
  }, [section]);

  // Notes flagged by readers and still on the site: the badge on Notes.
  // Admins only: the database keeps the number from everyone else.
  const [flagged, setFlagged] = useState(0);
  const refreshFlagged = useCallback(() => {
    fetchDeskStats().then((s) => setFlagged(s?.flagged ?? 0)).catch(() => {});
  }, []);
  useEffect(() => { if (isAdmin) refreshFlagged(); }, [isAdmin, refreshFlagged]);

  // The desk's one question before anything that can't be taken back. What it
  // asks stays in place while it closes, so the words don't vanish first.
  const [question, setQuestion] = useState<Parameters<DeskConfirm>[0] | null>(null);
  const [asking, setAsking] = useState(false);
  // While the answer is carried out, both buttons rest: a second press would
  // send it twice.
  const [acting, setActing] = useState(false);
  const confirm = useCallback<DeskConfirm>((q) => { setQuestion(q); setAsking(true); }, []);
  // Closing it gives the keyboard back to the button that asked. When that
  // went with its row, it carries on from the section, not from the page's top.
  const panel = useRef<HTMLDivElement>(null);
  const keepPlace = () => requestAnimationFrame(() => {
    if (document.activeElement === document.body) panel.current?.focus({ preventScroll: true });
  });

  // noindex mirrors robots.txt's /admin block.
  const pageHead = (
    <PageHead title={en ? "Admin dashboard" : "Panou de administrare"} description={en ? "Where stories are written and arranged." : "Locul unde poveștile sunt scrise și aranjate."} language={language}>
      <meta name="robots" content="noindex, nofollow" />
    </PageHead>
  );

  if (!isAdmin && !isWriter) {
    return (
      <div className="ed-container py-24 text-center">
        {pageHead}
        <Lock className="mx-auto h-12 w-12 text-muted-foreground mb-4" aria-hidden="true" />
        <h1 className="rs-display mb-2" style={{ fontSize: 34 }}>{en ? "Access restricted" : "Acces restricționat"}</h1>
        <p className="text-muted-foreground">{en ? "Your account can't open the editorial desk." : "Contul tău nu poate deschide biroul editorial."}</p>
        <Button className="mt-6" onClick={() => navigate("/")}>{en ? "Back to home" : "Înapoi la pagina principală"}</Button>
      </div>
    );
  }

  const ownerId = isAdmin ? undefined : user?.id;
  const panels: Record<string, React.ReactNode> = {
    overview: <DeskOverview language={language} ownerId={ownerId} onOpen={openSection} />,
    articles: (
      <>
        <DeskHeading>{isAdmin ? (en ? "Stories" : "Povești") : (en ? "My stories" : "Poveștile mele")}</DeskHeading>
        <DeskStories language={language} isAdmin={isAdmin} ownerId={ownerId} confirm={confirm} />
      </>
    ),
    categories: <DeskShelves language={language} confirm={confirm} />,
    journeys: <DeskJourneys language={language} confirm={confirm} />,
    comments: (
      <>
        <DeskHeading>{en ? "Readers' notes" : "Notele cititorilor"}</DeskHeading>
        <DeskComments language={language} confirm={confirm} onChanged={refreshFlagged} />
      </>
    ),
    users: <DeskReaders language={language} ownId={user?.id} confirm={confirm} />,
    newsletter: (
      <>
        <DeskHeading>{en ? "The dispatch" : "Buletinul"}</DeskHeading>
        <DeskNewsletter language={language} confirm={confirm} />
      </>
    ),
    storage: <DeskStorage language={language} confirm={confirm} />,
    permissions: <DeskPermissions language={language} />,
  };

  return (
    <div className="ed-container rs-in" style={{ paddingTop: "clamp(28px, 4vw, 48px)" }}>
      {pageHead}
      <header className="flex flex-wrap items-end justify-between gap-5 mb-8 sm:mb-10">
        <div>
          <p className="rs-eyebrow" style={{ marginBottom: 10 }}>{en ? "The editorial desk" : "Biroul editorial"}</p>
          <h1 className="rs-display" style={{ fontSize: "clamp(38px, 4.4vw, 60px)", lineHeight: 1 }}>{en ? "Admin dashboard" : "Panou de administrare"}</h1>
        </div>
        <NewStoryMenu language={language} onPick={(path) => navigate(path)} />
      </header>

      <Tabs value={section} onValueChange={openSection} orientation={wide ? "vertical" : "horizontal"} className="grid grid-cols-1 lg:grid-cols-[220px_minmax(0,1fr)] gap-6 lg:gap-10 items-start">
        <TabsList ref={tabsRef} aria-label={en ? "Sections of the desk" : "Secțiunile biroului"} className="relative flex flex-row lg:flex-col items-stretch justify-start gap-1 h-auto p-0 max-sm:-mx-[var(--gutter)] max-sm:pl-[var(--gutter)] pr-10 lg:pr-0 bg-transparent rounded-none overflow-x-auto lg:sticky lg:top-24 [scrollbar-width:none] [mask-image:linear-gradient(to_left,transparent,#000_40px)] lg:[mask-image:none]">
          {sections.map(({ key, icon: Icon, name }) => (
            <TabsTrigger key={key} value={key} className="justify-start gap-2.5 rounded-xl px-4 py-2.5 font-ui text-[14px] font-semibold text-[color:var(--text-dim)] whitespace-nowrap data-[state=active]:bg-[color:var(--glow)] data-[state=active]:text-[color:var(--gold)] data-[state=active]:shadow-none hover:text-[color:var(--parchment)]">
              <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
              {key === "articles" && !isAdmin ? (en ? "My stories" : "Poveștile mele") : name[en ? 0 : 1]}
              {key === "comments" && flagged > 0 && <span className="rs-nav-badge lg:ml-auto" aria-label={en ? `${flagged} flagged` : `${flagged} semnalate`}>{flagged}</span>}
            </TabsTrigger>
          ))}
        </TabsList>

        {sections.map(({ key }) => (
          <TabsContent key={key} ref={key === section ? panel : undefined} value={key} className="space-y-6 mt-0 min-w-0">{panels[key]}</TabsContent>
        ))}
      </Tabs>

      {/* It can't be closed while the answer is still being carried out:
          a click outside or Escape would hide how it ended. */}
      <AlertDialog open={asking} onOpenChange={(open) => { if (!open && !acting) setAsking(false); }}>
        <AlertDialogContent onCloseAutoFocus={keepPlace}>
          <AlertDialogHeader>
            <AlertDialogTitle>{question?.title}</AlertDialogTitle>
            <AlertDialogDescription>{question?.description}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={acting}>{en ? "Cancel" : "Anulează"}</AlertDialogCancel>
            {/* A plain button, not AlertDialogAction, which would close the
                dialog as soon as it is pressed. */}
            <Button
              variant={question?.tone === "gold" ? "default" : "destructive"}
              aria-disabled={acting || undefined}
              onClick={async () => {
                if (!question || acting) return;
                setActing(true);
                try {
                  await question.onConfirm();
                } finally {
                  setActing(false);
                  setAsking(false);
                }
              }}
            >
              {acting && <Loader2 className="animate-spin" aria-hidden="true" />}
              {question?.confirmLabel}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};

export default AdminDashboard;
