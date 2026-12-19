/** Do something slow with each of a list, such as reading files, a few at a time. The results are in the list's order. */
export async function eachOf<T, R>(list: readonly T[], f: (item: T) => Promise<R>, atOnce = 8): Promise<R[]> {
  const out: R[] = [];
  let next = 0;
  const work = async () => {
    for (let i = next++; i < list.length; i = next++) out[i] = await f(list[i]!);
  };
  await Promise.all(Array.from({ length: Math.min(atOnce, list.length) }, work));
  return out;
}
