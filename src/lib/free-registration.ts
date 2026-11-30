import { z } from "zod";
import { functionErrorMessage } from "./function-error";
import { requireSupabase } from "./supabase";

const registrationInput = z.object({
  eventSlug: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  quantity: z.number().int().min(1),
  buyerName: z.string().trim().min(1).max(160),
  buyerPhone: z.string().trim().min(7).max(32),
});

const registrationResponse = z.object({
  orderId: z.string().uuid(),
  orderNumber: z.string().min(1),
  eventTitle: z.string().min(1),
  emailSent: z.boolean(),
  emailNotice: z.string(),
});

export type FreeRegistrationInput = z.infer<typeof registrationInput>;
export type FreeRegistrationResult = z.infer<typeof registrationResponse>;

export async function registerFreeEvent(
  input: FreeRegistrationInput,
): Promise<FreeRegistrationResult> {
  const payload = registrationInput.parse(input);
  const { data, error } = await requireSupabase().functions.invoke<unknown>(
    "register-free-event",
    { body: payload },
  );
  if (error) {
    throw new Error(
      await functionErrorMessage(error, "Registration could not be completed. Please try again."),
    );
  }
  const result = registrationResponse.safeParse(data);
  if (!result.success) throw new Error("The registration service returned an unexpected response.");
  return result.data;
}
