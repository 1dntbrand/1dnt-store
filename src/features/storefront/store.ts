import { createStore } from "zustand/vanilla";
import {
  calculateCart,
  isProductVariant,
  variantKey,
  type CartItem,
  type Collection,
  type ProductKind,
  type ProductVariant,
} from "@/domain/commerce/catalog";
import { cartLineLimit, variantLimit } from "@/domain/commerce/availability";
import { SHIPPING_PRICE } from "@/domain/commerce/shipping";
import messages from "./data/messages.json";
import serviceData from "./data/services.json";
import { languages, type Language } from "./lib/catalog";
import { rememberLanguage } from "./lib/language";
import { variantChoiceSummary } from "./lib/product-options";
import {
  serviceIds,
  type ServiceId,
  type ServiceText,
} from "./lib/service-text";
import {
  defaultBundleExtras,
  defaultCategories,
  defaultFields,
  readSavedCart,
  readSnapshot,
  saveCartAndLanguage,
  saveSelection,
  validField,
  type Category,
  type FieldName,
  type Snapshot,
} from "./lib/storage";
import { withField } from "./lib/set-colours";

const dictionary: Record<string, Partial<Record<Language, string>>> = messages;

const services = serviceData as Record<Language, ServiceText>;
type Placeholders = Record<string, string>;

/** Replace `{name}` placeholders; unknown names stay visible for review. */
function fillPlaceholders(text: string, values: Placeholders) {
  return text.replace(/\{(\w+)\}/g, (match, name: string) =>
    Object.hasOwn(values, name) ? values[name] : match,
  );
}

function fillServiceText<T>(value: T, values: Placeholders): T {
  if (typeof value === "string") return fillPlaceholders(value, values) as T;
  if (Array.isArray(value))
    return value.map((item) => fillServiceText(item, values)) as T;
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [
        key,
        fillServiceText(item, values),
      ]),
    ) as T;
  return value;
}
const languageHelpers = Object.fromEntries(
  languages.map((language) => {
    const formatter = new Intl.NumberFormat(
      { en: "en-IE", pl: "pl-PL", ru: "ru-RU", uk: "uk-UA" }[language],
      { style: "currency", currency: "PLN" },
    );
    const money = (cents: number) => formatter.format(cents / 100);
    const decimal = language === "en" ? "." : ",";
    const metres = (value: string | number, digits?: number) =>
      `${(typeof value === "number" ? value.toFixed(digits ?? 1) : value).replace(".", decimal)} ${t("mUnit")}`;
    const shippingValues: Placeholders = {
      shippingPrice: money(SHIPPING_PRICE),
    };
    const t = (key: string, values?: Placeholders) =>
      fillPlaceholders(
        dictionary[key]?.[language] ?? dictionary[key]?.en ?? key,
        values ? { ...shippingValues, ...values } : shippingValues,
      );
    return [
      language,
      {
        t,
        money,
        service: fillServiceText(services[language], shippingValues),
        metres,
        centimetres: (value: string) => `${value} ${t("centimetreUnit")}`,
        choiceSummary: (colour: string, size: string) =>
          // The size stays with its unit: "2,5 м" never breaks in two.
          variantChoiceSummary(colour, size, t, language).replace(
            /(\d) (?=\S+$)/,
            "$1\u00a0",
          ),
      },
    ];
  }),
) as Record<
  Language,
  {
    t: (key: string, values?: Placeholders) => string;
    money: (cents: number) => string;
    service: ServiceText;
    /** "1.5" → "1.5 m" / "1,5 м"; numbers keep the digits asked for. */
    metres: (value: string | number, digits?: number) => string;
    centimetres: (value: string) => string;
    choiceSummary: (colour: string, size: string) => string;
  }
>;

function cartState(cart: CartItem[]) {
  return {
    cart,
    cartCount: cart.reduce((sum, item) => sum + item.qty, 0),
    pricing: calculateCart(cart),
    cartHasStockIssue: cart.some((item) => item.qty > variantLimit(item)),
  };
}
interface StorefrontActions {
  restore: () => void;
  /** Takes the bag as another tab saved it (paid, changed or expired). */
  syncCart: () => void;
  setLanguage: (language: string) => void;
  setField: (name: FieldName, value: string) => void;
  setView: (kind: ProductKind, view: number) => void;
  /** A choice that changes the product's photos: the gallery starts over. */
  chooseOption: (name: FieldName, value: string, kind: ProductKind) => void;
  setCategory: (collection: Collection, category: Category) => void;
  setBundleExtra: (collection: Collection, includeExtra: boolean) => void;
  openDialog: (id: string) => void;
  /**
   * One step back: a customer-care page opened from another dialog returns
   * to it, any other dialog closes.
   */
  closeDialog: () => void;
  /** Closes whatever is open, without stepping back to an earlier dialog. */
  closeAllDialogs: () => void;
  openSizeGuide: (
    kind: ProductKind,
    size: string,
    onSelect?: (size: string) => void,
  ) => void;
  applyGuideSize: (size: string) => void;
  /**
   * Opens a customer-care page. From another dialog, pass its id: closing
   * the page goes back there instead of to the storefront.
   */
  openService: (id: ServiceId, returnTo?: string) => void;
  addItems: (variants: readonly ProductVariant[]) => void;
  changeQuantity: (id: string, quantity: number) => void;
  /** Several lines at once, e.g. every piece of a set: one update. */
  changeQuantities: (changes: { id: string; qty: number }[]) => void;
  /**
   * Takes a line or a set out of the bag and keeps the bag as it was, so
   * the removal can be undone until anything else changes it.
   */
  removeItems: (changes: { id: string; qty: number }[], label: string) => void;
  /** Puts back what the last removal took out. */
  undoRemove: () => void;
  dismissRemoved: () => void;
  dismissAdded: () => void;
}

/** The latest successful add, shown as a short confirmation. */
export interface AddedNotice {
  stamp: number;
  variants: readonly ProductVariant[];
}

/** The latest removal from the bag, with the bag as it was before it. */
export interface RemovedNotice {
  stamp: number;
  /** What left: a product's name, or the set's line ("Set of 2"). */
  label: string;
  cart: CartItem[];
}
export type StorefrontState = Snapshot &
  StorefrontActions &
  typeof languageHelpers.en &
  ReturnType<typeof cartState> & {
    activeDialog: string | null;
    guideSize: string;
    cartNotice: string | null;
    lastAdded: AddedNotice | null;
    lastRemoved: RemovedNotice | null;
    serviceIndex: number;
    /** The dialog the customer-care page was opened from, if any. */
    serviceReturn: string | null;
    views: Record<ProductKind, number>;
  };

export function createStorefrontStore(initialLanguage: Language = "en") {
  return createStore<StorefrontState>()((set, get) => {
    let applySize: ((size: string) => void) | undefined;
    /** Every way of opening a dialog: one place clears the add toast. */
    function showDialog(
      activeDialog: string,
      extra: Partial<StorefrontState> = {},
    ) {
      set({
        serviceReturn: null,
        ...extra,
        activeDialog,
        lastAdded: null,
        lastRemoved: null,
      });
    }
    function updateField(name: FieldName, value: string) {
      if (get().fields[name] === value || !validField(name, value))
        return false;
      const fields = withField(get().fields, name, value);
      set({ fields });
      saveSelection(get());
      return true;
    }
    return {
      language: initialLanguage,
      fields: { ...defaultFields },
      ...languageHelpers[initialLanguage],
      ...cartState([]),
      cartNotice: null,
      lastAdded: null,
      lastRemoved: null,
      categories: { ...defaultCategories },
      bundleExtras: { ...defaultBundleExtras },
      activeDialog: null,
      guideSize: "S",
      serviceIndex: 0,
      serviceReturn: null,
      views: { collar: 0, leash: 0, harness: 0 },
      restore() {
        // The page's own language wins (its address, /pl or /en, or the
        // server's pick for pages without one); it becomes the saved choice.
        const language = get().language as Language;
        const snapshot = readSnapshot(language);
        set({
          ...snapshot,
          language,
          ...languageHelpers[language],
          ...cartState(snapshot.cart),
        });
        rememberLanguage(language);
      },
      syncCart() {
        const cart = readSavedCart();
        const lines = (items: CartItem[]) =>
          JSON.stringify(items.map(({ id, qty }) => [id, qty]));
        if (lines(cart) === lines(get().cart)) return;
        set({ ...cartState(cart), lastRemoved: null });
      },
      setLanguage(language) {
        if (!languages.includes(language as Language)) return;
        set({ language, ...languageHelpers[language as Language] });
        saveCartAndLanguage(get(), { cartChanged: false });
        rememberLanguage(language as Language);
      },
      setField: updateField,
      setView(kind, view) {
        set((state) => ({ views: { ...state.views, [kind]: view } }));
      },
      chooseOption(name, value, kind) {
        if (updateField(name, value)) get().setView(kind, 0);
      },
      setCategory(collection, category) {
        const { categories } = get();
        if (categories[collection] === category) return;
        set({ categories: { ...categories, [collection]: category } });
        saveSelection(get());
      },
      setBundleExtra(collection, includeExtra) {
        set((state) => ({
          bundleExtras: { ...state.bundleExtras, [collection]: includeExtra },
        }));
        saveSelection(get());
      },
      openDialog(id) {
        if (id === "checkoutPanel" && get().cartHasStockIssue) return;
        applySize = undefined;
        showDialog(id, id === "cartPanel" ? { cartNotice: null } : {});
      },
      closeDialog() {
        applySize = undefined;
        const { activeDialog, serviceReturn } = get();
        set({
          activeDialog: activeDialog === "serviceDialog" ? serviceReturn : null,
          serviceReturn: null,
          lastRemoved: null,
        });
      },
      closeAllDialogs() {
        applySize = undefined;
        set({ activeDialog: null, serviceReturn: null, lastRemoved: null });
      },
      openSizeGuide(kind, size, onSelect) {
        applySize = onSelect;
        showDialog(`${kind}SizeGuide`, { guideSize: size });
      },
      applyGuideSize(size) {
        applySize?.(size);
        get().closeDialog();
      },
      openService(id, returnTo) {
        applySize = undefined;
        showDialog("serviceDialog", {
          serviceIndex: serviceIds.indexOf(id),
          serviceReturn: returnTo ?? null,
        });
      },
      addItems(variants) {
        if (!variants.length) return;
        const next = new Map(get().cart.map((item) => [item.id, item]));
        for (const variant of variants) {
          if (!isProductVariant(variant)) return;
          const id = variantKey(variant);
          const qty = (next.get(id)?.qty ?? 0) + 1;
          const limit = variantLimit(variant);
          if (qty > limit) {
            showDialog("cartPanel", {
              cartNotice:
                limit === cartLineLimit ? "quantityLimit" : "cartStockLimit",
            });
            return;
          }
          next.set(id, { ...variant, id, qty });
        }
        // Stay on the product: confirm with a toast instead of the bag panel.
        set({
          ...cartState([...next.values()]),
          cartNotice: null,
          lastAdded: { stamp: Date.now(), variants: [...variants] },
          lastRemoved: null,
        });
        saveCartAndLanguage(get());
      },
      dismissAdded() {
        set({ lastAdded: null });
      },
      changeQuantity(id, quantity) {
        if (!Number.isInteger(quantity)) return;
        const line = get().cart.find((item) => item.id === id);
        if (!line || (quantity > line.qty && quantity > variantLimit(line)))
          return;
        const cart = get()
          .cart.map((item) =>
            item.id === id ? { ...item, qty: quantity } : item,
          )
          .filter((item) => item.qty > 0);
        set({ ...cartState(cart), cartNotice: null, lastRemoved: null });
        saveCartAndLanguage(get());
      },
      changeQuantities(changes) {
        const next = new Map(changes.map(({ id, qty }) => [id, qty]));
        for (const line of get().cart) {
          const quantity = next.get(line.id);
          if (quantity === undefined) continue;
          if (!Number.isInteger(quantity) || quantity < 0) return;
          if (quantity > line.qty && quantity > variantLimit(line)) return;
        }
        const cart = get()
          .cart.map((item) =>
            next.has(item.id) ? { ...item, qty: next.get(item.id)! } : item,
          )
          .filter((item) => item.qty > 0);
        set({ ...cartState(cart), cartNotice: null, lastRemoved: null });
        saveCartAndLanguage(get());
      },
      removeItems(changes, label) {
        const before = get().cart;
        get().changeQuantities(changes);
        const after = get().cart;
        const changed =
          after.length !== before.length ||
          after.some((item, index) => item.qty !== before[index].qty);
        if (changed)
          set({ lastRemoved: { stamp: Date.now(), label, cart: before } });
      },
      undoRemove() {
        const removed = get().lastRemoved;
        if (!removed) return;
        set({
          ...cartState(removed.cart),
          cartNotice: null,
          lastRemoved: null,
        });
        saveCartAndLanguage(get());
      },
      dismissRemoved() {
        set({ lastRemoved: null });
      },
    };
  });
}
