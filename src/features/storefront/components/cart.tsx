"use client";
import { ArrowIcon, CloseIcon, TrashIcon } from "./icons";
import Image from "next/image";
import { useStorefront } from "../storefront-context";
import { itemPrice, type CartItem } from "@/domain/commerce/catalog";
import { variantLimit } from "@/domain/commerce/availability";
import { VariantThumb } from "./variant-thumb";
import { productTitleKey } from "../lib/product-options";
import { suggestSetItem } from "../lib/set-suggestion";
import {
  groupBag,
  whereItLeaves,
  type BagItem,
  type BagSet,
} from "../lib/cart-groups";
import { Dialog } from "./dialog";
import { CloseButton } from "./close-button";
import { BrandText } from "./brand-text";
import { foldAway } from "../lib/exit-motion";
import { rearrange } from "../lib/rearrange";
import { EmptyBagDog } from "./empty-bag-dog";
import { SwapLabel } from "./swap-label";
import {
  useEffect,
  useId,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
} from "react";
import { useFadeOnChange, useTickOnChange } from "../lib/fade-on-change";
import { blurProps } from "../lib/image-placeholder";

/** A number in the bag that ticks when the shopper changes it. */
function Figure({
  value,
  as: Tag = "span",
  label,
  className,
  children,
}: {
  value: unknown;
  as?: "span" | "strong" | "output";
  label?: string;
  className?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLElement>(null);
  useTickOnChange(ref, value);
  return (
    <Tag
      ref={ref as never}
      className={className ? `figure ${className}` : "figure"}
      aria-label={label}
    >
      {children}
    </Tag>
  );
}

export function OrderItems({ editable = false }: { editable?: boolean }) {
  const { cart, pricing } = useStorefront((state) => ({
    cart: state.cart,
    pricing: state.pricing,
  }));
  return (
    <ul className="cart-list">
      {groupBag(cart, pricing.sets).map((group) =>
        group.type === "set" ? (
          <SetGroup key={group.key} group={group} editable={editable} />
        ) : (
          <CartLine key={group.key} group={group} editable={editable} />
        ),
      )}
    </ul>
  );
}

/** The name rearrange() knows a piece by: which entry it is in, and what. */
const blockName = (entryKey: string, itemId: string) => `${entryKey} ${itemId}`;

/**
 * Folds something in the bag away before it leaves, so the change is seen;
 * what stays then moves to its new place.
 */
function takeOut(
  entry: HTMLElement | null,
  bag: HTMLElement | null,
  change: () => void,
) {
  foldAway(entry, () => {
    // The pressed button leaves with its entry; focus stays in the bag.
    if (entry?.contains(document.activeElement))
      bag?.focus({ preventScroll: true });
    rearrange(bag, change);
  });
}

function takeOutEntry(event: MouseEvent<HTMLElement>, change: () => void) {
  const button = event.currentTarget;
  takeOut(
    button.closest<HTMLElement>("[data-cart-item]"),
    button.closest("dialog"),
    change,
  );
}

/** Photo, name and choice of one piece; shared by lines and sets. */
function PieceInfo({
  item,
  children,
}: {
  item: CartItem;
  children?: ReactNode;
}) {
  const { t, choiceSummary } = useStorefront((state) => ({
    t: state.t,
    choiceSummary: state.choiceSummary,
  }));
  const limit = variantLimit(item);
  return (
    <>
      <div className="cart-photo" data-bag-part={`photo ${item.id}`}>
        <VariantThumb variant={item} sizes="80px" steady />
      </div>
      <div className="cart-item-body" data-bag-part={`name ${item.id}`}>
        <h3>
          <BrandText>{t(productTitleKey(item))}</BrandText>
        </h3>
        <p>{choiceSummary(item.colour, item.size)}</p>
        {item.qty > limit && (
          <p className="cart-stock-message">
            <span className="stock-pill">
              {limit === 0
                ? t("outOfStock")
                : `${t("cartAvailableQuantity")} ${limit}`}
            </span>
          </p>
        )}
        {children}
      </div>
    </>
  );
}

/** One fewer, down to one: taking the last one out is "Remove"'s job,
 * which can be undone. */
function Stepper({
  label,
  value,
  canAdd,
  onDecrease,
  onIncrease,
}: {
  label: string;
  value: number;
  canAdd: boolean;
  onDecrease: () => void;
  onIncrease: () => void;
}) {
  const t = useStorefront((state) => state.t);
  return (
    <div className="quantity-control">
      <button
        type="button"
        aria-label={`${t("decrease")}, ${label}`}
        disabled={value <= 1}
        onClick={onDecrease}
      >
        −
      </button>
      <Figure as="output" label={t("quantity")} value={value}>
        {value}
      </Figure>
      <button
        type="button"
        aria-label={`${t("increase")}, ${label}`}
        disabled={!canAdd}
        onClick={onIncrease}
      >
        +
      </button>
    </div>
  );
}

/** A piece on its own: its units that are not part of any set. */
function CartLine({ group, editable }: { group: BagItem; editable: boolean }) {
  const { t, money, changeQuantity, removeItems } = useStorefront((state) => ({
    t: state.t,
    money: state.money,
    changeQuantity: state.changeQuantity,
    removeItems: state.removeItems,
  }));
  const { item, qty } = group;
  const limit = variantLimit(item);
  const title = t(productTitleKey(item));
  const removeLoose = (event: MouseEvent<HTMLElement>) =>
    takeOutEntry(event, () =>
      removeItems([{ id: item.id, qty: item.qty - qty }], title),
    );
  return (
    <li
      className={editable ? "cart-item cart-item-editable" : "cart-item"}
      data-cart-item
      data-bag-block={blockName(group.key, item.id)}
      data-sold-out={limit === 0 || undefined}
    >
      <PieceInfo item={item}>
        {!editable && (
          <p>
            {t("quantity")}: {qty}
          </p>
        )}
      </PieceInfo>
      <div className="cart-line-price">
        <span>{money(itemPrice(item) * qty)}</span>
      </div>
      {editable && (
        <div className="cart-actions">
          <Stepper
            label={title}
            value={qty}
            canAdd={item.qty < limit}
            onDecrease={() => changeQuantity(item.id, item.qty - 1)}
            onIncrease={() => changeQuantity(item.id, item.qty + 1)}
          />
          <button
            type="button"
            className="text-button cart-remove"
            onClick={removeLoose}
          >
            {t("remove")}
          </button>
        </div>
      )}
    </li>
  );
}

/**
 * One piece of a set, on its card. In the bag it can leave the set on its
 * own; where the set is there more than once, the card asks how many of
 * them it should leave.
 */
function SetPiece({
  item,
  setKey,
  count,
  editable,
  asking,
  onAsk,
  onRemove,
}: {
  item: CartItem;
  setKey: string;
  count: number;
  editable: boolean;
  asking: boolean;
  onAsk: (asking: boolean) => void;
  onRemove: (button: HTMLElement, units: number) => void;
}) {
  const t = useStorefront((state) => state.t);
  const choiceId = useId();
  const title = t(productTitleKey(item));
  const several = count > 1;
  const choose = (units: number) => (event: MouseEvent<HTMLElement>) =>
    onRemove(event.currentTarget, units);
  return (
    <li
      className={
        editable
          ? "cart-item cart-set-piece cart-set-piece-editable"
          : "cart-item cart-set-piece"
      }
      data-bag-block={blockName(setKey, item.id)}
      data-asking={asking || undefined}
    >
      <PieceInfo item={item} />
      {editable && (
        <>
          <button
            type="button"
            className="icon-button cart-piece-remove"
            aria-label={`${t("remove")}, ${title}`}
            aria-expanded={several ? asking : undefined}
            aria-controls={several ? choiceId : undefined}
            onClick={several ? () => onAsk(!asking) : choose(1)}
          >
            <TrashIcon />
            <CloseIcon />
          </button>
          <div
            id={choiceId}
            className="cart-piece-choice"
            role="group"
            aria-label={`${t("removeFromSets")} ${title}`}
            inert={!asking}
          >
            <div>
              <p>{t("removeFromSets")}</p>
              <button type="button" onClick={choose(1)}>
                {t("removeFromOne")}
              </button>
              <button type="button" onClick={choose(count)}>
                {t(count > 2 ? "removeFromAll" : "removeFromBoth")}
              </button>
            </div>
          </div>
        </>
      )}
    </li>
  );
}

/**
 * Pieces bought as a set, read as one: what the set is, what it saves, and
 * one control for the whole set. Changing it changes every piece together;
 * opened, each piece can also be taken out on its own.
 */
function SetGroup({ group, editable }: { group: BagSet; editable: boolean }) {
  const { t, money, cart, changeQuantities, removeItems } = useStorefront(
    (state) => ({
      t: state.t,
      money: state.money,
      cart: state.cart,
      changeQuantities: state.changeQuantities,
      removeItems: state.removeItems,
    }),
  );
  const { members, count, rate } = group;
  const label = t("setAddedLine", { count: String(members.length) });
  const total = (id: string) => cart.find((item) => item.id === id)?.qty ?? 0;
  const shift = (by: number) =>
    changeQuantities(
      members.map((member) => ({ id: member.id, qty: total(member.id) + by })),
    );
  const removeAll = (event: MouseEvent<HTMLElement>) =>
    takeOutEntry(event, () =>
      removeItems(
        members.map((member) => ({
          id: member.id,
          qty: total(member.id) - count,
        })),
        label,
      ),
    );
  const canAdd = members.every(
    (member) => total(member.id) < variantLimit(member),
  );
  // A set starts as a card file: its pieces stacked, each name showing.
  const [open, setOpen] = useState(false);
  /** The piece whose card asks how many of the sets it should leave. */
  const [asking, setAsking] = useState<string | null>(null);
  const removePiece = (
    button: HTMLElement,
    member: CartItem,
    units: number,
  ) => {
    setAsking(null);
    const bag = button.closest("dialog");
    // The card's question closes with its buttons; focus stays in the bag.
    if (button.closest(".cart-piece-choice"))
      bag?.focus({ preventScroll: true });
    const change = { id: member.id, qty: total(member.id) - units };
    const key = whereItLeaves(cart, change, group.key);
    const name = key && blockName(key, member.id);
    const leaving = [
      ...(bag?.querySelectorAll<HTMLElement>("[data-bag-block]") ?? []),
    ].find((block) => block.dataset.bagBlock === name);
    takeOut(leaving ?? null, bag, () =>
      removeItems([change], t(productTitleKey(member))),
    );
  };
  const piecesId = useId();
  return (
    <li
      className="cart-set"
      data-cart-item
      data-bag-block={group.key}
      data-collapsed={!open || undefined}
      data-sold-out={
        members.some((member) => variantLimit(member) === 0) || undefined
      }
    >
      <h3 className="cart-set-head">
        <button
          type="button"
          className="cart-set-toggle"
          aria-expanded={open}
          aria-controls={piecesId}
          onClick={() => {
            setOpen((value) => !value);
            setAsking(null);
          }}
        >
          <span>{label}</span>
          <span className="cart-set-meta">
            <Figure className="cart-set-rate" value={rate}>
              −{Math.round(rate * 100)}%
            </Figure>
            <span className="disclosure-chevron" aria-hidden="true" />
          </span>
        </button>
      </h3>
      {/* A tap on the stack opens it too; the button above is the control
          for keyboards and screen readers. */}
      <ul
        id={piecesId}
        className="cart-set-pieces"
        onClick={open ? undefined : () => setOpen(true)}
      >
        {members.map((member) => (
          <SetPiece
            key={member.id}
            item={member}
            setKey={group.key}
            count={count}
            editable={editable}
            asking={count > 1 && asking === member.id}
            onAsk={(ask) => setAsking(ask ? member.id : null)}
            onRemove={(button, units) => removePiece(button, member, units)}
          />
        ))}
      </ul>
      <div className="cart-set-foot" data-bag-block={`${group.key} foot`}>
        {editable ? (
          <div className="cart-actions">
            <Stepper
              label={label}
              value={count}
              canAdd={canAdd}
              onDecrease={() => shift(-1)}
              onIncrease={() => shift(1)}
            />
            <button
              type="button"
              className="text-button cart-remove"
              onClick={removeAll}
            >
              {t("remove")}
            </button>
          </div>
        ) : (
          <p className="cart-item-quantity">
            {t("quantity")}: {count}
          </p>
        )}
        <div className="cart-line-price">
          <s>{money(group.original)}</s>
          <Figure value={group.total}>{money(group.total)}</Figure>
        </div>
      </div>
    </li>
  );
}
/** The set discount; once it is gone, the last one, to fade out with. */
function useLastDiscount(discount: number) {
  const [last, setLast] = useState(discount);
  if (discount > 0 && discount !== last) setLast(discount);
  return discount || last;
}

/** The order's amounts; the bag pins its total separately, so it can leave it out. */
export function OrderTotals({ withTotal = true }: { withTotal?: boolean }) {
  const { t, money, pricing } = useStorefront((state) => ({
    t: state.t,
    money: state.money,
    pricing: state.pricing,
  }));
  const discount = useLastDiscount(pricing.discount);
  return (
    <div className="order-totals" aria-live="polite" aria-atomic="true">
      <div className="order-row">
        <span>{t("cartSubtotal")}</span>
        <Figure value={pricing.subtotal}>{money(pricing.subtotal)}</Figure>
      </div>
      {/* Folds in and out, so the rows above it never jump. */}
      <div
        className="order-discount-fold"
        data-open={pricing.discount > 0 || undefined}
        aria-hidden={pricing.discount === 0}
      >
        <div>
          <div className="order-row order-discount">
            <span>{t("setDiscounts")}</span>
            <Figure value={discount}>−{money(discount)}</Figure>
          </div>
        </div>
      </div>
      <div className="order-row">
        <span>{t("deliveryInpost")}</span>
        <Figure value={pricing.shipping}>{money(pricing.shipping)}</Figure>
      </div>
      {withTotal && (
        <div className="order-row cart-subtotal">
          <span>{t("totalLabel")}</span>
          <Figure as="strong" value={pricing.grandTotal}>
            {money(pricing.grandTotal)}
          </Figure>
        </div>
      )}
      <p className="field-hint">{t("vatIncluded")}</p>
    </div>
  );
}

/**
 * The pinned end of the bag: what to pay and the button to pay it. The
 * total doubles as the switch for the breakdown that unfolds above it,
 * folded on phones and short screens so the pieces keep the room, open
 * on large ones.
 * Delivery is always counted in, and a saving is named right away.
 */
function CheckoutBar({
  disabled,
  onCheckout,
}: {
  disabled: boolean;
  onCheckout: () => void;
}) {
  const { t, money, pricing } = useStorefront((state) => ({
    t: state.t,
    money: state.money,
    pricing: state.pricing,
  }));
  // Lines only render in the browser (the bag is restored there), so the
  // screen size is known when this first renders.
  const [open, setOpen] = useState(
    () =>
      typeof window !== "undefined" &&
      window.matchMedia("(min-width: 641px) and (min-height: 720px)").matches,
  );
  const breakdownId = useId();
  const discount = useLastDiscount(pricing.discount);
  return (
    <>
      <div
        id={breakdownId}
        className="cart-breakdown"
        data-open={open || undefined}
        inert={!open}
      >
        <div>
          <OrderTotals withTotal={false} />
        </div>
      </div>
      {/* The total's own line carries the switch for the breakdown above. */}
      <div className="cart-total-head">
        <span className="cart-total-label">{t("totalLabel")}</span>
        <button
          type="button"
          className="cart-breakdown-toggle"
          aria-expanded={open}
          aria-controls={breakdownId}
          onClick={() => setOpen((value) => !value)}
        >
          {t(open ? "breakdownHide" : "breakdownShow")}
          <span className="disclosure-chevron" aria-hidden="true" />
        </button>
      </div>
      <div className="cart-total-bar">
        <p className="cart-total">
          <Figure as="strong" value={pricing.grandTotal}>
            {money(pricing.grandTotal)}
          </Figure>
          <span className="cart-total-note" aria-live="polite">
            {/* One may take two lines where the other takes one. */}
            <SwapLabel
              shown={pricing.discount > 0 ? 0 : 1}
              options={[
                `${t("saveLabel")}${money(discount)}`,
                t("totalWithDelivery"),
              ]}
            />
          </span>
        </p>
        <button
          type="button"
          className="btn"
          disabled={disabled}
          onClick={onCheckout}
        >
          {t("checkoutAction")}
        </button>
      </div>
    </>
  );
}

/** Points to the one piece that unlocks the next set discount. */
function SetSuggestionNote() {
  const { t, cart, closeDialog } = useStorefront((state) => ({
    t: state.t,
    cart: state.cart,
    closeDialog: state.closeDialog,
  }));
  const suggestion = suggestSetItem(cart);
  if (!suggestion) return null;
  return (
    <p className="set-suggestion">
      <span>{t(suggestion.messageKey)}</span>
      <a href={suggestion.href} onClick={closeDialog}>
        {t("setHintAction")}
        <ArrowIcon />
      </a>
    </p>
  );
}

/**
 * "Removed: … · Undo" for six seconds after a line or a set leaves the bag.
 * It floats over the end of the list, so nothing moves as it comes and
 * goes, and is there whether the bag still holds something or not, so
 * screen readers always hear it.
 */
function RemovedNote() {
  const { t, lastRemoved, undoRemove, dismissRemoved } = useStorefront(
    (state) => ({
      t: state.t,
      lastRemoved: state.lastRemoved,
      undoRemove: state.undoRemove,
      dismissRemoved: state.dismissRemoved,
    }),
  );
  // The latest note stays in place while it fades out.
  const [note, setNote] = useState(lastRemoved);
  if (lastRemoved && lastRemoved !== note) setNote(lastRemoved);
  const stamp = lastRemoved?.stamp;
  useEffect(() => {
    if (!stamp) return;
    const timer = window.setTimeout(dismissRemoved, 6000);
    return () => window.clearTimeout(timer);
  }, [stamp, dismissRemoved]);
  return (
    <div className="cart-undo" role="status">
      {note && (
        <p
          key={note.stamp}
          data-leaving={!lastRemoved || undefined}
          inert={!lastRemoved}
        >
          <span>{t("removedLine", { name: note.label })}</span>
          <button
            type="button"
            className="text-button"
            onClick={(event) => {
              // The button leaves with the note; focus stays in the bag.
              const bag = event.currentTarget.closest("dialog");
              bag?.focus({ preventScroll: true });
              rearrange(bag, undoRemove);
            }}
          >
            {t("undoRemove")}
          </button>
        </p>
      )}
    </div>
  );
}

/* The same shots as the catalogue's category previews. */
const emptyBagPicks = [
  {
    href: "#collection/collars",
    src: "/assets/products/dscf6080.webp",
    label: "cat_collars",
  },
  {
    href: "#collection/leashes",
    src: "/assets/products/dscf5947.webp",
    label: "cat_leashes",
  },
  {
    href: "#collection/harnesses",
    src: "/assets/products/dscf6630.webp",
    label: "cat_harnesses",
  },
];

export function Cart() {
  const {
    t,
    cartCount,
    closeDialog,
    openDialog,
    cartNotice,
    cartHasStockIssue,
  } = useStorefront((state) => ({
    t: state.t,
    cartCount: state.cartCount,
    closeDialog: state.closeDialog,
    openDialog: state.openDialog,
    cartNotice: state.cartNotice,
    cartHasStockIssue: state.cartHasStockIssue,
  }));
  const empty = useRef<HTMLDivElement>(null);
  useFadeOnChange(empty, cartCount === 0);
  return (
    <Dialog
      id="cartPanel"
      className="site-panel cart-panel"
      labelledBy="cartPanelTitle"
    >
      <div className="panel-top">
        <h2 id="cartPanelTitle">
          {t("cartTitle")}{" "}
          <span className="cart-heading-count">({cartCount})</span>
        </h2>
        <CloseButton label={t("guideClose")} onClick={closeDialog} />
      </div>
      {cartCount === 0 ? (
        <div className="cart-empty" ref={empty}>
          <EmptyBagDog />
          <h3>{t("cartEmpty")}</h3>
          <p className="cart-empty-label">{t("emptyBagPick")}</p>
          <div className="cart-empty-picks">
            {emptyBagPicks.map(({ href, src, label }) => (
              <a
                key={href}
                className="cart-empty-pick"
                href={href}
                onClick={closeDialog}
              >
                <span className="cart-empty-photo">
                  <Image
                    src={src}
                    alt=""
                    fill
                    sizes="120px"
                    {...blurProps(src)}
                  />
                </span>
                <span>{t(label)}</span>
              </a>
            ))}
          </div>
          <p className="cart-empty-offer">{t("catalogSetOffer")}</p>
          <a className="btn" href="#collection" onClick={closeDialog}>
            {t("cartBrowse")}
          </a>
        </div>
      ) : (
        <div className="cart-scroll">
          {cartNotice && (
            <p className="integration-notice state-in" role="status">
              {t(cartNotice)}
            </p>
          )}
          <OrderItems editable />
          <div className="cart-summary" data-bag-block="summary">
            <SetSuggestionNote />
            <button
              type="button"
              className="text-button continue-shopping"
              onClick={closeDialog}
            >
              {t("continueShopping")}
            </button>
          </div>
        </div>
      )}
      <RemovedNote />
      {cartCount > 0 && (
        <div className="cart-footer">
          {cartHasStockIssue && (
            <p className="cart-stock-message state-in" role="status">
              {t("cartStockIssue")}
            </p>
          )}
          <CheckoutBar
            disabled={cartHasStockIssue}
            onCheckout={() => openDialog("checkoutPanel")}
          />
        </div>
      )}
    </Dialog>
  );
}
