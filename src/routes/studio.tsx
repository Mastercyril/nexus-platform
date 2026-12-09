import { createFileRoute } from "@tanstack/react-router";
import ChamberStudio from "@/studio/ChamberStudio";

export const Route = createFileRoute("/studio")({
  component: StudioPage,
});

function StudioPage() {
  return <ChamberStudio />;
}
