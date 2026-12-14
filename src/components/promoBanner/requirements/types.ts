import { BannerRequirement } from "helpers/promoBanner";
import React from "react";

/**
 * What a resolver does once its step is ready. The gate closes the prompt
 * first and then calls `go`.
 */
export interface RequirementNextMove {
  /**
   * True when `go` hands the user to another part of the app and the
   * request ends there, with its action dropped. False when `go` opens the
   * resolver's own step, which then reports how it ended.
   */
  leavesFlow: boolean;
  go: () => void;
}

export interface RequirementResolverHandle {
  /**
   * Gets the step ready, for example by scanning what is about to be
   * added, and says what comes next. The prompt's button shows a spinner
   * until this settles.
   */
  prepare: () => Promise<RequirementNextMove>;
}

export interface RequirementResolverProps<R extends BannerRequirement> {
  /** The requirement in hand. Null while there is none of this kind. */
  requirement: R | null;
  /** The user confirmed the step. Its outcome is still to come. */
  onApproved: () => void;
  /** The step succeeded, and the account now has what was required. */
  onResolved: () => void;
  /** The user left the step without confirming it. */
  onCancelled: () => void;
}

/**
 * What one kind of requirement draws. Its rules are in
 * helpers/bannerRequirements.
 */
export interface RequirementViews<R extends BannerRequirement> {
  /**
   * A line the app adds after the payload's prompt body: facts about the
   * app's own step, which a payload neither states nor links to. It is
   * drawn inside the body's Text.
   */
  PromptNote?: React.ComponentType<{ requirement: R }>;
  /**
   * The app's own step that puts the requirement right, with whatever
   * sheets it needs. The payload only names what is needed: the step
   * builds, shows and signs whatever that takes. It stays mounted, so its
   * sheets can open at once.
   */
  Resolver: React.ForwardRefExoticComponent<
    RequirementResolverProps<R> & React.RefAttributes<RequirementResolverHandle>
  >;
}
