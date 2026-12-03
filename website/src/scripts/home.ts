/** The home page: the opening chat, the phone that stays beside the conversation, and the three-theme phone. */
import { $, $$, icon, isNarrow, reducedMotion, seen, sleep, span, wait } from "./dom";
import { ITEMS, STATUS_BAR, itemsScreen, jd, tabbar, type ItemKey } from "./app-screens";

const site = document.body;
/** Lets the headline cut the first phone's wait short, so an item lands on the list together with it. */
let poke = () => {};

/* ---- the phones beside the conversation wear the site's look: the app's dark theme in Midnight, light in Daylight ---- */
function followLook() {
  const screens = $$("#one, #shop, #his");
  const apply = () => screens.forEach((screen) => screen.classList.toggle("dk", site.dataset.look !== "day"));
  apply();
  new MutationObserver(apply).observe(site, { attributes: true, attributeFilter: ["data-look"] });
}

/* ---- the conversation: each message is crossed out as it is read, and the phone shows what replaced it ---- */
function talk() {
  const stage = $("#stage");
  const shots = $$(".shot[data-k]");
  const steps = $$(".step");
  const keyed = steps.filter((step) => step.dataset.k);
  const onScreen = new WeakMap<Element, boolean>();
  const topOf = (el: Element) => el.getBoundingClientRect().top + scrollY;
  let current = "";
  let stageTop = 96;

  function update() {
    const narrow = isNarrow();
    const read = scrollY + innerHeight * 0.66;
    const middle = scrollY + stageTop + stage.offsetHeight * 0.55;
    for (const step of steps) if (topOf(step) < read) step.classList.add("done");
    let key = "one";
    if (!narrow) for (const step of keyed) if (topOf(step) < middle) key = step.dataset.k ?? key;
    if (key !== current) {
      current = key;
      for (const shot of shots) shot.classList.toggle("on", shot.dataset.k === key);
    }
    for (const shot of shots) seen.set(shot, narrow ? !!onScreen.get(shot) : shot.dataset.k === key);
  }

  /* On a narrow screen there is no room beside the text, so each phone moves under its message. */
  function build() {
    const narrow = isNarrow();
    for (const shot of shots) {
      const home = narrow ? $(`.slot[data-k=${shot.dataset.k}]`) : stage;
      if (shot.parentNode !== home) home.append(shot);
    }
    /* The pinned phone is sized to the window's height and centred in it. */
    site.style.setProperty("--sz", Math.max(0.5, Math.min(0.7, (innerHeight - 150) / 906)).toFixed(3));
    stageTop = Math.max(92, Math.round((innerHeight - stage.offsetHeight) / 2));
    site.style.setProperty("--stt", `${stageTop}px`);
    update();
  }

  const watch = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) onScreen.set(entry.target, entry.isIntersecting);
      update();
    },
    { threshold: 0.15 },
  );
  shots.forEach((shot) => watch.observe(shot));
  addEventListener("scroll", update, { passive: true });
  addEventListener("resize", build);
  build();
}

/* ---- the headline: after the chat it drops in as a notification, then opens up ---- */
async function headline() {
  const hero = $("#top");
  const bubbles = $$(".chat .bub", hero);
  const card = $(".nt", hero);
  if (reducedMotion) {
    bubbles.forEach((bubble) => bubble.classList.add("show"));
    card.classList.add("show", "big");
    hero.classList.remove("wait");
    return;
  }
  for (const [i, pause] of [350, 600, 850].entries()) {
    await sleep(pause);
    bubbles[i]?.classList.add("show");
  }
  await sleep(950);
  card.classList.add("show");
  poke();
  await sleep(1500);
  card.classList.add("big");
  await sleep(750);
  hero.classList.remove("wait");
}

/* ---- the first phone: what she texts in the opening lines arrives on his list instead ---- */
async function firstPhone() {
  const figure = $("#vOne");
  const list = itemsScreen($("#one"));
  list.add("rice", false);
  list.add("bread", false);
  if (reducedMotion) {
    list.add("eggs", false);
    list.add("milk", false);
    return;
  }
  const say = async (key: ItemKey) => {
    list.notify(`She added ${ITEMS[key][0]}`, `هي أضافت ${ITEMS[key][1]}`);
    await sleep(380);
    list.add(key);
  };
  const pause = (ms: number) =>
    new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => resolve(false), ms);
      poke = () => {
        clearTimeout(timer);
        resolve(true);
      };
    });
  await sleep(750);
  await say("milk");
  await sleep(800);
  await say("eggs");
  const pool: ItemKey[] = ["coffee", "tom", "apple", "cheese", "yog", "oil", "milk", "rice", "eggs", "bread"];
  for (let n = 0; ; ) {
    const poked = await pause(n ? 2900 : 7000);
    while (!seen.get(figure)) await sleep(300);
    const left = $$(".rw:not(.out)", list.rows);
    const last = left.at(-1);
    if (left.length > 4 && !poked && last) {
      await list.swipe(last);
      await sleep(1200);
    }
    let key = pool[n++ % pool.length]!;
    for (let tries = 0; list.get(key) && tries < pool.length; tries++) key = pool[n++ % pool.length]!;
    if (list.get(key)) continue;
    if (!poked && n % 3 === 0) {
      await list.type(key);
      list.add(key);
    } else await say(key);
  }
}

/* ---- the shop: tap an item, confirm the price, the total adds up ---- */
async function shop() {
  const figure = $("#vShop");
  const el = $("#shop");
  const groups: [string, string, [ItemKey, number][]][] = [
    ["Super Market", "سوبرماركت", [["milk", 0.9], ["yog", 1.25]]],
    ["Other", "أخرى", [["apple", 2.8], ["cheese", 3], ["bread", 0.5], ["oil", 6.5]]],
  ];
  const total = 6;
  const row = ([key, price]: [ItemKey, number]) =>
    `<div class="tr" data-k="${key}" data-p="${price}"><i class="o">${icon("i-checkmark")}</i><span>${span(ITEMS[key][0], ITEMS[key][1], "n")}${span(`x1 · last time ${jd(price)}`, `x1 · آخر مرة ${jd(price)}`, "s")}</span></div>`;
  const build = () => {
    el.innerHTML = `<div class="top"><div class="sb">${STATUS_BAR}</div><div class="hd">
     <span class="rb">${icon("i-chevron-back", "flip")}</span><div><h5>${span("List", "قائمة")}</h5><div class="sub">${span("Tap to buy · hold for more", "اضغط للشراء · اضغط مطولاً للمزيد")}</div></div>
     <span class="rb e">${icon("i-share-outline")}</span></div></div>
    <div class="bd"><div class="pg"><b class="p1"></b><span class="p2"></span><div class="br"><u></u></div></div>
     ${groups.map(([en, ar, items]) => `<div class="shd">${span(en, ar)}<small>${items.length}</small></div>` + items.map(row).join("")).join("")}
     <div class="tst">${icon("i-checkmark-circle")}<span class="tm"></span><em>${icon("i-arrow-undo")}${span("Undo", "تراجع")}</em></div>
    </div><i class="hb"></i><div class="dim"></div>
    <div class="sht"><div class="grab"></div><div class="hh"><i>${icon("i-cash-outline")}</i><span><b>${span("Enter cost", "أدخل التكلفة")}</b><span class="sn"></span></span></div><div class="ul"></div>
     <label>${span("Cost", "التكلفة")}</label><div class="fld"><em>JD</em><span class="fv"></span></div><small class="lt"></small>
     <div class="bt"><span>${span("Skip", "تخطّي")}</span><span class="p">${span("Save", "حفظ")}</span></div></div>`;
  };
  const progress = (done: number, sum: number) => {
    $(".p1", el).innerHTML = span(`${done} of ${total} items`, `${done} من ${total}`);
    $(".p2", el).innerHTML = span(`About ${jd(sum)} so far`, `حوالي ${jd(sum)} حتى الآن`);
    $(".pg", el).classList.toggle("st", done > 0);
    $(".br u", el).style.width = `${(done / total) * 100}%`;
  };
  build();
  progress(0, 0);
  if (reducedMotion) return;
  for (;;) {
    let done = 0;
    let sum = 0;
    for (const key of ["apple", "milk", "cheese"] as const) {
      await wait(figure, 1700);
      const item = $(`.tr[data-k=${key}]`, el);
      const price = Number(item.dataset.p);
      $(".o", item).classList.add("tap");
      await sleep(280);
      item.classList.add("on");
      await sleep(350);
      $(".sn", el).innerHTML = span(ITEMS[key][0], ITEMS[key][1]);
      $(".fv", el).textContent = String(price);
      $(".lt", el).innerHTML = span(`Last time: ${jd(price)} · Nov 15`, `آخر مرة: ${jd(price)} · 15 نوفمبر`);
      $(".dim", el).classList.add("show");
      $(".sht", el).classList.add("show");
      await wait(figure, 1900);
      const save = $(".bt .p", el);
      save.classList.add("hit");
      await sleep(200);
      save.classList.remove("hit");
      $(".dim", el).classList.remove("show");
      $(".sht", el).classList.remove("show");
      await sleep(300);
      item.classList.add("gone");
      done++;
      sum += price;
      progress(done, sum);
      /* one fewer left under this item's group heading */
      let heading = item.previousElementSibling;
      while (heading && !heading.classList.contains("shd")) heading = heading.previousElementSibling;
      const left = heading?.querySelector("small");
      if (left) left.textContent = String(Number(left.textContent) - 1);
      $(".tm", el).innerHTML = span(`${ITEMS[key][0]} marked bought`, `تم شراء ${ITEMS[key][1]}`);
      $(".tst", el).classList.add("show");
      await wait(figure, 2200);
      $(".tst", el).classList.remove("show");
    }
    await wait(figure, 2200);
    build();
    progress(0, 0);
  }
}

/* ---- History: purchases, then invoices ---- */
async function history() {
  const figure = $("#vHis");
  const el = $("#his");
  const tile = (emoji: string) => `<i class="et">${emoji}</i>`;
  const bought = (emoji: string, name: [string, string], category: [string, string]) =>
    `<div class="card pc"><i class="tile">${emoji}</i><div><b>${span(...name)}</b>${span(...category, "tg")}<span class="tg k">${span("BOUGHT", "مشترى")}</span></div><i class="cb">${icon("i-cart-outline")}</i></div>`;
  const invoice = (emoji: string, name: [string, string], when: [string, string], amount: string, count: number, unpriced: number) =>
    `<div class="card rcp"><div class="r1"><i class="tile">${emoji}</i><div><b>${span(...name)}</b>${span(...when, "s13")}</div><span class="am">${amount}${icon("i-chevron-forward", "flipx")}</span></div><div class="r2">${span(`${count} items`, `${count} عناصر`, "s13")}${unpriced ? `<span class="np">${span(`${unpriced} no price`, `${unpriced} بلا سعر`)}</span>` : ""}</div></div>`;
  el.innerHTML = `<div class="top his"><div class="sb">${STATUS_BAR}</div><div class="hd">
    <span class="avt sw2">${icon("i-time-outline", "a1")}${icon("i-receipt-outline", "a2")}</span>
    <div class="swp"><div class="t1"><h5>${span("History", "السجل")}</h5><div class="sub">${span("Items already picked up", "العناصر التي تم شراؤها")}</div></div>
     <div class="t2 off"><h5>${span("Invoice", "الفاتورة")}</h5><div class="sub">${span("One invoice for each shopping trip", "فاتورة لكل رحلة تسوق")}</div></div></div></div>
    <div class="sg"><u></u><span>${icon("i-list-outline")}${span("Purchases", "المشتريات")}</span><span>${icon("i-receipt-outline")}${span("Invoices", "الفواتير")}</span></div></div>
   <div class="bd" style="padding:0">
    <div class="pn p1">
     <div class="card hc"><div class="ring"><svg viewBox="0 0 84 84"><circle cx="42" cy="42" r="36"/><circle cx="42" cy="42" r="36"/></svg><span>26%</span></div>
      <div style="flex:1;min-width:0"><div class="mn">${icon("i-chevron-back", "flipx")}${span("November", "نوفمبر")}${icon("i-chevron-forward", "flipx dis")}<span class="e">${icon("i-share-outline")}${icon("i-search")}</span></div>
       <div class="big">JD 132.090</div>${span("of JD 500.000 · 81 items", "من JD 500.000 · 81 عناصر", "s13")}</div></div>
     <div class="card cc">${span("By category", "حسب التصنيف", "s13")}
      <div class="bars"><b style="--w:59;--o:1"></b><b style="--w:22;--o:.72"></b><b style="--w:15;--o:.5"></b><b style="--w:4;--o:.34"></b></div>
      <div class="lg"><span><u style="--o:1"></u>${tile("📦")}${span("Other JD 78.790", "أخرى JD 78.790")}</span><span><u style="--o:.72"></u>${tile("🥩")}${span("Meat JD 29.700", "لحوم JD 29.700")}</span><span><u style="--o:.5"></u>${tile("🛒")}${span("Super Market JD 19.600", "سوبرماركت JD 19.600")}</span><span><u style="--o:.34"></u>${tile("🥬")}${span("Vegetables JD 4.000", "خضار JD 4.000")}</span></div></div>
     <div class="chips"><span class="on">${span("All", "الكل")}</span><span>${tile("📦")}${span("Other", "أخرى")}</span><span>${tile("🥩")}${span("Meat", "لحوم")}</span><span>${tile("🛒")}${span("Super Market", "سوبرماركت")}</span></div>
     <div class="dh">${span("TUE, NOV 24", "الثلاثاء، 24 نوفمبر")}<span>JD 6.300</span></div>
     ${bought("🥬", ["Tomatoes", "طماطم"], ["Vegetables", "خضار"])}${bought("🛒", ["Milk", "حليب"], ["Super Market", "سوبرماركت"])}${bought("🥩", ["Chicken", "دجاج"], ["Meat", "لحوم"])}
    </div>
    <div class="pn p2 off r">
     <div class="chips"><span class="on">${span("Nov", "نوفمبر")}</span><span>${span("Oct", "أكتوبر")}</span><span>${span("All lists", "كل القوائم")}${icon("i-chevron-down")}</span></div>
     <div class="card tc"><div>${span("18 trips this month", "18 رحلات هذا الشهر", "s13")}<div class="big">JD 132.090</div></div><div class="s13">${span("Average trip", "متوسط الرحلة")}<br>JD 7.338</div></div>
     ${invoice("🛒", ["Supermarket", "السوبرماركت"], ["Nov 24, 6:14 PM · List", "24 نوفمبر، 6:14 م · قائمة"], "JD 12.400", 7, 0)}
     ${invoice("🥬", ["Greengrocer", "الخضرجي"], ["Nov 19, 7:34 PM · List", "19 نوفمبر، 7:34 م · قائمة"], "JD 4.000", 6, 3)}
     ${invoice("🛒", ["Supermarket", "السوبرماركت"], ["Nov 19, 3:30 PM · List", "19 نوفمبر، 3:30 م · قائمة"], "JD 41.200", 22, 8)}
     ${invoice("🥩", ["Butcher", "الملحمة"], ["Nov 17, 1:06 PM · List", "17 نوفمبر، 1:06 م · قائمة"], "JD 9.500", 2, 0)}
     ${invoice("🛒", ["Supermarket", "السوبرماركت"], ["Nov 16, 2:15 PM · List", "16 نوفمبر، 2:15 م · قائمة"], "JD 7.350", 5, 0)}
    </div>
   </div>${tabbar(1, false)}`;
  const ring = $<SVGCircleElement>(".ring circle+circle", el);
  const full = 226.2;
  const spent = full * (1 - 0.26);
  const purchasesIcon = $<SVGElement>(".a1", el);
  const invoicesIcon = $<SVGElement>(".a2", el);
  invoicesIcon.style.opacity = "0";
  const show = (invoices: boolean) => {
    $(".sg", el).classList.toggle("two", invoices);
    $(".t1", el).classList.toggle("off", invoices);
    $(".t2", el).classList.toggle("off", !invoices);
    purchasesIcon.style.opacity = invoices ? "0" : "1";
    invoicesIcon.style.opacity = invoices ? "1" : "0";
    $(".p1", el).classList.toggle("off", invoices);
    $(".p2", el).classList.toggle("off", !invoices);
  };
  if (reducedMotion) {
    ring.style.strokeDashoffset = String(spent);
    return;
  }
  /* the budget ring fills the first time this phone is shown */
  while (!seen.get(figure)) await sleep(300);
  ring.style.strokeDashoffset = String(spent);
  for (let invoices = false; ; ) {
    await wait(figure, 4200);
    invoices = !invoices;
    show(invoices);
    if (!invoices) {
      ring.style.transition = "none";
      ring.style.strokeDashoffset = String(full);
      void ring.getBoundingClientRect();
      ring.style.transition = "";
      ring.style.strokeDashoffset = String(spent);
    }
  }
}

/* ---- same list, your own look: one phone, the three themes in bands. The list stays still and the themes roll up through it ---- */
function looks() {
  const figure = $("#vTh");
  const screens = $$(".scr", figure);
  const labels = $$(".bl span", figure);
  let lines = $$(".cuts i", figure);
  for (const screen of screens) {
    const list = itemsScreen(screen);
    (["milk", "eggs", "bread", "coffee", "tom", "cheese", "apple"] as const).forEach((key) => list.add(key, false));
    $(".qa", screen).classList.remove("cur");
  }
  /* each theme takes a new colour every time it comes round; the glass one also changes its frost */
  const hues = [[207, 150, 28], [340, 28, 262], [172, 265, 207]];
  const frost = ["frosted", "milky", "clear"];
  const turn = [0, 0, 0];
  let order = [0, 1, 2];
  let cuts: [number, number] = [33.8, 67];

  /* the cuts sit in the gaps between rows, so no row is split */
  const measure = () => {
    const first = screens[0]!;
    const rows = $$(".rw", first);
    const box = first.getBoundingClientRect();
    if (rows.length < 6 || !box.height) return;
    const gap = (i: number) =>
      (((rows[i]!.getBoundingClientRect().bottom + rows[i + 1]!.getBoundingClientRect().top) / 2 - box.top) / box.height) * 100;
    cuts = [gap(0), gap(4)];
  };
  const clip = (screen: HTMLElement, top: number, bottom: number) => {
    screen.style.clipPath = `inset(${top}% 0 ${100 - bottom}% 0)`;
  };
  const middles = () => [cuts[0] / 2, (cuts[0] + cuts[1]) / 2, (cuts[1] + 100) / 2];

  /* the resting picture: the top band's theme lies underneath, uncut; the other two are cut to their bands */
  const rest = () => {
    const [a, b, c] = order as [number, number, number];
    const at = middles();
    figure.classList.add("snap");
    screens[a]!.style.zIndex = "1";
    screens[b]!.style.zIndex = "2";
    screens[c]!.style.zIndex = "3";
    clip(screens[a]!, 0, 100);
    clip(screens[b]!, cuts[0], cuts[1]);
    clip(screens[c]!, cuts[1], 100);
    lines[0]!.style.top = `${cuts[0]}%`;
    lines[1]!.style.top = `${cuts[1]}%`;
    lines[2]!.style.top = "101%";
    order.forEach((screen, band) => {
      labels[screen]!.style.top = `${at[band]}%`;
      labels[screen]!.style.opacity = "1";
    });
    void figure.offsetWidth;
    figure.classList.remove("snap");
  };

  /* one step: everything moves up a band, and the theme that leaves at the top comes back in at the bottom */
  const roll = () => {
    measure();
    rest();
    const [a, b, c] = order as [number, number, number];
    const at = middles();
    turn[a]!++;
    screens[a]!.style.setProperty("--h", String(hues[a]![turn[a]! % 3]));
    if (a === 2) screens[2]!.dataset.frost = frost[turn[2]! % 3];
    clip(screens[b]!, 0, cuts[0]);
    clip(screens[c]!, cuts[0], cuts[1]);
    lines[0]!.style.top = "-1%";
    lines[1]!.style.top = `${cuts[0]}%`;
    lines[2]!.style.top = `${cuts[1]}%`;
    lines = [lines[1]!, lines[2]!, lines[0]!];
    labels[b]!.style.top = `${at[0]}%`;
    labels[c]!.style.top = `${at[1]}%`;
    const label = labels[a]!;
    label.style.opacity = "0";
    setTimeout(() => {
      label.style.transition = "none";
      label.style.top = `${at[2]}%`;
      void label.offsetWidth;
      label.style.transition = "";
      label.style.opacity = "1";
    }, 520);
    order = [b, c, a];
  };

  screens.forEach((screen, i) => screen.style.setProperty("--h", String(hues[i]![0])));
  screens[2]!.dataset.frost = frost[0];
  measure();
  rest();
  new IntersectionObserver((entries) => entries.forEach((entry) => seen.set(entry.target, entry.isIntersecting)), {
    threshold: 0.2,
  }).observe(figure);
  /* the screens' font may arrive after the first measure and move the rows */
  void document.fonts?.ready.then(() => {
    measure();
    rest();
  });
  if (reducedMotion) return;
  void (async () => {
    for (;;) {
      await wait(figure, 2500);
      roll();
    }
  })();
}

followLook();
talk();
void firstPhone();
void shop();
void history();
looks();
void headline();
