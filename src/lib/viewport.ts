/**
 * The app is laid out for the phone's width and stays that way: no pinch zoom, no zooming out to a wider page.
 * The viewport meta asks for it, `touch-action` in styles.css blocks pinch and double-tap zoom, and iPhone Safari,
 * which ignores `user-scalable=no`, gets its pinch gestures cancelled here. Returns the cleanup for useEffect.
 */
export function lockZoom() {
  if (typeof document === "undefined") return;
  const stop = (event: Event) => event.preventDefault();
  // iOS fires gesture* events for two-finger pinches (WebKit only).
  const gestures = ["gesturestart", "gesturechange", "gestureend"];
  gestures.forEach((name) => document.addEventListener(name, stop, { passive: false }));
  // A two-finger touch moving on the page is a pinch; one-finger scrolling is untouched.
  const pinch = (event: TouchEvent) => {
    if (event.touches.length > 1) event.preventDefault();
  };
  document.addEventListener("touchmove", pinch, { passive: false });
  return () => {
    gestures.forEach((name) => document.removeEventListener(name, stop));
    document.removeEventListener("touchmove", pinch);
  };
}
