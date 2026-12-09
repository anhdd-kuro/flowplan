// The product's languages only (Japanese, English): the test switch
// (tests/helpers/cleanup.mjs, NEXT_PUBLIC_FLOWPLAN_TEST_LOCALES) is off while
// `fn` runs.
export async function offeredLocalesOnly<T>(fn: () => T | Promise<T>): Promise<T> {
  const saved = process.env.NEXT_PUBLIC_FLOWPLAN_TEST_LOCALES;
  process.env.NEXT_PUBLIC_FLOWPLAN_TEST_LOCALES = "";
  try {
    return await fn();
  } finally {
    if (saved === undefined) delete process.env.NEXT_PUBLIC_FLOWPLAN_TEST_LOCALES;
    else process.env.NEXT_PUBLIC_FLOWPLAN_TEST_LOCALES = saved;
  }
}
