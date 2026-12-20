import { useEffect, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { rememberReturnPath, takeSignOut } from "@/lib/return-path";

/**
 * For a page that needs a signed-in reader: keeps this page as the place to
 * come back to and sends the visitor to the sign-in page, which returns them
 * here afterwards. (Without it, a link to /profile or /admin ended on the
 * front page after signing in.) Someone who has just signed out on such a
 * page wants neither: they go to the front page.
 */
export const RedirectToSignIn: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const done = useRef(false);
  useEffect(() => {
    if (done.current) return;
    done.current = true;
    if (takeSignOut()) {
      navigate("/", { replace: true });
      return;
    }
    rememberReturnPath(location.pathname + location.search + location.hash);
    navigate("/auth", { replace: true });
  }, [location, navigate]);
  return null;
};
