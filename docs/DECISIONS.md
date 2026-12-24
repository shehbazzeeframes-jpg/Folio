# Decisions

Defaults chosen where the brief left something open (brief section 0, rule 7).

| Date | Decision | Why |
|---|---|---|
| 2026-12-24 | Product name is "Folio" for now | The brief still has the `[PRODUCT NAME]` placeholder and names "Folio" as the fallback |
| 2026-12-24 | Phase 0 plans the whole book and drafts its first 5 chapters | A 5-chapter outline would squeeze the story and hide pacing problems |
| 2026-12-24 | The Editor returns exact replacements, applied in code: serious issues only, one round | Cheaper than rewriting a chapter, and nothing outside the quoted passage can change |
| 2026-12-24 | Server-side refusal fallback is on for Opus calls and every use is logged | A declined scene is retried by another model instead of stopping the book |
| 2026-12-24 | Effort: medium for Writer and Editor, high for Architect and the scorer | Effort is billed as output; raise it only if scores call for it |
| 2026-12-24 | Scores are the middle of 3 blind readings, beside counts done in code | One reading is noisy, and a model grading its own family is lenient |
