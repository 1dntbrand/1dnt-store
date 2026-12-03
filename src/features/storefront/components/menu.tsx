"use client";
import { useStorefront } from "../storefront-context";
import { Disclosure } from "./disclosure";
import { Dialog } from "./dialog";
import { BrandText } from "./brand-text";
import { CloseButton } from "./close-button";

export function Menu() {
  const { t, closeDialog } = useStorefront((state) => ({
    t: state.t,
    closeDialog: state.closeDialog,
  }));
  return (
    <Dialog
      id="menuPanel"
      className="site-panel left-panel"
      labelledBy="menuPanelTitle"
    >
      <div className="panel-top">
        <h2 id="menuPanelTitle">
          <span>{t("menuTitle")}</span>
        </h2>
        <CloseButton label={t("guideClose")} onClick={closeDialog} />
      </div>
      <nav className="drawer-nav" aria-label={t("menuTitle")}>
        <Disclosure
          className="menu-collections"
          contentClassName="menu-collection-links"
          summary={
            <>
              <span>{t("menuCollections")}</span>
              <span className="disclosure-chevron" aria-hidden="true" />
            </>
          }
        >
          <a onClick={closeDialog} href="#collection">
            <span>
              <BrandText>Base BioThane®</BrandText>
            </span>
          </a>
          <a onClick={closeDialog} href="#elegant">
            <span>
              <BrandText>Elegant BioThane®</BrandText>
            </span>
          </a>
        </Disclosure>
        <a onClick={closeDialog} href="#philosophy">
          <span>{t("menuAbout")}</span>
        </a>
        <a onClick={closeDialog} href="#faq">
          <span>{t("menuFAQ")}</span>
        </a>
      </nav>
      <div className="panel-signature">
        {t("heroDog")}
        <br />
        {t("heroStyle")}
        <br />
        {t("heroIdentity")}
      </div>
    </Dialog>
  );
}
