/**
 * The Google Play copy of PIXEL (VITE_PLAY=true, see .github/workflows/android-play.yml). Play does not allow other
 * payment systems for digital items or using a service against its terms, so that build leaves out plans, tokens,
 * tips, fundraisers, "Hey Aurora" and the Deezer and Spotify song lists.
 */
export const IS_PLAY = import.meta.env.VITE_PLAY === "true";
