import { z } from 'zod';

export const SectionSummarySchema = z.object({
  id: z.string().min(1),
  accepted_claims: z.number().int().min(0),
  gate: z.enum(['pass', 'warn', 'fail', 'blocked', 'pass_with_waiver']),
  synthesis_eligible: z.boolean(),
});

export const TotalsSchema = z.object({
  sections: z.number().int().min(1),
  accepted_claims: z.number().int().min(0),
  dispositioned: z.number().int().min(0),
  unresolved_contradictions: z.number().int().min(0),
  preserved_contradiction_records: z.number().int().min(0).optional(),
});

export const PackManifestSchema = z.object({
  name: z.string().min(1),
  topic: z.string().min(1),
  frozen_at: z.string().datetime(),
  research_os_version: z.string().min(1),
  sections: z.array(SectionSummarySchema).min(1),
  totals: TotalsSchema,
  freeze_receipt_sha256: z.string().regex(/^[a-f0-9]{64}$/, 'Must be a 64-char hex sha256'),
  operator_notes: z.string().default(''),
}).superRefine((data, ctx) => {
  if (data.totals.sections !== data.sections.length) {
    ctx.addIssue({
      code: 'custom',
      path: ['totals', 'sections'],
      message: `totals.sections (${data.totals.sections}) must equal sections.length (${data.sections.length})`,
    });
  }
  const sectionAcceptedSum = data.sections.reduce((sum, s) => sum + s.accepted_claims, 0);
  if (data.totals.accepted_claims !== sectionAcceptedSum) {
    ctx.addIssue({
      code: 'custom',
      path: ['totals', 'accepted_claims'],
      message: `totals.accepted_claims (${data.totals.accepted_claims}) must equal sum of sections[].accepted_claims (${sectionAcceptedSum})`,
    });
  }
});

/** @param {unknown} data @returns {import('zod').SafeParseReturnType<unknown, import('zod').infer<typeof PackManifestSchema>>} */
export function parseManifest(data) {
  return PackManifestSchema.safeParse(data);
}

export const CatalogTotalsSchema = z.object({
  sections: z.number().int().min(1),
  accepted_claims: z.number().int().min(0),
  dispositioned: z.number().int().min(0),
  unresolved_contradictions: z.number().int().min(0).optional(),
  preserved_contradiction_records: z.number().int().min(0).optional(),
});

export const CatalogEntrySchema = z.object({
  name: z.string().min(1),
  topic: z.string().min(1),
  frozen_at: z.string().datetime(),
  totals: CatalogTotalsSchema,
  link: z.string().regex(/^packages\/[A-Za-z0-9][A-Za-z0-9._-]*\/?$/, 'Must be a relative packages/<name>/ link'),
});

export const CatalogSchema = z.object({
  packs: z.array(CatalogEntrySchema).min(1),
});

/** @param {unknown} data @returns {import('zod').SafeParseReturnType<unknown, import('zod').infer<typeof CatalogSchema>>} */
export function parseCatalog(data) {
  return CatalogSchema.safeParse(data);
}
