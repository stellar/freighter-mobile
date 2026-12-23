import { act, render, screen } from "@testing-library/react-native";
import { BannerRemoteImage } from "components/promoBanner/BannerRemoteImage";
import React from "react";
import { Image } from "react-native";

const mockSvgUri = jest.fn();

jest.mock("react-native-svg", () => ({
  ...jest.requireActual("react-native-svg"),
  SvgUri: (props: Record<string, unknown>) => {
    mockSvgUri(props);
    return null;
  },
}));

const PNG = "https://banners.example.org/ethena/coins.png";
const SVG = "https://banners.example.org/ethena/usde.svg";

const lastSvgProps = () =>
  mockSvgUri.mock.calls[mockSvgUri.mock.calls.length - 1][0] as {
    uri: string;
    onError: () => void;
  };

describe("BannerRemoteImage", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("draws a bitmap with Image", () => {
    render(<BannerRemoteImage url={PNG} width={40} height={40} testID="art" />);

    expect(screen.UNSAFE_getByType(Image).props.source).toEqual({ uri: PNG });
    expect(mockSvgUri).not.toHaveBeenCalled();
  });

  it("draws an svg with SvgUri, with or without a query string", () => {
    const { rerender } = render(
      <BannerRemoteImage url={SVG} width={40} height={40} testID="art" />,
    );
    expect(lastSvgProps().uri).toBe(SVG);

    rerender(
      <BannerRemoteImage
        url={`${SVG}?v=2`}
        width={40}
        height={40}
        testID="art"
      />,
    );
    expect(lastSvgProps().uri).toBe(`${SVG}?v=2`);
    expect(screen.UNSAFE_queryByType(Image)).toBeNull();
  });

  it("gives SvgUri the same error handler on every draw", () => {
    // SvgUri fetches the file again when the handler changes.
    const { rerender } = render(
      <BannerRemoteImage url={SVG} width={40} height={40} testID="art" />,
    );
    const first = lastSvgProps().onError;

    rerender(
      <BannerRemoteImage url={SVG} width={40} height={40} testID="art" />,
    );

    expect(mockSvgUri).toHaveBeenCalledTimes(2);
    expect(lastSvgProps().onError).toBe(first);
  });

  it("leaves the space empty when an svg fails to load", () => {
    render(<BannerRemoteImage url={SVG} width={40} height={30} testID="art" />);

    act(() => lastSvgProps().onError());

    const box = screen.getByTestId("art");
    expect(box.props.style).toEqual({ width: 40, height: 30 });
    expect(box.props.children).toBeUndefined();
  });

  it("leaves the space empty when a bitmap fails to load", () => {
    render(<BannerRemoteImage url={PNG} width={40} height={30} testID="art" />);

    act(() => screen.UNSAFE_getByType(Image).props.onError());

    expect(screen.UNSAFE_queryByType(Image)).toBeNull();
    expect(screen.getByTestId("art").props.style).toEqual({
      width: 40,
      height: 30,
    });
  });
});
