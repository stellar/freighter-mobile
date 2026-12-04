import { ShowcasePageView } from "components/promoBanner/ShowcasePageView";
import { SpotlightPageView } from "components/promoBanner/SpotlightPageView";
import { BannerScrollInfo } from "components/promoBanner/scrollInfo";
import { BannerActionAvailability } from "helpers/bannerActionAvailability";
import { BannerAction, BannerPage, PromoBanner } from "helpers/promoBanner";
import React from "react";

interface BannerPageViewProps {
  banner: PromoBanner;
  page: BannerPage;
  onClose: () => void;
  // `ctaId` is the id of the button or footer link that was tapped.
  onAction: (action: BannerAction, ctaId: string) => void;
  // How to offer a button or the footer link. Without it all are usable.
  getActionAvailability?: (action: BannerAction) => BannerActionAvailability;
  onScrollInfo?: (info: BannerScrollInfo) => void;
  // Time the route takes to fade in, which the entrance waits out.
  entranceDelayMs?: number;
}

/**
 * Draws a banner's expanded page with the layout its payload names. A new
 * layout is a new case here.
 */
export const BannerPageView: React.FC<BannerPageViewProps> = ({
  page,
  ...rest
}) => {
  switch (page.type) {
    case "spotlight":
      return <SpotlightPageView page={page} {...rest} />;
    case "showcase":
    default:
      return <ShowcasePageView page={page} {...rest} />;
  }
};
