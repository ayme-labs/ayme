import { z } from "zod";

export const VisitIdSchema = z
  .string()
  .regex(/^visit_\d+$/)
  .brand<"VisitId">();
export type VisitId = z.infer<typeof VisitIdSchema>;

export type VisitStartedCause = "initial" | "navigate" | "openPage";
