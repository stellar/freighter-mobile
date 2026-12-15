import { findMockSheet } from "__tests__/support/bottomSheetMock";
import { PoolFrozenBottomSheet } from "components/screens/EarnScreen/components/PoolFrozenBottomSheet";

/**
 * The frozen-pool sheet in a screen test that mocks `components/BottomSheet`
 * with `bottomSheetMock`.
 */
export const findFrozenSheet = () => findMockSheet(PoolFrozenBottomSheet);

/**
 * The frozen-pool sheet opened once, and its opening was reported through
 * analytics' `track` (mocked in jest.setup) as the extension reports it.
 */
export const expectFrozenSheetOpened = ({
  poolId,
  poolStatus,
  source,
}: {
  poolId: string;
  poolStatus: string;
  source: string;
}) => {
  const { track } = jest.requireMock("services/analytics/core");
  expect(findFrozenSheet()?.ref.present).toHaveBeenCalledTimes(1);
  expect(track).toHaveBeenCalledWith("earn.pool_frozen_info_opened", {
    protocol: "blend",
    pool_id: poolId,
    pool_status: poolStatus,
    source,
  });
};
