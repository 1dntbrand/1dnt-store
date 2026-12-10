"use client";

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import { StorefrontProvider, useStorefront } from "./storefront-context";
import type { Language } from "./lib/catalog";
import { Header } from "./components/header";
import { Hero } from "./components/hero";
import { Elegant } from "./components/elegant";
import { Catalog } from "./components/catalog";
import { BrandStory } from "./components/brand-story";
import { Footer } from "./components/footer";
import { Menu } from "./components/menu";
import { Cart } from "./components/cart";
import { Dialog } from "./components/dialog";
import { CloseButton } from "./components/close-button";
import { CollarGuide } from "./components/collar-guide";
import { HarnessGuide } from "./components/harness-guide";
import { LeashGuide } from "./components/leash-guide";
import { ElegantLeashGuide } from "./components/elegant-leash-guide";
import { Service } from "./components/service";
import { AddedToast } from "./components/added-toast";
import { PaidOrderNotice } from "./components/paid-order-notice";

const Checkout = dynamic(
  () => import("./components/checkout").then((module) => module.Checkout),
  { loading: CheckoutLoading },
);

function CheckoutLoading() {
  const { t, closeDialog } = useStorefront((state) => ({
    t: state.t,
    closeDialog: state.closeDialog,
  }));

  return (
    <Dialog
      id="checkoutPanel"
      labelledBy="checkoutLoadingTitle"
      className="checkout-panel"
    >
      <div className="panel-top">
        <h2 id="checkoutLoadingTitle" role="status">
          {t("checkoutLoading")}
        </h2>
        <CloseButton label={t("guideClose")} onClick={closeDialog} />
      </div>
      <div className="checkout-skeleton" aria-hidden="true">
        <span />
        <span />
        <span />
        <span />
      </div>
    </Dialog>
  );
}

/**
 * Stripe's cancel link returns to /?checkout=cancelled. The bag is restored
 * from storage; this reopens the checkout over it and cleans the address.
 */
function useCheckoutReturn(): boolean {
  const openDialog = useStorefront((state) => state.openDialog);
  const [returned, setReturned] = useState(false);
  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.get("checkout") !== "cancelled") return;
    // Replace, not push: Back must not return to the cancel address and
    // reopen the checkout again.
    url.searchParams.delete("checkout");
    window.history.replaceState(window.history.state, "", url);
    // After this render's effects: the provider's first hash sync
    // (storefront-context.tsx) closes every dialog, and it runs after the
    // effects of its children, so opening right here would be undone.
    queueMicrotask(() => {
      setReturned(true);
      openDialog("checkoutPanel");
    });
  }, [openDialog]);
  return returned;
}

function DeferredCheckout({
  returnedFromPayment,
}: {
  returnedFromPayment: boolean;
}) {
  const isOpen = useStorefront(
    (state) => state.activeDialog === "checkoutPanel",
  );
  const [hasOpened, setHasOpened] = useState(false);
  if (isOpen && !hasOpened) setHasOpened(true);
  return hasOpened ? (
    <Checkout returnedFromPayment={returnedFromPayment} />
  ) : null;
}

/** Once per page load, even when React runs effects twice in development. */
let greeted = false;

/** A hello for the curious who open the browser console. */
function useConsoleHello(text: string) {
  useEffect(() => {
    if (greeted) return;
    greeted = true;
    console.info(
      `%c1DNT%c  ${text}`,
      "font: 700 13px Arial, sans-serif; letter-spacing: -0.5px",
      "font: italic 13px Georgia, serif; color: #62684f",
    );
  }, [text]);
}

function StorefrontContent() {
  const { t } = useStorefront((state) => ({ t: state.t }));
  useConsoleHello(t("consoleHello"));
  const returnedFromPayment = useCheckoutReturn();
  return (
    <>
      <a className="skip-link" href="#main">
        {t("skipContent")}
      </a>
      <Header />
      <main id="main">
        <Hero />
        <Catalog />
        <Elegant />
        <BrandStory />
      </main>
      <Footer />
      <Menu />
      <Cart />
      <DeferredCheckout returnedFromPayment={returnedFromPayment} />
      <CollarGuide />
      <HarnessGuide />
      <LeashGuide />
      <ElegantLeashGuide />
      <Service />
      <AddedToast />
      <PaidOrderNotice />
    </>
  );
}
export function Storefront({
  language,
  titles,
}: {
  language: Language;
  titles?: Readonly<Record<Language, string>>;
}) {
  return (
    <StorefrontProvider initialLanguage={language} titles={titles}>
      <StorefrontContent />
    </StorefrontProvider>
  );
}
