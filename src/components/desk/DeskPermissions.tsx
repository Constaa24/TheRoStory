import React from "react";
import { BookOpen, Check, Eye, PenLine, ShieldCheck, X } from "lucide-react";
import { useLanguage } from "@/hooks/use-language";
import { Card } from "@/components/ui/card";
import { DeskHeading } from "./DeskLines";

type Two = [en: string, ro: string];

/**
 * The desk's Permissions: what each role can do, for whoever is about to
 * change one. It describes the rules the database keeps (row-level security
 * and the server functions), so it changes when they do.
 */
const ROLES: { key: "guest" | "reader" | "writer" | "admin"; icon: typeof Eye; about: Two; can: Two[]; cannot: Two[] }[] = [
  {
    key: "guest",
    icon: Eye,
    about: ["Anyone reading without an account.", "Oricine citește fără cont."],
    can: [
      ["Read every published story", "Citește toate poveștile publicate"],
      ["Use the shelves, the search and the Atlas", "Folosește rafturile, căutarea și Atlasul"],
      ["Write to us and get the newsletter", "Ne scrie și primește buletinul"],
    ],
    cannot: [
      ["Save stories", "Salvează povești"],
      ["Leave notes", "Lasă note"],
    ],
  },
  {
    key: "reader",
    icon: BookOpen,
    about: ["Everyone who makes an account starts here.", "Oricine își face cont începe de aici."],
    can: [
      ["Everything a guest can", "Tot ce poate un vizitator"],
      ["Save stories", "Salvează povești"],
      ["Leave notes, change or delete their own", "Lasă note și le schimbă sau șterge pe ale sale"],
      ["Flag a note for the editors", "Semnalează o notă redacției"],
      ["Set a name and a picture", "Își alege un nume și o poză"],
    ],
    cannot: [["Write stories", "Scrie povești"]],
  },
  {
    key: "writer",
    icon: PenLine,
    about: ["Writes stories for an admin to publish.", "Scrie povești pe care le publică un administrator."],
    can: [
      ["Everything a reader can", "Tot ce poate un cititor"],
      ["Write stories, as drafts", "Scrie povești, ca ciorne"],
      ["Change or delete their own drafts", "Schimbă sau șterge propriile ciorne"],
    ],
    cannot: [
      ["Publish a story", "Publică o poveste"],
      ["Change a published story", "Schimbă o poveste publicată"],
      ["Open the rest of the desk", "Deschide restul biroului"],
    ],
  },
  {
    key: "admin",
    icon: ShieldCheck,
    about: ["Runs the site.", "Administrează site-ul."],
    can: [
      ["Everything a writer can", "Tot ce poate un scriitor"],
      ["Publish, schedule or take down any story", "Publică, programează sau retrage orice poveste"],
      ["Change or delete any story", "Schimbă sau șterge orice poveste"],
      ["Arrange the shelves and the journeys", "Aranjează rafturile și traseele"],
      ["Hide or delete notes", "Ascunde sau șterge note"],
      ["Send the newsletter", "Trimite buletinul"],
      ["Change roles, suspend or delete accounts", "Schimbă roluri, suspendă sau șterge conturi"],
    ],
    cannot: [],
  },
];

const RULES: Two[] = [
  ["The database checks every read and every change itself, whatever the page shows.", "Baza de date verifică singură fiecare citire și fiecare schimbare, orice ar arăta pagina."],
  ["A story by a writer always starts as a draft. Only an admin can publish it, and only an admin can change it after that.", "Povestea unui scriitor începe mereu ca ciornă. Doar un administrator o poate publica și doar un administrator o mai poate schimba după aceea."],
  ["Saved stories are visible to their owner alone, and only the owner can change a profile.", "Poveștile salvate sunt vizibile doar proprietarului lor și doar proprietarul își poate schimba profilul."],
  ["Changing roles, suspending and deleting accounts go through the server, which checks for the admin role again.", "Schimbarea rolurilor, suspendarea și ștergerea conturilor trec prin server, care verifică din nou rolul de administrator."],
  ["Only writers and admins can add story files, each to a folder of their own, and only pictures, films and subtitles.", "Doar scriitorii și administratorii pot adăuga fișiere pentru povești, fiecare în propriul folder, și doar imagini, filme și subtitrări."],
];

export const DeskPermissions: React.FC<{ language: "en" | "ro" }> = ({ language }) => {
  const en = language === "en";
  const { t } = useLanguage();
  const say = (two: Two) => two[en ? 0 : 1];
  const row = (two: Two, yes: boolean) => (
    <li key={two[0]} className="flex items-start gap-2.5 font-ui text-[13.5px] font-semibold leading-snug" style={{ color: yes ? "var(--text)" : "var(--text-mute)" }}>
      {yes
        ? <Check className="h-4 w-4 shrink-0 mt-px text-[color:var(--gold)]" aria-hidden="true" />
        : <X className="h-4 w-4 shrink-0 mt-px" aria-hidden="true" />}
      <span>{say(two)}</span>
    </li>
  );

  return (
    <>
      <div>
        <DeskHeading>{en ? "Roles and permissions" : "Roluri și permisiuni"}</DeskHeading>
        <p className="m-0 mt-3" style={{ fontSize: 16, lineHeight: 1.6, color: "var(--text-dim)" }}>
          {en ? "What each role can do on The RoStory. Roles are changed in Readers." : "Ce poate face fiecare rol pe The RoStory. Rolurile se schimbă în Cititori."}
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 min-[1480px]:grid-cols-4 gap-4 sm:gap-6">
        {ROLES.map(({ key, icon: Icon, about, can, cannot }) => (
          <Card key={key} className="rs-desk-card shadow-none">
            <div className="flex items-center gap-3 mb-3">
              <div className="grid place-items-center h-10 w-10 shrink-0 rounded-full bg-[color:var(--glow)] text-[color:var(--gold)]"><Icon className="h-5 w-5" /></div>
              <h3 className="rs-display" style={{ fontSize: 26, lineHeight: 1.15, letterSpacing: 0 }}>{t(`role.${key}`)}</h3>
            </div>
            <p className="m-0 mb-5" style={{ fontSize: 15, lineHeight: 1.5, color: "var(--text-dim)" }}>{say(about)}</p>
            <ul aria-label={en ? "Can" : "Poate"} className="list-none m-0 p-0 grid gap-2.5">{can.map((x) => row(x, true))}</ul>
            {cannot.length > 0 && (
              <>
                <p className="m-0 mt-4 mb-2.5 pt-4 font-ui text-[12px] font-bold" style={{ borderTop: "1px solid var(--line-soft)", color: "var(--text-mute)" }}>{en ? "Can't" : "Nu poate"}</p>
                <ul aria-label={en ? "Can't" : "Nu poate"} className="list-none m-0 p-0 grid gap-2.5">{cannot.map((x) => row(x, false))}</ul>
              </>
            )}
          </Card>
        ))}
      </div>

      <Card className="rs-desk-card shadow-none">
        <h3 className="rs-display mb-4" style={{ fontSize: 26, lineHeight: 1.15, letterSpacing: 0 }}>{en ? "How the rules are kept" : "Cum sunt păstrate regulile"}</h3>
        <ul className="m-0 pl-5 list-disc grid gap-2.5 max-w-[760px]" style={{ fontSize: 15.5, lineHeight: 1.55, color: "var(--text-dim)" }}>
          {RULES.map((r) => <li key={r[0]}>{say(r)}</li>)}
        </ul>
      </Card>
    </>
  );
};
