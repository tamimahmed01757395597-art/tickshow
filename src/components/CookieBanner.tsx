import { useEffect, useState } from "react";
import { Icon } from "./Icon";

const STORAGE_KEY = "tickshow-cookie-notice-v1";

function wasDismissed() {
  try {
    return window.localStorage.getItem(STORAGE_KEY) === "dismissed";
  } catch {
    return false;
  }
}

/** Explains the essential cookies this site actually uses. */
export default function CookieBanner() {
  const [visible, setVisible] = useState(() => !wasDismissed());

  useEffect(() => {
    document.body.classList.toggle("has-cookie-notice", visible);
    return () => document.body.classList.remove("has-cookie-notice");
  }, [visible]);

  if (!visible) return null;

  const dismiss = () => {
    try {
      window.localStorage.setItem(STORAGE_KEY, "dismissed");
    } catch {
      // The notice still closes for this page view if storage is unavailable.
    }
    setVisible(false);
  };

  return (
    <aside className="cookie-banner" aria-label="Cookie notice">
      <div>
        <strong>Only what this site needs</strong>
        <p>
          TickShow uses essential cookies to keep you signed in and a local preference to remember
          this notice. Optional analytics only run if the site operator enables them.
        </p>
      </div>
      <div className="cookie-actions">
        <a href="/privacy">Privacy policy</a>
        <button className="button button-primary" type="button" onClick={dismiss}>
          Got it <Icon name="arrowRight" size={16} />
        </button>
      </div>
    </aside>
  );
}
