type InstallPrompt = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };

let deferred: InstallPrompt | null = null;

export function takeInstallPrompt() {
  const prompt = deferred;
  deferred = null;
  return prompt;
}

export function holdInstallPrompt(event: Event) {
  event.preventDefault();
  deferred = event as InstallPrompt;
}

export function registerNexusWorker() {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
  const secure = location.protocol === "https:" || location.hostname === "localhost";
  if (!secure) return;
  void navigator.serviceWorker.register("/sw.js").catch(() => {});
}

export function iosInstallHint() {
  const nav = navigator as Navigator & { standalone?: boolean };
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  return ios && !nav.standalone;
}
