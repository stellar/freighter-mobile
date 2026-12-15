/** The root stack's key, which a screen closing itself targets. */
export const ROOT_STACK_KEY = "root-stack";

/**
 * A stack screen's `navigation` for screen tests: enough to navigate, set
 * the header, and close itself wherever it is in the stack.
 */
export const makeStackNavigation = () => ({
  navigate: jest.fn(),
  dispatch: jest.fn(),
  getState: () => ({ key: ROOT_STACK_KEY }),
  setOptions: jest.fn(),
});

/** The screen at `routeKey` closed itself, wherever it is in the stack. */
export const expectClosedItself = (
  navigation: { dispatch: jest.Mock },
  routeKey: string,
) =>
  expect(navigation.dispatch).toHaveBeenCalledWith(
    expect.objectContaining({
      type: "GO_BACK",
      source: routeKey,
      target: ROOT_STACK_KEY,
    }),
  );
