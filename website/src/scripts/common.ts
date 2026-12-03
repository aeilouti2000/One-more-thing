/** Runs on every page: the header, fade-ins, the look switch, questions that open, and the download link. */
import { $, $$ } from "./dom";

const site = document.body;

/* The header turns to glass once the page has scrolled. */
const nav = $("#nv");
const onScroll = () => nav.classList.toggle("s", scrollY > 10);
addEventListener("scroll", onScroll, { passive: true });
onScroll();

/* Parts marked .rv fade in the first time they come into view. */
const reveal = new IntersectionObserver(
  (entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      entry.target.classList.add("in");
      reveal.unobserve(entry.target);
    }
  },
  { threshold: 0.12 },
);
$$(".rv").forEach((el) => reveal.observe(el));

/* Midnight or Daylight. The choice is kept on this device; without one, the device's own setting decides. */
$("#look").addEventListener("click", () => {
  const next = site.dataset.look === "day" ? "midnight" : "day";
  site.dataset.look = next;
  try {
    localStorage.setItem("look", next);
  } catch {
    /* private windows may refuse storage; the look still changes for this visit */
  }
});

/* Questions open and close. */
const toggle = (question: Element) => {
  const open = question.classList.toggle("open");
  question.querySelector("[aria-expanded]")?.setAttribute("aria-expanded", String(open));
};
document.addEventListener("click", (event) => {
  const head = (event.target as Element).closest(".q > :first-child");
  if (head?.parentElement) toggle(head.parentElement);
});
document.addEventListener("keydown", (event) => {
  if (event.key !== "Enter" && event.key !== " ") return;
  const head = (event.target as Element).closest(".q > [role=button]");
  if (!head?.parentElement) return;
  event.preventDefault();
  toggle(head.parentElement);
});

/* The download button and version text follow the API, so a new release shows without rebuilding the site. */
const links = $$<HTMLAnchorElement>("a[data-apk]");
const versions = $$("[data-version]");
if (links.length || versions.length) {
  const latest = (async () => {
    try {
      const response = await fetch(`${site.dataset.api}/app/release`);
      if (!response.ok) return null;
      const data = (await response.json()) as { latestVersion?: string | null; downloadUrl?: string | null };
      if (data.latestVersion) versions.forEach((el) => (el.textContent = data.latestVersion ?? ""));
      if (data.downloadUrl) links.forEach((a) => (a.href = data.downloadUrl ?? ""));
      return data.downloadUrl ?? null;
    } catch {
      return null;
    }
  })();
  /* If the link was not known when the page was built, a press waits for the answer instead of doing nothing. */
  for (const link of links) {
    link.addEventListener("click", async (event) => {
      if (link.getAttribute("href") !== "#") return;
      event.preventDefault();
      link.classList.add("busy");
      const url = await latest;
      link.classList.remove("busy");
      if (url) location.href = url;
      else link.classList.add("failed");
    });
  }
}
