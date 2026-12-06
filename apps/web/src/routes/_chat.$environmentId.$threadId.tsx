import { createFileRoute } from "@tanstack/react-router";
import { parseCamsSearch } from "../cams/camsRoute";

// The _chat layout owns ChatView so draft promotion keeps it mounted.
export const Route = createFileRoute("/_chat/$environmentId/$threadId")({
  validateSearch: parseCamsSearch,
  component: () => null,
});
