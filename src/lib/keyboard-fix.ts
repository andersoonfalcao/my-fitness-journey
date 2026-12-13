/**
 * iPhone keyboard bug: after the keyboard closes, WebKit can keep the page laid out for the shorter screen
 * (innerHeight, visualViewport.height and 100dvh all stay short, WebKit bug 297779, iOS 17–26 home-screen apps),
 * so everything fixed to the bottom, the tab bar included, floats where the top of the keyboard was until the app
 * is closed. Hiding and showing an element that is 100dvh tall, with a reflow in between, makes WebKit measure the
 * screen again. Done after a field loses focus, when the app comes back, and on scroll while the page is still short.
 * Another variant (iOS 26) leaves visualViewport.offsetTop above 0: --tabbar-drop moves the bar down by that gap.
 * Never while a field has focus, so the keyboard still covers the bar as usual. Returns the cleanup for useEffect.
 */
export function watchKeyboard() {
  if (typeof window === "undefined") return;
  const root = document.documentElement;
  const vv = window.visualViewport;

  // Invisible, outside the page flow: changes nothing where the bug doesn't happen.
  const probe = document.createElement("div");
  probe.setAttribute("aria-hidden", "true");
  probe.style.cssText =
    "position:fixed;top:0;left:0;width:1px;height:100dvh;visibility:hidden;pointer-events:none;z-index:-1";
  document.body.appendChild(probe);

  // Tallest height seen for each width (a rotation changes both), so a stuck short screen can be noticed.
  const tallest = new Map<number, number>();
  const note = () => {
    if (typing()) return;
    const w = window.innerWidth;
    tallest.set(
      w,
      Math.max(tallest.get(w) ?? 0, window.innerHeight, vv ? Math.round(vv.height) : 0),
    );
  };
  // Only the home-screen app: in Safari the toolbars change innerHeight on their own while scrolling.
  const app =
    (navigator as Navigator & { standalone?: boolean }).standalone === true ||
    window.matchMedia?.("(display-mode: standalone)").matches;
  const short = () => app && (tallest.get(window.innerWidth) ?? 0) - window.innerHeight > 4;

  const typing = () => {
    const el = document.activeElement;
    return (
      el instanceof HTMLElement && el.matches("input, textarea, select, [contenteditable='true']")
    );
  };

  const place = () => {
    const gap = vv && !typing() ? Math.round(vv.offsetTop + vv.height - window.innerHeight) : 0;
    root.style.setProperty("--tabbar-drop", `${gap > 1 ? gap : 0}px`);
  };

  const remeasure = (whole: boolean) => {
    if (typing()) return;
    const x = window.scrollX;
    const y = window.scrollY;
    probe.style.display = "none";
    void probe.offsetHeight;
    probe.style.display = "";
    void probe.offsetHeight;
    // Still short: do the same with the whole page, which WebKit always lays out again.
    if (whole && short()) {
      const body = document.body;
      const display = body.style.display;
      body.style.display = "none";
      void body.offsetHeight;
      body.style.display = display;
      void body.offsetHeight;
    }
    window.scrollTo(x, y);
    note();
    place();
  };

  const timers: number[] = [];
  // The keyboard takes a moment to slide away: try again while it does.
  const onFocusOut = () =>
    [150, 600, 1200].forEach((ms) =>
      timers.push(window.setTimeout(() => remeasure(ms === 600), ms)),
    );
  const onVisible = () => {
    if (document.visibilityState === "visible")
      timers.push(window.setTimeout(() => remeasure(true), 150));
  };
  // While scrolling a page that is still short: the light re-measure only, at most every 2 s (no flicker).
  let last = 0;
  const onScroll = () => {
    place();
    if (typing() || !short() || Date.now() - last < 2000) return;
    last = Date.now();
    remeasure(false);
  };
  const onResize = () => {
    note();
    place();
  };

  note();
  place();
  document.addEventListener("focusout", onFocusOut);
  document.addEventListener("focusin", place);
  document.addEventListener("visibilitychange", onVisible);
  window.addEventListener("resize", onResize);
  window.addEventListener("scroll", onScroll, { passive: true });
  vv?.addEventListener("resize", onResize);
  vv?.addEventListener("scroll", place);
  return () => {
    timers.forEach(clearTimeout);
    document.removeEventListener("focusout", onFocusOut);
    document.removeEventListener("focusin", place);
    document.removeEventListener("visibilitychange", onVisible);
    window.removeEventListener("resize", onResize);
    window.removeEventListener("scroll", onScroll);
    vv?.removeEventListener("resize", onResize);
    vv?.removeEventListener("scroll", place);
    probe.remove();
    root.style.removeProperty("--tabbar-drop");
  };
}
