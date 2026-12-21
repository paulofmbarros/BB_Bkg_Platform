import { z } from "zod";

export const offerQuote = z.object({
  service: z.string(),
  staff: z.string(),
  address: z.string(),
  starts_at: z.iso.datetime({ offset: true }),
  expires: z.iso.datetime({ offset: true }),
  minutes: z.number().int().positive(),
  price: z.number().int().nonnegative(),
  deposit: z.number().int().nonnegative(),
  window: z.number().int().nonnegative(),
});
export type OfferQuote = z.infer<typeof offerQuote>;
