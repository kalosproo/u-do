/**
 * True only in the Android app's own build (`npm run build:app`). A constant,
 * so everything behind it is left out of the website altogether.
 */
export const IN_APP = import.meta.env.MODE === "app";
