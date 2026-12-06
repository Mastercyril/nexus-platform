import { createFileRoute } from "@tanstack/react-router";
import { ForgeApp } from "@/components/forge-app";

export const Route = createFileRoute("/forge")({
  head: () => ({ meta: [{ title: "Forge · Create & understand" }] }),
  component: ForgeApp,
});
