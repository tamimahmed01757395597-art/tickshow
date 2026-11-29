/**
 * Optional, privacy-friendly page analytics.
 *
 * Analytics stay off until a deployment sets VITE_PLAUSIBLE_DOMAIN. The value
 * is a domain name only; the script URL is fixed in code so no arbitrary
 * third-party script can be injected through configuration.
 */
let started = false;

export function initAnalytics() {
  if (started || typeof document === "undefined") return;
  started = true;

  const domain = import.meta.env.VITE_PLAUSIBLE_DOMAIN?.trim() ?? "";
  if (!/^[a-z0-9.-]+$/i.test(domain)) return;

  const script = document.createElement("script");
  script.defer = true;
  script.src = "https://plausible.io/js/script.js";
  script.dataset.domain = domain;
  document.head.appendChild(script);
}
