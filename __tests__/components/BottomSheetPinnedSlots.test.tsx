import { render } from "@testing-library/react-native";
import {
  PinnedSlot,
  PinnedSlotOutlet,
  createPinnedSlots,
} from "components/BottomSheetPinnedSlots";
import React from "react";
import { Text, View } from "react-native";

describe("BottomSheetPinnedSlots", () => {
  it("renders the children in place without slots", () => {
    const { getByTestId } = render(
      <View testID="content">
        <PinnedSlot name="header">
          <Text>Header</Text>
        </PinnedSlot>
      </View>,
    );

    expect(getByTestId("content")).toHaveTextContent("Header");
  });

  it("moves the children to the outlet with slots", () => {
    const slots = createPinnedSlots();
    const { getByTestId } = render(
      <>
        <View testID="pinned">
          <PinnedSlotOutlet slots={slots} name="header" />
          <PinnedSlotOutlet slots={slots} name="footer" />
        </View>
        <View testID="content">
          <PinnedSlot slots={slots} name="header">
            <Text>Header</Text>
          </PinnedSlot>
          <Text>Body</Text>
          <PinnedSlot slots={slots} name="footer">
            <Text>Footer</Text>
          </PinnedSlot>
        </View>
      </>,
    );

    expect(getByTestId("pinned")).toHaveTextContent("HeaderFooter");
    expect(getByTestId("content")).toHaveTextContent("Body");
  });

  it("keeps the new content when one slot replaces another", () => {
    const slots = createPinnedSlots();
    const renderWith = (title: string) => (
      <>
        <View testID="pinned">
          <PinnedSlotOutlet slots={slots} name="footer" />
        </View>
        {/* A new key unmounts the old slot and mounts a new one. */}
        <PinnedSlot key={title} slots={slots} name="footer">
          <Text>{title}</Text>
        </PinnedSlot>
      </>
    );
    const { getByTestId, rerender } = render(renderWith("Confirm"));

    rerender(renderWith("Cancel only"));

    expect(getByTestId("pinned")).toHaveTextContent("Cancel only");
  });

  it("follows the children as they change and empties on unmount", () => {
    const slots = createPinnedSlots();
    const renderWith = (title: string | null) => (
      <>
        <View testID="pinned">
          <PinnedSlotOutlet slots={slots} name="header" />
        </View>
        {title && (
          <PinnedSlot slots={slots} name="header">
            <Text>{title}</Text>
          </PinnedSlot>
        )}
      </>
    );
    const { getByTestId, rerender } = render(renderWith("First"));
    expect(getByTestId("pinned")).toHaveTextContent("First");

    rerender(renderWith("Second"));
    expect(getByTestId("pinned")).toHaveTextContent("Second");

    rerender(renderWith(null));
    expect(getByTestId("pinned")).toHaveTextContent("");
  });
});
