/**
 * Schema version of the mock store. M2i.0 took it from 11 to 12; the beta chapter questionnaire
 * took it to 13; the role tips (M2g.10) took it to 14; M2f takes it to 15 (baseline 14) for the dues
 * ledger in the mock store; M2h takes it to 16 (baseline 15) for the chat, comment, help center and
 * application collections. M2e.0 takes it to 18 and M2e to 19 (baseline 16, plus two: stage 1 changes the
 * store shape with the office terms, stage 2 the seeds again with minutes and gap answers). M2g, merged after
 * M2e, takes it to 20 (baseline 19) for the usage seed, the member submissions and the parents' posts. The test
 * in data/store/schemaVersion.test.ts asserts SCHEMA_VERSION >= BASELINE_SCHEMA_VERSION + 1, so nothing
 * can lower it. Merging main into M2g took it to 22; M2j, merged after M2g, takes it to 23 for the engagement
 * collections.
 */
export const BASELINE_SCHEMA_VERSION = 19;
