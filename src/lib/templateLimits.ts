/** Limits shared by the server's validation and the builder (client-safe: no server imports). */
export const TEMPLATE_LIMITS = {
  name: 100, sections: 30, items: 100, setsPerItem: 20, totalSets: 1000, sectionName: 60, note: 500, notes: 2000, minutes: 600,
} as const;
