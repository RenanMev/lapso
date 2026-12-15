let last: Promise<unknown> = Promise.resolve();

/** Os Ajustes salvam a cada mudança. Uma de cada vez, e quem lê espera o que ainda está sendo salvo. */
export function inOrder<T>(work: () => Promise<T>): Promise<T> {
  const result = last.then(work);
  last = result.catch(() => {});
  return result;
}
