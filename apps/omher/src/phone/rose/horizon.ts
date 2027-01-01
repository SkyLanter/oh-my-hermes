// Keep the full-resolution CSS scene visible through decoding, playback
// restrictions and video failures. Nothing here blocks opening the chat.
type DataPolicy = EventTarget & { saveData?: boolean };
const gestures = ["pointerup", "touchend", "click", "keydown"];

export function attachHorizon(host: HTMLElement, source: string, loop: string) {
  const poster = new Image();
  poster.decoding = "async";
  poster.fetchPriority = "high";
  // A tap on the composer can arrive before the poster has decoded. Start
  // synchronously on that gesture so iOS can grant inline playback. The
  // normal eligibility checks still run before any video request.
  const early = new AbortController();
  function start() {
    if (early.signal.aborted || !host.isConnected) return;
    early.abort();
    startLoop(host, source, loop);
  }
  for (const event of gestures)
    document.addEventListener(event, start, { capture: true, passive: true, signal: early.signal });
  const fallback = () => {
    early.abort();
    host.classList.add("sky-fallback");
  };
  poster.onerror = fallback;
  poster.onload = () => {
    if (poster.naturalWidth !== 1284 || poster.naturalHeight !== 2778) return fallback();
    requestAnimationFrame(start);
  };
  poster.src = source;
}

function startLoop(host: HTMLElement, poster: string, src: string) {
  const video = document.createElement("video");
  if (!video.canPlayType("video/mp4")) return;
  video.setAttribute("aria-hidden", "true");
  video.setAttribute("muted", "");
  video.setAttribute("playsinline", "");
  video.setAttribute("webkit-playsinline", "");
  video.defaultMuted = video.muted = true;
  video.playsInline = video.loop = true;
  video.disablePictureInPicture = video.disableRemotePlayback = true;
  video.tabIndex = -1;
  video.preload = "none";
  video.poster = poster;
  video.className = "horizon";
  video.style.objectFit = "cover";
  video.style.opacity = "0";
  host.classList.add("full-sky");
  host.querySelector("#sky")?.after(video);

  const dialog = host.querySelector("dialog");
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  const data = matchMedia("(prefers-reduced-data: reduce)");
  const connection = (navigator as Navigator & { connection?: DataPolicy }).connection;
  let away = false, blocked = false, failed = false, pending = false;
  let generation = 0;

  function eligible() {
    return !away && !document.hidden && !failed && host.isConnected &&
      host.classList.contains("direct") && !document.documentElement.classList.contains("light") &&
      !document.body.classList.contains("paused") && !motion.matches && !data.matches &&
      !connection?.saveData && !dialog?.open;
  }

  function reconcile() {
    if (!eligible()) {
      generation++;
      pending = false;
      video.autoplay = false;
      video.pause();
      if (motion.matches || data.matches || connection?.saveData) {
        video.style.transition = "none";
        video.style.opacity = "0";
      }
      return;
    }
    if (blocked || pending || !video.paused) return;
    const current = ++generation;
    pending = true;
    video.autoplay = true;
    video.muted = true;
    if (!video.hasAttribute("src")) video.src = src;
    video.play().catch(() => {
      // Low Power Mode and some inline playback policies require a real tap.
      // Retry only synchronously from the next gesture on the active page.
      if (current === generation && !failed) {
        blocked = true;
        video.autoplay = false;
      }
    }).finally(() => {
      if (current === generation) pending = false;
    });
  }

  function retry() {
    if (blocked && eligible()) {
      blocked = false;
      reconcile();
    }
  }

  video.addEventListener("playing", () => {
    if (!eligible()) return reconcile();
    blocked = false;
    const show = () => {
      if (!video.paused && eligible() && video.readyState >= 2) {
        video.style.transition = "opacity 180ms ease";
        video.style.opacity = "1";
      }
    };
    if (typeof video.requestVideoFrameCallback === "function") video.requestVideoFrameCallback(show);
    else requestAnimationFrame(show);
  });
  video.addEventListener("pause", () => {
    if (eligible() && video.paused) blocked = true;
  });
  video.addEventListener("error", () => {
    failed = true;
    video.style.opacity = "0";
    reconcile();
  });
  // Retry a failed network transfer once on reconnect or a fresh foreground.
  // Do not poll in the background or restart a healthy clip.
  function recover() {
    if (failed && !away && !document.hidden) {
      failed = false;
      blocked = false;
      video.removeAttribute("src");
      video.load();
    }
    reconcile();
  }
  const watch = new MutationObserver(reconcile);
  for (const el of [host, document.documentElement, document.body])
    watch.observe(el, { attributes: true, attributeFilter: ["class"] });
  if (dialog) watch.observe(dialog, { attributes: true, attributeFilter: ["open"] });
  for (const event of gestures)
    document.addEventListener(event, retry, { capture: true, passive: true });
  window.addEventListener("online", recover);
  window.addEventListener("pageshow", () => { away = false; recover(); });
  window.addEventListener("pagehide", () => { away = true; reconcile(); });
  document.addEventListener("visibilitychange", recover);
  motion.addEventListener("change", reconcile);
  data.addEventListener("change", reconcile);
  connection?.addEventListener("change", reconcile);
  reconcile();
}
