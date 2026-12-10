import { seoConfig } from "@/config/seo.config";

/** Set in src/config/seo.config.ts; an empty value hides the icon. */
export const brandLinks: { instagram: string | null } = {
  instagram: seoConfig.social.instagram || null,
};

/** FIDLOCK's own explainer of the magnetic-mechanical fastening. */
export const fidlockVideo = {
  watch: "https://www.youtube.com/watch?v=7zd1MJYeSAs",
  embed: "https://www.youtube-nocookie.com/embed/7zd1MJYeSAs?autoplay=1",
};
