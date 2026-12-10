/** A Storage in memory; `broken` throws like a blocked browser storage. */
export const memoryStorage = (broken = false): Storage => {
  const data = new Map<string, string>();
  const guard = () => {
    if (broken) throw new Error("SecurityError");
  };
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    key: (index) => [...data.keys()][index] ?? null,
    getItem: (name) => {
      guard();
      return data.get(name) ?? null;
    },
    setItem: (name, value) => {
      guard();
      data.set(name, String(value));
    },
    removeItem: (name) => {
      guard();
      data.delete(name);
    },
  };
};
