import { useEffect, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { rememberReturnPath } from "@/lib/return-path";

/**
 * For a page that needs a signed-in reader: keeps this page as the place to
 * come back to and sends the visitor to the sign-in page, which returns them
 * here afterwards. (Without it, a link to /profile or /admin ended on the
 * front page after signing in.)
 */
export const RedirectToSignIn: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const done = useRef(false);
  useEffect(() => {
    if (done.current) return;
    done.current = true;
    rememberReturnPath(location.pathname + location.search + location.hash);
    navigate("/auth", { replace: true });
  }, [location, navigate]);
  return null;
};
