import { createClient } from "npm:@supabase/supabase-js@2";
import { z } from "npm:zod@4.6.7";
import {
  allowSharedRequest,
  allowedOrigins,
  corsHeaders,
  isOriginAllowed,
  json,
  readBoundedJson,
} from "../_shared/http.ts";
import { bearerToken } from "../_shared/stripe-env.ts";

const requestSchema = z.object({
  event_id: z.string().uuid(),
  email: z.string().trim().email().max(254),
});

function secureToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function hashToken(token: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (character) => {
    const entities: Record<string, string> = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    };
    return entities[character]!;
  });
}

function publicError(caught: unknown) {
  if (caught instanceof z.ZodError) {
    return { status: 400, message: "Enter a valid event and staff email address." };
  }
  const message = caught instanceof Error ? caught.message : "The staff invitation could not be sent.";
  if (/too large/i.test(message)) return { status: 413, message: "The invitation request is too large." };
  if (/json|body is required/i.test(message)) return { status: 400, message: "Check the invitation details and try again." };
  if (/sign in/i.test(message)) return { status: 401, message };
  if (/not enabled|not allowed|cannot accept|not active|administrator|manage staff/i.test(message)) {
    return { status: 403, message };
  }
  if (/already assigned|already pending|invalid.*email|valid staff email/i.test(message)) {
    return { status: 409, message };
  }
  if (/configuration|not configured|site_url/i.test(message)) {
    return { status: 503, message: "Staff email invitations are not configured." };
  }
  if (/brevo|email provider/i.test(message)) {
    return { status: 502, message: "The invitation email could not be delivered. Try again later." };
  }
  if (/event not found/i.test(message)) return { status: 404, message };
  console.error("Event staff invitation failed:", message);
  return { status: 500, message: "The invitation could not be sent. Please try again." };
}

export default {
  fetch: async (request: Request) => {
    const origins = allowedOrigins();
    const headers = corsHeaders(origins, request);
    if (!isOriginAllowed(origins, request)) return json({ error: "Origin is not allowed." }, 403, headers);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
    if (request.method !== "POST") return json({ error: "Method not allowed." }, 405, headers);

    let userClient: ReturnType<typeof createClient> | null = null;
    let invitationId: string | null = null;
    try {
      const supabaseUrl = Deno.env.get("SUPABASE_URL")?.trim() ?? "";
      const anonKey = Deno.env.get("SUPABASE_ANON_KEY")?.trim() ?? "";
      const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")?.trim() ?? "";
      const brevoApiKey = Deno.env.get("BREVO_API_KEY")?.trim() ?? "";
      const fromEmail = Deno.env.get("BREVO_FROM_EMAIL")?.trim() ?? "";
      const fromName = Deno.env.get("BREVO_FROM_NAME")?.trim() || "TickShow";
      const siteUrl = Deno.env.get("SITE_URL")?.trim() ?? "";
      if (!supabaseUrl || !anonKey || !serviceRoleKey || !brevoApiKey || !fromEmail || !siteUrl) {
        throw new Error("Staff email invitation configuration is incomplete.");
      }
      const site = new URL(siteUrl);
      if (site.protocol !== "https:" && site.hostname !== "localhost" && site.hostname !== "127.0.0.1") {
        throw new Error("SITE_URL must use HTTPS.");
      }

      const token = bearerToken(request);
      userClient = createClient(supabaseUrl, anonKey, {
        global: { headers: { Authorization: `Bearer ${token}` } },
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const { data: authData, error: authError } = await userClient.auth.getUser(token);
      if (authError || !authData.user) throw new Error("Sign in to invite event staff.");
      const serviceClient = createClient(supabaseUrl, serviceRoleKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      if (!(await allowSharedRequest(serviceClient, `staff-invitation:${authData.user.id}`, 5, 600))) {
        return json({ error: "Too many invitations. Try again in a few minutes." }, 429, headers);
      }

      const input = requestSchema.parse(await readBoundedJson(request, 4 * 1024));
      const email = input.email.toLowerCase();
      const rawToken = secureToken();
      const { data, error } = await userClient.rpc("organizer_app_create_staff_invitation", {
        p_event_id: input.event_id,
        p_email: email,
        p_token_hash: await hashToken(rawToken),
      });
      if (error) throw new Error(error.message);
      const invitation = data?.[0] as { invitation_id?: string; event_title?: string } | undefined;
      if (!invitation?.invitation_id || !invitation.event_title) {
        throw new Error("The invitation could not be prepared.");
      }
      invitationId = invitation.invitation_id;

      const inviteUrl = new URL(site.href);
      inviteUrl.hash = `/staff-invite?token=${rawToken}`;
      const eventTitle = escapeHtml(invitation.event_title);
      const message = await fetch("https://api.brevo.com/v3/smtp/email", {
        method: "POST",
        headers: {
          "api-key": brevoApiKey,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          sender: { name: fromName, email: fromEmail },
          to: [{ email }],
          subject: "You're invited to join a TickShow event team",
          htmlContent: `<div style="font-family:Arial,sans-serif;color:#111;max-width:600px">
            <h1>You're invited to scan tickets</h1>
            <p>An event organizer invited you to help check in guests for
            <strong>${eventTitle}</strong>.</p>
            <p>This invitation expires in 7 days and grants access only to this event.</p>
            <p><a href="${inviteUrl.href}">Review invitation</a></p>
            <p>If you do not already have a TickShow account, create one with this email address before accepting.</p>
          </div>`,
        }),
      });
      if (!message.ok) {
        console.error(`Brevo rejected event staff invitation (HTTP ${message.status}).`);
        throw new Error("The Brevo email provider could not deliver the invitation.");
      }
      return json({ sent: true }, 200, headers);
    } catch (caught) {
      if (invitationId && userClient) {
        const { error } = await userClient.rpc("organizer_app_cancel_staff_invitation", {
          p_invitation_id: invitationId,
        });
        if (error) console.error("Could not revoke an undelivered staff invitation.");
      }
      const mapped = publicError(caught);
      return json({ error: mapped.message }, mapped.status, headers);
    }
  },
};
