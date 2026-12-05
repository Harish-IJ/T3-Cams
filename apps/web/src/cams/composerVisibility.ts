export type ComposerVisibility = "always" | "pending-only" | "never";

export function shouldMountComposer(input: {
  visibility: ComposerVisibility;
  hasPendingApproval: boolean;
  hasPendingUserInput: boolean;
}): boolean {
  if (input.visibility === "always") {
    return true;
  }
  if (input.visibility === "never") {
    return false;
  }
  return input.hasPendingApproval || input.hasPendingUserInput;
}
