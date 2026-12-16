import { useEffect, useState } from "react";
import { holdInstallPrompt, iosInstallHint, registerNexusWorker, takeInstallPrompt } from "@/lib/pwa";

export function InstallNexusButton({ className = "", label = "Install Nexus" }: { className?: string; label?: string }) {
  const [help, setHelp] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    registerNexusWorker();
    const onPrompt = (event: Event) => {
      holdInstallPrompt(event);
      setReady(true);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    return () => window.removeEventListener("beforeinstallprompt", onPrompt);
  }, []);

  async function install() {
    const prompt = takeInstallPrompt();
    if (prompt) {
      await prompt.prompt();
      setReady(false);
      return;
    }
    if (iosInstallHint()) {
      setHelp(true);
      return;
    }
    setHelp(true);
  }

  return (
    <>
      <button type="button" className={className} onClick={() => void install()}>
        {label}
      </button>
      {help && (
        <div className="fixed inset-0 z-[80] grid place-items-center bg-black/70 p-4" role="dialog" aria-label="Install Nexus">
          <div className="max-w-sm rounded-2xl border border-line bg-[#10141a] p-4 text-sm">
            <h2 className="mb-2 font-display text-lg">Add Nexus to this device</h2>
            <p className="text-muted">
              On iPhone or iPad, tap the Share button, then Add to Home Screen. On desktop, use the browser menu and choose Install app.
            </p>
            <button type="button" className="mt-3 rounded-lg border border-line px-3 py-2" onClick={() => setHelp(false)}>
              Close
            </button>
          </div>
        </div>
      )}
    </>
  );
}
