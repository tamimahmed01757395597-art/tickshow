import { useEffect, useState } from "react";
import { requireSupabase } from "./supabase";

export type PublicPlatformSettings = {
  announcement: string;
  supportEmail: string;
};

const DEFAULTS: PublicPlatformSettings = {
  announcement: "",
  supportEmail: "support@tickshow.com",
};

/** Public values are readable under the existing `is_public` RLS policy. */
export async function fetchPublicPlatformSettings(): Promise<PublicPlatformSettings> {
  const { data, error } = await requireSupabase()
    .from("platform_settings")
    .select("key, value")
    .eq("is_public", true);
  if (error) throw new Error(error.message);

  const settings: PublicPlatformSettings = { ...DEFAULTS };
  for (const row of data ?? []) {
    if (typeof row.value !== "string") continue;
    if (row.key === "public.announcement") settings.announcement = row.value;
    if (row.key === "public.support_email") settings.supportEmail = row.value;
  }
  return settings;
}

/** Site-wide public settings, falling back to safe defaults if lookup fails. */
export function usePublicPlatformSettings(): PublicPlatformSettings {
  const [settings, setSettings] = useState<PublicPlatformSettings>(DEFAULTS);
  useEffect(() => {
    let active = true;
    fetchPublicPlatformSettings()
      .then((next) => {
        if (active) setSettings(next);
      })
      .catch(() => {
        // Keep defaults; platform settings are optional site configuration.
      });
    return () => {
      active = false;
    };
  }, []);
  return settings;
}
