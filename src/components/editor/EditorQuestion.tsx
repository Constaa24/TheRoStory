import React, { useRef } from "react";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import type { StoryEditor, Question } from "./use-story-editor";

const DANGER = "bg-destructive text-destructive-foreground hover:bg-destructive/90";

/** The three things an editor asks: leave without saving, publish unfinished, replace someone's newer version. */
export const EditorQuestion: React.FC<{ editor: StoryEditor<object> }> = ({ editor: { question, answer, action, checklist, language } }) => {
  const en = language === "en";
  // The words stay while the dialog fades out.
  const last = useRef<Question>("leave");
  if (question) last.current = question;

  const { title, text, stay, go, danger } = {
    leave: {
      title: en ? "Discard unsaved changes?" : "Renunți la modificările nesalvate?",
      text: en ? "You have changes that haven't been saved yet. If you leave now, they'll be lost." : "Ai modificări care nu au fost încă salvate. Dacă pleci acum, se vor pierde.",
      stay: en ? "Keep editing" : "Continuă editarea",
      go: en ? "Discard & leave" : "Renunță și pleacă",
      danger: true,
    },
    missing: {
      title: en ? "A few things are missing." : "Lipsesc câteva lucruri.",
      text: (
        <div>
          <p className="m-0 mb-2">{en ? "This story would go out without:" : "Povestea ar apărea fără:"}</p>
          <ul className="m-0 pl-5 list-disc">
            {checklist.filter((c) => !c.done).map((c) => <li key={c.label}>{c.label}</li>)}
          </ul>
        </div>
      ),
      stay: en ? "Keep editing" : "Continuă editarea",
      go: action === "schedule" ? (en ? "Schedule anyway" : "Programează oricum") : (en ? "Publish anyway" : "Publică oricum"),
      danger: false,
    },
    conflict: {
      title: en ? "Someone saved this story after you opened it." : "Cineva a salvat povestea după ce ai deschis-o.",
      text: en
        ? "It was changed in another tab, or by another editor. Saving now replaces those changes with yours."
        : "A fost modificată în altă filă sau de alt editor. Dacă salvezi acum, acele modificări sunt înlocuite cu ale tale.",
      stay: en ? "Don't save yet" : "Nu salva încă",
      go: en ? "Save mine" : "Salvează varianta mea",
      danger: true,
    },
  }[question ?? last.current];

  return (
    <AlertDialog open={question !== null} onOpenChange={(open) => { if (!open) answer(false); }}>
      <AlertDialogContent>
        <AlertDialogHeader className="text-left">
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription asChild={typeof text !== "string"}>{text}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{stay}</AlertDialogCancel>
          <AlertDialogAction className={danger ? DANGER : undefined} onClick={() => answer(true)}>{go}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
};
