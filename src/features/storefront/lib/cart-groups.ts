import {
  calculateCart,
  itemPrice,
  type CartItem,
  type CartSet,
  type ProductKind,
} from "@/domain/commerce/catalog";

/** Sets show leash first, then collar, then harness, the order they are worn. */
const kindOrder: Record<ProductKind, number> = {
  leash: 0,
  collar: 1,
  harness: 2,
};

export interface BagSet {
  type: "set";
  /**
   * Named after the leash, the one piece every set has: a set keeps its
   * identity when a piece joins or leaves it, as long as it stays a set.
   */
  key: string;
  rate: number;
  /** How many identical sets: two of the same trio show once, as ×2. */
  count: number;
  members: CartItem[];
  /** Full price of the sets and what the shopper pays for them. */
  original: number;
  total: number;
}

export interface BagItem {
  type: "item";
  key: string;
  item: CartItem;
  /** Units of this item outside any set. */
  qty: number;
}

/**
 * The bag as the shopper should read it: every discounted set as one group,
 * identical sets merged, and whatever is left as ordinary lines. Built only
 * from the sets the price calculation made, so it always matches the total.
 */
export function groupBag(cart: CartItem[], sets: CartSet[]) {
  const byId = new Map(cart.map((item) => [item.id, item]));
  const used = new Map<string, number>();
  const groups = new Map<string, BagSet>();
  for (const set of sets) {
    const members = set.ids
      .map((id) => byId.get(id))
      .filter((item): item is CartItem => !!item)
      .sort((a, b) => kindOrder[a.kind] - kindOrder[b.kind]);
    if (members.length !== set.ids.length) continue;
    for (const member of members)
      used.set(member.id, (used.get(member.id) ?? 0) + 1);
    const key = `${set.rate}:${members.map((member) => member.id).join("+")}`;
    const original = members.reduce((sum, item) => sum + itemPrice(item), 0);
    const total =
      original -
      members.reduce(
        (sum, item) => sum + Math.round(itemPrice(item) * set.rate),
        0,
      );
    const group = groups.get(key);
    if (group) {
      group.count += 1;
      group.original += original;
      group.total += total;
    } else
      groups.set(key, {
        type: "set",
        key,
        rate: set.rate,
        count: 1,
        members,
        original,
        total,
      });
  }
  const bagSets = [...groups.values()];
  /** How many sets each leash is in: they need different keys. */
  const perLeash = new Map<string, number>();
  for (const set of bagSets) {
    const leash = set.members[0].id;
    const earlier = perLeash.get(leash) ?? 0;
    perLeash.set(leash, earlier + 1);
    set.key = earlier ? `set ${leash} ${earlier}` : `set ${leash}`;
  }
  const loose: BagItem[] = cart.flatMap((item) => {
    const qty = item.qty - (used.get(item.id) ?? 0);
    return qty > 0 ? [{ type: "item" as const, key: item.id, item, qty }] : [];
  });
  return [...bagSets, ...loose];
}

type BagGroup = BagSet | BagItem;

function unitsOf(group: BagGroup | undefined, id: string) {
  if (!group) return 0;
  if (group.type === "item") return group.item.id === id ? group.qty : 0;
  return group.members.some((member) => member.id === id) ? group.count : 0;
}

/**
 * Where in the bag a piece disappears when its line goes down to `qty`:
 * the key of the set or the line, or null when only a number changes.
 *
 * Usually it is where the shopper took it from. But sets form themselves:
 * take one of two identical collars out of a set and the spare one steps
 * in, so what disappears is the spare's own line.
 */
export function whereItLeaves(
  cart: CartItem[],
  { id, qty }: { id: string; qty: number },
  takenFrom: string,
) {
  const next = cart
    .map((item) => (item.id === id ? { ...item, qty } : item))
    .filter((item) => item.qty > 0);
  const after = new Map(
    groupBag(next, calculateCart(next).sets).map((group) => [group.key, group]),
  );
  const emptied = groupBag(cart, calculateCart(cart).sets)
    .filter(
      (group) =>
        unitsOf(group, id) > 0 && unitsOf(after.get(group.key), id) === 0,
    )
    .map((group) => group.key);
  return emptied.includes(takenFrom) ? takenFrom : (emptied[0] ?? null);
}
