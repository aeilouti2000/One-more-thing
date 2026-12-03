/** Small helpers shared by the page scripts. */

/** The first match. Used only for elements the page always has. */
export const $ = <T extends Element = HTMLElement>(selector: string, root: ParentNode = document): T =>
  root.querySelector(selector) as T;

export const $$ = <T extends Element = HTMLElement>(selector: string, root: ParentNode = document): T[] => [
  ...root.querySelectorAll<T>(selector),
];

export const lang: "en" | "ar" = document.documentElement.lang === "ar" ? "ar" : "en";
/** Picks the text for the page's language. */
export const L = (en: string, ar: string) => (lang === "ar" ? ar : en);

export const reducedMotion = matchMedia("(prefers-reduced-motion:reduce)").matches;
/** Same width as the media query in styles/narrow.css. */
export const isNarrow = () => matchMedia("(max-width:1019px)").matches;

export const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Which animated figures are on screen right now. Their loops pause while they are not. */
export const seen = new WeakMap<Element, boolean>();
export const wait = async (el: Element, ms: number) => {
  await sleep(ms);
  while (!seen.get(el)) await sleep(300);
};

export const icon = (name: string, cls = "") => `<svg class="ic ${cls}"><use href="#${name}"/></svg>`;
export const span = (en: string, ar: string, cls = "") => `<span class="${cls}">${L(en, ar)}</span>`;
