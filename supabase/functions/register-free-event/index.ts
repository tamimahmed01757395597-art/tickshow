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

const bodySchema = z.object({
  eventSlug: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  quantity: z.number().int().min(1),
  buyerName: z.string().trim().min(1).max(160),
  buyerPhone: z.string().trim().min(7).max(32),
});

type CreatedOrder = {
  order_id: string;
  order_number: string;
  event_title: string;
};

function publicError(caught: unknown): { status: number; message: string } {
  if (caught instanceof z.ZodError) {
    return { status: 400, message: "Check the details you entered and try again." };
  }
  const message = caught instanceof Error ? caught.message : "Registration could not be completed.";
  if (/too large/i.test(message)) {
    return { status: 413, message: "The registration request is too large." };
  }
  if (/json|body is required/i.test(message)) {
    return { status: 400, message: "Check the details you entered and try again." };
  }
  if (/sign in/i.test(message)) return { status: 401, message };
  if (
    /not enough|not open|not on sale|requires paid|up to|valid name|valid email|valid phone|registration/i.test(
      message,
    )
  ) {
    return { status: 400, message };
  }
  if (/configuration|key|not configured|SITE_URL/i.test(message)) {
    return { status: 503, message: "Registration is not configured." };
  }
  console.error("Free registration error:", message);
  return { status: 500, message: "Registration could not be completed. Please try again." };
}

function requireServerEnv() {
  const supabaseUrl = Deno.env.get("SUPABASE_URL")?.trim() ?? "";
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY")?.trim() ?? "";
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")?.trim() ?? "";
  const siteUrl = Deno.env.get("SITE_URL")?.trim() ?? "";

  if (!supabaseUrl || !anonKey || !serviceRoleKey || !siteUrl) {
    throw new Error("Server configuration is incomplete.");
  }
  try {
    new URL(siteUrl);
  } catch {
    throw new Error("SITE_URL is not a valid URL.");
  }
  return { supabaseUrl, anonKey, serviceRoleKey };
}

export default {
  fetch: async (request) => {
    const origins = allowedOrigins();
    const headers = corsHeaders(origins, request);

    if (!isOriginAllowed(origins, request)) {
      return json({ error: "Origin is not allowed." }, 403, headers);
    }
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
    if (request.method !== "POST") {
      return json({ error: "Method not allowed." }, 405, headers);
    }

    try {
      const env = requireServerEnv();
      const token = bearerToken(request);
      const userClient = createClient(env.supabaseUrl, env.anonKey, {
        global: { headers: { Authorization: `Bearer ${token}` } },
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const { data: authData, error: authError } = await userClient.auth.getUser(token);
      if (authError || !authData.user) {
        return json({ error: "Sign in to continue." }, 401, headers);
      }
      const email = authData.user.email?.trim().toLowerCase();
      if (!email) {
        return json({ error: "Your account needs a verified email before registration." }, 400, headers);
      }
      const serviceClient = createClient(env.supabaseUrl, env.serviceRoleKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      if (!(await allowSharedRequest(serviceClient, `free-registration:${authData.user.id}`, 8, 600))) {
        return json({ error: "Too many registration attempts. Try again shortly." }, 429, headers);
      }

      const input = bodySchema.parse(await readBoundedJson(request, 8 * 1024));
      const { data, error } = await serviceClient.rpc("create_free_registration_order", {
        p_event_slug: input.eventSlug,
        p_quantity: input.quantity,
        p_buyer_name: input.buyerName,
        p_buyer_email: email,
        p_buyer_phone: input.buyerPhone,
        p_customer_id: authData.user.id,
      });
      if (error || !data) {
        throw new Error(error?.message ?? "The registration could not be created.");
      }
      const created = (Array.isArray(data) ? data[0] : data) as CreatedOrder | undefined;
      if (!created?.order_id) throw new Error("The registration could not be created.");

      let emailSent = false;
      let emailNotice = "";
      try {
        const sendResponse = await fetch(
          `${env.supabaseUrl}/functions/v1/send-storefront-ticket`,
          {
            method: "POST",
            headers: {
              Authorization: request.headers.get("Authorization") ?? "",
              apikey: env.anonKey,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({ action: "send", order_id: created.order_id }),
          },
        );
        if (sendResponse.ok) {
          emailSent = true;
        } else {
          const detail = (await sendResponse.text()).slice(0, 200);
          emailNotice = "Your ticket is ready. Use the resend button if the email does not arrive.";
          console.error("Free ticket email could not be sent automatically:", detail);
        }
      } catch (caught) {
        emailNotice = "Your ticket is ready. Use the resend button if the email does not arrive.";
        console.error(
          "Free ticket email could not be sent automatically:",
          caught instanceof Error ? caught.message : "Unknown error",
        );
      }

      return json(
        {
          orderId: created.order_id,
          orderNumber: created.order_number,
          eventTitle: created.event_title,
          emailSent,
          emailNotice,
        },
        200,
        headers,
      );
    } catch (caught) {
      const { status, message } = publicError(caught);
      return json({ error: message }, status, headers);
    }
  },
};
