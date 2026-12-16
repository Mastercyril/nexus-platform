import { createFileRoute } from "@tanstack/react-router";
import { AgentDesk } from "@/components/agent-desk";

export const Route = createFileRoute("/agent")({ component: AgentPage });

function AgentPage() {
  return <AgentDesk />;
}
