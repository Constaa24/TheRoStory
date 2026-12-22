import { StoryChangedError, updateArticle, type UpdateArticleInput } from "@/lib/supabase";

/**
 * Saves an edited story, unless it was saved somewhere else since it was
 * opened (another tab, another editor). Then the author decides: false means
 * they kept that version, and the editor stays open with their own text.
 */
export const saveStoryChanges = async (
  input: UpdateArticleInput,
  loadedUpdatedAt: string | null,
  language: "en" | "ro",
): Promise<boolean> => {
  try {
    await updateArticle(input, loadedUpdatedAt);
    return true;
  } catch (error) {
    if (!(error instanceof StoryChangedError)) throw error;
    const replace = window.confirm(language === "en"
      ? "This story was changed in another tab, or by someone else, after you opened it here. Save anyway, and replace those changes with yours?"
      : "Povestea a fost modificată în altă filă, sau de altcineva, după ce ai deschis-o aici. Salvezi oricum și înlocuiești acele modificări cu ale tale?");
    if (!replace) return false;
    await updateArticle(input);
    return true;
  }
};
