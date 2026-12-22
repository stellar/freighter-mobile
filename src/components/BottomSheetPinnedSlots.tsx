import React, { useLayoutEffect, useSyncExternalStore } from "react";
import { View } from "react-native";

export type PinnedSlotName = "header" | "footer";

/**
 * What a scrollable sheet's content wants pinned above and below its scroll.
 * The content fills the slots with `PinnedSlot` and the sheet draws them with
 * `PinnedSlotOutlet`, in its `scrollViewHeaderComponent` and
 * `scrollViewFooterComponent`.
 */
export interface PinnedSlots {
  set: (name: PinnedSlotName, node: React.ReactNode) => void;
  get: (name: PinnedSlotName) => React.ReactNode;
  subscribe: (listener: () => void) => () => void;
}

export const createPinnedSlots = (): PinnedSlots => {
  const nodes: Record<PinnedSlotName, React.ReactNode> = {
    header: null,
    footer: null,
  };
  const listeners = new Set<() => void>();

  return {
    set: (name, node) => {
      if (nodes[name] === node) return;
      nodes[name] = node;
      listeners.forEach((listener) => listener());
    },
    get: (name) => nodes[name],
    subscribe: (listener) => {
      listeners.add(listener);

      return () => {
        listeners.delete(listener);
      };
    },
  };
};

interface PinnedSlotProps {
  /** Without slots the children render in place. */
  slots?: PinnedSlots;
  name: PinnedSlotName;
  children: React.ReactNode;
}

/** Hands its children to the sheet to pin, or renders them in place. */
export const PinnedSlot: React.FC<PinnedSlotProps> = ({
  slots,
  name,
  children,
}) => {
  // The children are new on every render, so the slot is kept in step.
  useLayoutEffect(() => {
    slots?.set(name, children);
  });

  // Cleared in the layout phase too, so that when one slot replaces another
  // the old one empties the slot before the new one fills it.
  useLayoutEffect(() => () => slots?.set(name, null), [slots, name]);

  return slots ? null : children;
};

interface PinnedSlotOutletProps {
  slots: PinnedSlots;
  name: PinnedSlotName;
  /** The pinned area pads itself and needs an opaque background. */
  className?: string;
}

/** Draws a slot's content. Renders nothing while the slot is empty. */
export const PinnedSlotOutlet: React.FC<PinnedSlotOutletProps> = ({
  slots,
  name,
  className,
}) => {
  const node = useSyncExternalStore(slots.subscribe, () => slots.get(name));
  if (!node) return null;

  return <View className={className}>{node}</View>;
};
