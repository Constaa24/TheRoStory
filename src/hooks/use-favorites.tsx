import React, { createContext, useContext, useState, useEffect, useCallback, useMemo, useRef } from "react";
import { useAuth } from "@/hooks/use-auth";
import { useLanguage } from "@/hooks/use-language";
import { fetchFavoriteIds, toggleFavorite } from "@/lib/data/favorites";
import { isAbortError } from "@/lib/utils";
import { toast } from "sonner";

interface FavoritesContextType {
  handleFavoriteToggle: (e: React.MouseEvent, articleId: string) => Promise<boolean | null | undefined>;
  isFavorited: (articleId: string) => boolean;
}

const FavoritesContext = createContext<FavoritesContextType | undefined>(undefined);

/**
 * The stories on the signed-in reader's shelf, by id: asked for once, and
 * shared by every heart on the site so they all agree.
 */
export const FavoritesProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, login } = useAuth();
  const { language } = useLanguage();
  const [saved, setSaved] = useState<ReadonlySet<string>>(() => new Set());
  const togglingRef = useRef(new Set<string>());

  // Keyed on the user id, not the user object: use-auth builds a new object
  // on every auth event, the hourly token refresh included.
  const userId = user?.id;

  useEffect(() => {
    setSaved((was) => (was.size ? new Set() : was));
    if (!userId) return;
    let cancelled = false;
    fetchFavoriteIds(userId)
      .then((ids) => { if (!cancelled) setSaved(new Set(ids)); })
      .catch((error) => { if (!isAbortError(error)) console.error("Error fetching favorites:", error); });
    return () => { cancelled = true; };
  }, [userId]);

  const handleFavoriteToggle = useCallback(async (e: React.MouseEvent, articleId: string) => {
    e.preventDefault();
    e.stopPropagation();
    if (!userId) {
      toast.error(language === 'en' ? "Sign in to keep stories on your shelf" : "Intră în cont ca să păstrezi poveștile pe raftul tău");
      login();
      return;
    }

    if (togglingRef.current.has(articleId)) return;
    togglingRef.current.add(articleId);

    try {
      const added = await toggleFavorite(articleId);
      setSaved((was) => {
        const now = new Set(was);
        if (added) now.add(articleId);
        else now.delete(articleId);
        return now;
      });
      toast.success(added
        ? (language === 'en' ? "Saved to your shelf" : "Păstrată pe raftul tău")
        : (language === 'en' ? "Taken off your shelf" : "Scoasă de pe raftul tău"));
      return added;
    } catch {
      toast.error(language === 'en' ? "Your shelf could not be updated. Try again." : "Raftul tău nu a putut fi actualizat. Încearcă din nou.");
      return null;
    } finally {
      togglingRef.current.delete(articleId);
    }
  }, [userId, language, login]);

  const isFavorited = useCallback((articleId: string) => saved.has(articleId), [saved]);

  // Memoized so the context value keeps a stable identity: a fresh object
  // literal here re-rendered every consumer (every StoryCard on the page)
  // whenever this provider rendered for any reason.
  const value = useMemo(() => ({ handleFavoriteToggle, isFavorited }), [handleFavoriteToggle, isFavorited]);

  return (
    <FavoritesContext.Provider value={value}>
      {children}
    </FavoritesContext.Provider>
  );
};

export function useFavorites() {
  const context = useContext(FavoritesContext);
  if (context === undefined) {
    throw new Error("useFavorites must be used within a FavoritesProvider");
  }
  return context;
}
