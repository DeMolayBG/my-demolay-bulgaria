// Placeholder of the M5.0 shared commit: refuses every call. M5.3 builds the function.
Deno.serve(() =>
  Response.json({ error: { status: 503, key: 'common.errors.unavailable' } }, { status: 503 }),
);
