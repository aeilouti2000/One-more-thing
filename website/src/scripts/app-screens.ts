/** The app's screens, drawn at the app's own size (411 x 890) inside a .scr element and scaled by CSS. */
import { $, $$, L, icon, sleep, span } from "./dom";

export const STATUS_BAR = `<span>9:41</span><svg><use href="#status"/></svg>`;
export const jd = (value: number) => "JD " + value.toFixed(3);

export const ITEMS = {
  rice: ["Rice", "أرز"],
  eggs: ["Eggs", "بيض"],
  bread: ["Bread", "خبز"],
  milk: ["Milk", "حليب"],
  coffee: ["Coffee", "قهوة"],
  tom: ["Tomatoes", "طماطم"],
  apple: ["Apples", "تفاح"],
  cheese: ["Cheese", "جبنة"],
  yog: ["Yoghurt", "لبن"],
  oil: ["Olive oil", "زيت زيتون"],
} as const satisfies Record<string, readonly [string, string]>;
export type ItemKey = keyof typeof ITEMS;

const TABS = [
  ["list", "Items", "العناصر"],
  ["time", "History", "السجل"],
  ["home", "Home", "المنزل"],
  ["settings", "Settings", "الإعدادات"],
] as const;

/** The floating bottom bar. `fab` adds the centre "+" of the Items page. */
export function tabbar(on: number, fab: boolean): string {
  const tab = (i: number) => {
    const [name, en, ar] = TABS[i]!;
    return `<a class="${i === on ? "on" : ""}">${icon(`i-${name}${i === on ? "" : "-outline"}`)}${span(en, ar)}</a>`;
  };
  return (
    `<div class="tb">${tab(0)}${tab(1)}${fab ? '<i class="gap"></i>' : ""}${tab(2)}${tab(3)}</div>` +
    (fab ? `${icon("i-chevron-up", "chv")}<div class="fab">${icon("i-add")}</div>` : "") +
    '<i class="hb"></i>'
  );
}

export interface ItemsScreen {
  rows: HTMLElement;
  add(key: ItemKey, animate?: boolean): void;
  get(key: ItemKey): HTMLElement | null;
  /** Swipes a row away as bought. */
  swipe(row: HTMLElement): Promise<void>;
  /** Types the item's name into "Add an item" and presses +. */
  type(key: ItemKey): Promise<void>;
  /** Shows the notification that drops in from the top. */
  notify(en: string, ar: string): void;
}

/** The Items page: header, "Add an item", the list and the bottom bar. */
export function itemsScreen(el: HTMLElement): ItemsScreen {
  const placeholder = L("Add an item", "أضف عنصراً");
  el.innerHTML = `<div class="top"><div class="sb">${STATUS_BAR}</div><div class="hd">
    <span class="avt"><svg class="l"><use href="#logo-l"/></svg><svg class="d"><use href="#logo-d"/></svg></span>
    <div><h5>${span("Our Home", "منزلنا")}</h5><div class="sub"><span class="cnt"></span><span class="fch">${icon("i-grid-outline")}${span("All", "الكل")}${icon("i-chevron-down")}</span></div></div>
    <span class="lst">${span("List", "قائمة")}${icon("i-chevron-down")}</span></div></div>
   <div class="bd"><div class="qa cur">${icon("i-cart-outline", "ct")}<span class="t">${placeholder}</span><b class="go">${icon("i-add")}</b></div><div class="rows"></div></div>
   ${tabbar(0, true)}<div class="hun"><svg><use href="#logo"/></svg><div></div></div>`;
  const rows = $(".rows", el);
  const counter = $(".cnt", el);
  const count = () => {
    const left = $$(".rw:not(.out)", rows).length;
    counter.innerHTML = span(`${left} still to get`, `${left} متبقٍ للشراء`);
  };
  const out = (row: HTMLElement) => {
    row.classList.add("out");
    count();
    setTimeout(() => row.remove(), 800);
  };
  return {
    rows,
    add(key, animate = true) {
      const row = document.createElement("div");
      row.className = "rw" + (animate ? " in" : "");
      row.dataset.k = key;
      row.innerHTML = `<div class="ln">${icon("m-cart-check")}${span("Buy", "شراء")}</div><div class="cd">${icon("i-reorder-three", "h")}${span(ITEMS[key][0], ITEMS[key][1], "nm")}<span class="qt">1</span></div>`;
      if (animate) {
        rows.prepend(row);
        setTimeout(() => row.classList.remove("in"), 600);
      } else rows.append(row);
      count();
    },
    get: (key) => rows.querySelector<HTMLElement>(`.rw[data-k=${key}]:not(.out)`),
    async swipe(row) {
      // As a finger does it in the app: pull, pass the point where it commits, let go.
      row.classList.add("pull");
      await sleep(380);
      row.classList.add("arm");
      await sleep(650);
      out(row);
    },
    async type(key) {
      const bar = $(".qa", el);
      const text = $(".t", bar);
      const plus = $(".go", bar);
      bar.classList.add("has");
      text.textContent = "";
      for (const letter of L(ITEMS[key][0], ITEMS[key][1])) {
        text.textContent += letter;
        await sleep(90);
      }
      await sleep(350);
      plus.classList.add("hit");
      await sleep(170);
      plus.classList.remove("hit");
      bar.classList.remove("has");
      text.textContent = placeholder;
    },
    notify(en, ar) {
      const card = $(".hun", el);
      $("div", card).innerHTML = `<b>${L("New item", "عنصر جديد")}</b><i>${L("now", "الآن")}</i><span>${L(en, ar)}</span>`;
      card.classList.add("show");
      setTimeout(() => card.classList.remove("show"), 2400);
    },
  };
}
