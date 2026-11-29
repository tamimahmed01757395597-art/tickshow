import { useEffect, useState } from "react";
import { Icon } from "./Icon";

/** Bottom-of-screen action for phone-width public pages. */
export default function MobileStickyCta({ href, label }: { href: string; label: string }) {
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    const footer = document.querySelector<HTMLElement>(".site-footer");
    if (!footer || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      ([entry]) => setHidden(Boolean(entry?.isIntersecting)),
      { threshold: 0 },
    );
    observer.observe(footer);
    return () => observer.disconnect();
  }, []);

  return (
    <div className={hidden ? "sticky-mobile-cta is-hidden" : "sticky-mobile-cta"}>
      <a className="button button-primary" href={href}>
        {label} <Icon name="arrowRight" size={18} />
      </a>
    </div>
  );
}
