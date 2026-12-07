import React, { useImperativeHandle, useRef } from "react";
import { View } from "react-native";

/**
 * A stand-in for `components/BottomSheet`, for screen tests:
 *
 * ```ts
 * jest.mock("components/BottomSheet", () =>
 *   jest.requireActual("__tests__/support/bottomSheetMock"),
 * );
 * ```
 *
 * It renders each sheet's content in place, so a test can read and press it,
 * and gives each sheet's `modalRef` spies for `present` and `dismiss`. Find a
 * sheet by the component its content renders with `findMockSheet`.
 */

export interface MockSheet {
  ref: { present: jest.Mock; dismiss: jest.Mock };
  props: { customContent?: React.ReactNode };
}

const sheets: MockSheet[] = [];

const MockBottomSheet: React.FC<{
  modalRef: React.Ref<unknown>;
  customContent?: React.ReactNode;
}> = (props) => {
  const { modalRef, customContent } = props;
  const sheetRef = useRef<MockSheet | null>(null);

  // One set of spies per mounted sheet, holding its latest props, so a test
  // reads the screen's current content.
  if (!sheetRef.current) {
    sheetRef.current = {
      ref: { present: jest.fn(), dismiss: jest.fn() },
      props,
    };
    sheets.push(sheetRef.current);
  } else {
    sheetRef.current.props = props;
  }

  useImperativeHandle(modalRef, () => sheetRef.current?.ref, []);

  return <View>{customContent}</View>;
};

/** The latest mounted sheet whose content is a `type` element. */
export const findMockSheet = (type: React.ElementType) =>
  [...sheets]
    .reverse()
    .find(
      ({ props }) =>
        (props.customContent as React.ReactElement | undefined)?.type === type,
    );

/** Forgets every sheet, between tests. */
export const resetMockSheets = () => {
  sheets.length = 0;
};

export default MockBottomSheet;
