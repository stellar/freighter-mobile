import React, { useCallback, useState } from "react";
import { Image, ImageStyle, StyleProp, View } from "react-native";
import { SvgUri } from "react-native-svg";

interface BannerRemoteImageProps {
  // Already validated: https and on an approved host.
  url: string;
  width: number;
  height: number;
  resizeMode?: "contain" | "cover";
  style?: StyleProp<ImageStyle>;
  testID?: string;
}

/** Whether a banner image is drawn as an SVG, by its URL's extension. */
export const isSvgUrl = (url: string): boolean =>
  /\.svg$/i.test(url.split(/[?#]/)[0]);

/**
 * A banner image at a fixed size. A publisher may upload an SVG or a bitmap,
 * so an `.svg` URL is drawn with react-native-svg and anything else with
 * Image. A file that fails to load leaves its space empty.
 */
export const BannerRemoteImage: React.FC<BannerRemoteImageProps> = ({
  url,
  width,
  height,
  resizeMode = "contain",
  style,
  testID,
}) => {
  const [failedUrl, setFailedUrl] = useState<string>();
  // Stable, because SvgUri fetches the file again whenever this changes.
  const handleError = useCallback(() => setFailedUrl(url), [url]);

  if (failedUrl === url) {
    return <View testID={testID} style={{ width, height }} />;
  }

  if (isSvgUrl(url)) {
    return (
      <View testID={testID} style={{ width, height }}>
        <SvgUri uri={url} width={width} height={height} onError={handleError} />
      </View>
    );
  }

  return (
    <Image
      testID={testID}
      source={{ uri: url }}
      style={[{ width, height }, style]}
      resizeMode={resizeMode}
      onError={handleError}
    />
  );
};
