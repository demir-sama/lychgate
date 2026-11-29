import { z } from "zod";

/** An optional YYYY-MM-DD cite date. An empty string means "none". */
const citeDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "use YYYY-MM-DD")
  .optional()
  .or(z.literal("").transform(() => undefined));

/**
 * What the web API accepts. The `docs` kind (files read inside the GitHub Action runner)
 * is deliberately absent: it never comes from a request.
 */
export const ScanInputSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("site"),
    url: z.string().trim().min(4).max(2048),
    sitemap: z.boolean().optional(),
    citeDate,
  }),
  z.object({
    kind: z.literal("github"),
    repo: z.string().trim().min(3).max(300),
  }),
  z.object({
    kind: z.literal("markdown"),
    text: z.string().min(1).max(500_000),
    citeDate,
  }),
]);
