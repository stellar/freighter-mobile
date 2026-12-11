import { withSystemPrompt } from "helpers/privacyShield";
import { NativeModules } from "react-native";

describe("withSystemPrompt", () => {
  const setNativeModule = (module: unknown) => {
    (NativeModules as Record<string, unknown>).PrivacyShield = module;
  };

  afterEach(() => {
    setNativeModule(undefined);
  });

  it("flags the prompt as active before it runs and clears it after", async () => {
    const calls: string[] = [];
    setNativeModule({
      setSystemPromptActive: jest.fn((active: boolean) => {
        calls.push(`native:${active}`);
        return Promise.resolve();
      }),
    });

    const result = await withSystemPrompt(() => {
      calls.push("prompt");
      return Promise.resolve("ok");
    });

    expect(result).toBe("ok");
    expect(calls).toEqual(["native:true", "prompt", "native:false"]);
  });

  it("does not resolve until the native flag is cleared", async () => {
    let finishClear: () => void = () => {};
    setNativeModule({
      setSystemPromptActive: jest.fn((active: boolean) =>
        active
          ? Promise.resolve()
          : new Promise<void>((resolve) => {
              finishClear = resolve;
            }),
      ),
    });

    let settled = false;
    const pending = withSystemPrompt(() => Promise.resolve("ok")).then(() => {
      settled = true;
    });

    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
    expect(settled).toBe(false);

    finishClear();
    await pending;
    expect(settled).toBe(true);
  });

  it("clears the flag when the prompt throws", async () => {
    const setSystemPromptActive = jest.fn().mockResolvedValue(undefined);
    setNativeModule({ setSystemPromptActive });

    await expect(
      withSystemPrompt(() => Promise.reject(new Error("cancelled"))),
    ).rejects.toThrow("cancelled");

    expect(setSystemPromptActive).toHaveBeenLastCalledWith(false);
  });

  it("still runs the prompt when the native call fails", async () => {
    setNativeModule({
      setSystemPromptActive: jest.fn().mockRejectedValue(new Error("x")),
    });

    await expect(withSystemPrompt(() => Promise.resolve(1))).resolves.toBe(1);
  });

  it("runs the prompt when the native module is missing", async () => {
    await expect(withSystemPrompt(() => Promise.resolve(1))).resolves.toBe(1);
  });
});
