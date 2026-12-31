import { createFileRoute, Link } from "@tanstack/react-router";
import { InstallNexusButton } from "@/components/install-nexus";
import { registerNexusWorker } from "@/lib/pwa";
import { useEffect } from "react";

const DOWNLOADS = "https://13thchamber-downloads-mocha.vercel.app/";
const RELEASES = "https://github.com/Mastercyril/nexus-platform/releases";
const NEXUS_ONE = RELEASES + "/download/nexus-one-v0.1.0-experimental/Nexus-One-Experimental-0.1.0-x64.exe";

export const Route = createFileRoute("/download")({ component: DownloadPage });

function DownloadPage() {
  useEffect(() => {
    registerNexusWorker();
  }, []);
  return (
    <main className="min-h-dvh bg-[#07080c] px-4 py-8 text-[#e8eef8]">
      <div className="mx-auto max-w-xl">
        <p className="text-xs tracking-[0.18em] text-[#7ee0c6]">13TH CHAMBER</p>
        <h1 className="mt-2 font-display text-4xl font-extrabold">Install Nexus</h1>
        <section id="nexus-one" aria-labelledby="one-title" className="mt-6 scroll-mt-4 rounded-2xl border border-[#7ee0c6] bg-[#10141a] p-5">
          <div className="flex flex-wrap items-center gap-3">
            <h2 id="one-title" className="text-xl font-semibold">Nexus One</h2>
            <span className="rounded-full border border-[#ffc975]/40 px-2 py-0.5 text-xs text-[#ffc975]">Experimental 0.1.0</span>
          </div>
          <p className="mt-2 text-sm leading-relaxed text-[#c5ceda]">Review arithmetic with Pi Codex and preview QPulse instructions offline. For local chat, choose a compatible GGUF model you trust. Model files are not included.</p>
          <a data-testid="download-nexus-one" href={NEXUS_ONE} className="mt-4 inline-flex min-h-11 items-center rounded-lg bg-[#7ee0c6] px-4 py-2 text-sm font-semibold text-[#07080c] hover:bg-[#a4f3df]">Download for Windows x64 (.exe)</a>
          <p className="mt-3 text-sm text-[#c5ceda]">Unsigned test build. Windows may warn you before opening it. Verify the file against the <a className="underline underline-offset-2" href={RELEASES + "/tag/nexus-one-v0.1.0-experimental"}>release checksum</a> before running it.</p>
          <details className="mt-3 text-sm text-[#c5ceda]">
            <summary className="cursor-pointer text-[#7ee0c6]">Setup, privacy and removal</summary>
            <p className="mt-2">Allow 500 MB of free space. The first launch unpacks the app for your Windows account. Reopen the same file to start it again.</p>
            <p className="mt-2">Online mode is off by default. Only a QPulse message you approve is sent to Nexus and may be processed by a fallback provider. Keep sensitive information out of requests. Check important answers independently.</p>
            <p className="mt-2">To remove this version, close it, delete the downloaded file and remove only <code className="break-all">%LOCALAPPDATA%\13thChamber\NexusOne-Experimental-0.1.0</code>.</p>
          </details>
        </section>
        <div className="mt-6 rounded-2xl border border-[#7ee0c6] bg-[#10141a] p-4">
          <h2 className="text-lg">Nexus Agent browser extension</h2>
          <p className="mt-1 text-sm text-[#8b97ab]">Chat, draw, build a site, and schedule tasks in Chrome, Edge, Brave, and Android browsers that load extensions.</p>
          <a className="mt-3 inline-block rounded-lg bg-[#7ee0c6] px-4 py-2 text-sm font-semibold text-[#07080c]" href="/downloads/nexus-agent-extension.zip" download>
            Download Nexus Agent Browser Extension (.zip)
          </a>
          <ol className="mt-4 list-decimal space-y-2 pl-5 text-sm text-[#c5ceda]">
            <li>Unzip the download. The folder must contain manifest.json.</li>
            <li>Desktop: open chrome://extensions, edge://extensions, or brave://extensions, turn on Developer mode, then Load unpacked and choose that folder.</li>
            <li>Android: in Kiwi or Mises, open Extensions and tap + from .zip. iPhone uses the app button below, then Share and Add to Home Screen.</li>
          </ol>
        </div>
        <p className="mt-3 text-sm leading-relaxed text-[#8b97ab]">
          The web app installs on this phone, tablet, or computer. Windows and Android packages are listed on the download desk when a build is published.
        </p>
        <div className="mt-6 rounded-2xl border border-[#243040] bg-[#10141a] p-4">
          <h2 className="text-lg">Web, desktop, and mobile</h2>
          <p className="mt-1 text-sm text-[#8b97ab]">One step. No store account.</p>
          <InstallNexusButton className="mt-3 rounded-lg bg-[#7ee0c6] px-4 py-2 text-sm font-semibold text-[#07080c]" />
        </div>
        <div className="mt-4 rounded-2xl border border-[#243040] bg-[#10141a] p-4 text-sm">
          <h2 className="text-lg">Windows and Android</h2>
          <p className="mt-1 text-[#8b97ab]">
            NexusAI.exe, Qttps.exe, and the Android build are published on the 13th Chamber download desk and on GitHub releases. These links open those pages.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <a className="rounded-lg border border-[#243040] px-3 py-2" href={DOWNLOADS}>
              Windows · NexusAI.exe
            </a>
            <a className="rounded-lg border border-[#243040] px-3 py-2" href={DOWNLOADS}>
              Windows · Qttps.exe
            </a>
            <a className="rounded-lg border border-[#243040] px-3 py-2" href={DOWNLOADS}>
              Android
            </a>
            <a className="rounded-lg border border-[#243040] px-3 py-2" href={RELEASES}>
              GitHub releases
            </a>
          </div>
        </div>
        <Link to="/" className="mt-6 inline-block text-sm text-[#7ee0c6]">
          Back to Nexus
        </Link>
      </div>
    </main>
  );
}
