import Blockaid from "@blockaid/client";
import { renderHook } from "@testing-library/react-native";
import { MUXED_CONTRACT_ID_0 } from "__tests__/support/muxedContractFixtures";
import {
  useSendBannerContent,
  getTransactionSecurity,
  buildUnfundedContext,
} from "components/screens/SendScreen/helpers";
import { TokenTypeWithCustomToken } from "config/types";
import { SecurityLevel } from "services/blockaid/constants";
import * as blockaidHelper from "services/blockaid/helper";

// Mock dependencies
jest.mock("services/blockaid/helper");
jest.mock("hooks/useAppTranslation", () => ({
  __esModule: true,
  default: () => ({ t: (key: string) => key }),
}));

const mockAssessTransactionSecurity =
  blockaidHelper.assessTransactionSecurity as jest.MockedFunction<
    typeof blockaidHelper.assessTransactionSecurity
  >;
const mockExtractSecurityWarnings =
  blockaidHelper.extractSecurityWarnings as jest.MockedFunction<
    typeof blockaidHelper.extractSecurityWarnings
  >;
const mockIsUnfundedDestinationError =
  blockaidHelper.isUnfundedDestinationError as jest.MockedFunction<
    typeof blockaidHelper.isUnfundedDestinationError
  >;

describe("SendScreen Helpers", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe("getTransactionSecurity", () => {
    it("should return security assessment, warnings, and severity", () => {
      const mockScanResult = {} as Blockaid.StellarTransactionScanResponse;

      mockAssessTransactionSecurity.mockReturnValue({
        level: SecurityLevel.MALICIOUS,
        isMalicious: true,
        isSuspicious: false,
        isUnableToScan: false,
        details: undefined,
      });

      mockExtractSecurityWarnings.mockReturnValue([
        {
          id: "test-warning",
          description: "Test warning",
          severity: "malicious",
        },
      ]);

      const result = getTransactionSecurity(mockScanResult);

      expect(result.transactionSecurityAssessment).toEqual({
        level: SecurityLevel.MALICIOUS,
        isMalicious: true,
        isSuspicious: false,
        isUnableToScan: false,
        details: undefined,
      });

      expect(result.transactionSecurityWarnings).toHaveLength(1);
      expect(result.transactionSecuritySeverity).toBe(SecurityLevel.MALICIOUS);
    });

    it("should return empty warnings when transaction is not malicious or suspicious", () => {
      mockAssessTransactionSecurity.mockReturnValue({
        level: SecurityLevel.SAFE,
        isMalicious: false,
        isSuspicious: false,
        isUnableToScan: false,
        details: undefined,
      });

      const result = getTransactionSecurity(undefined);

      expect(result.transactionSecurityWarnings).toEqual([]);
      expect(result.transactionSecuritySeverity).toBeUndefined();
    });

    it("should return suspicious severity when transaction is suspicious but not malicious", () => {
      const mockScanResult = {} as Blockaid.StellarTransactionScanResponse;

      mockAssessTransactionSecurity.mockReturnValue({
        level: SecurityLevel.SUSPICIOUS,
        isMalicious: false,
        isSuspicious: true,
        isUnableToScan: false,
        details: undefined,
      });

      mockExtractSecurityWarnings.mockReturnValue([
        {
          id: "suspicious-warning",
          description: "Suspicious activity",
          severity: "warning",
        },
      ]);

      const result = getTransactionSecurity(mockScanResult);

      expect(result.transactionSecuritySeverity).toBe(SecurityLevel.SUSPICIOUS);
      expect(result.transactionSecurityWarnings).toHaveLength(1);
    });
  });

  describe("useSendBannerContent", () => {
    it("should return undefined when no warnings are present", () => {
      const { result } = renderHook(() =>
        useSendBannerContent({
          isMalicious: false,
          isSuspicious: false,
          isRequiredMemoMissing: false,
          onSecurityWarningPress: jest.fn(),
        }),
      );

      expect(result.current).toBeUndefined();
    });

    it("should return malicious banner content when transaction is malicious", () => {
      const onSecurityWarningPress = jest.fn();

      const { result } = renderHook(() =>
        useSendBannerContent({
          isMalicious: true,
          isSuspicious: false,
          onSecurityWarningPress,
        }),
      );

      expect(result.current).toEqual({
        text: "transactionAmountScreen.errors.malicious",
        variant: "error",
        onPress: onSecurityWarningPress,
      });
    });

    it("should return suspicious banner content when transaction is suspicious", () => {
      const onSecurityWarningPress = jest.fn();

      const { result } = renderHook(() =>
        useSendBannerContent({
          isMalicious: false,
          isSuspicious: true,
          onSecurityWarningPress,
        }),
      );

      expect(result.current).toEqual({
        text: "transactionAmountScreen.errors.suspicious",
        variant: "warning",
        onPress: onSecurityWarningPress,
      });
    });

    it("should prioritize malicious over suspicious when both are true", () => {
      const onSecurityWarningPress = jest.fn();

      const { result } = renderHook(() =>
        useSendBannerContent({
          isMalicious: true,
          isSuspicious: true,
          onSecurityWarningPress,
        }),
      );

      expect(result.current).toEqual({
        text: "transactionAmountScreen.errors.malicious",
        variant: "error",
        onPress: onSecurityWarningPress,
      });
    });

    it("should return memo missing banner content when memo is required and missing", () => {
      const onSecurityWarningPress = jest.fn();
      const onMemoMissingPress = jest.fn();

      const { result } = renderHook(() =>
        useSendBannerContent({
          isMalicious: false,
          isSuspicious: false,
          isRequiredMemoMissing: true,
          onSecurityWarningPress,
          onMemoMissingPress,
        }),
      );

      expect(result.current).toEqual({
        text: "transactionAmountScreen.errors.memoMissing",
        variant: "error",
        onPress: onMemoMissingPress,
      });
    });

    it("should prioritize malicious over memo missing", () => {
      const onSecurityWarningPress = jest.fn();
      const onMemoMissingPress = jest.fn();

      const { result } = renderHook(() =>
        useSendBannerContent({
          isMalicious: true,
          isSuspicious: false,
          isRequiredMemoMissing: true,
          onSecurityWarningPress,
          onMemoMissingPress,
        }),
      );

      expect(result.current).toEqual({
        text: "transactionAmountScreen.errors.malicious",
        variant: "error",
        onPress: onSecurityWarningPress,
      });
    });

    it("should prioritize suspicious over memo missing", () => {
      const onSecurityWarningPress = jest.fn();
      const onMemoMissingPress = jest.fn();

      const { result } = renderHook(() =>
        useSendBannerContent({
          isMalicious: false,
          isSuspicious: true,
          isRequiredMemoMissing: true,
          onSecurityWarningPress,
          onMemoMissingPress,
        }),
      );

      expect(result.current).toEqual({
        text: "transactionAmountScreen.errors.suspicious",
        variant: "warning",
        onPress: onSecurityWarningPress,
      });
    });

    it("should return undefined when memo is missing but no onMemoMissingPress is provided", () => {
      const onSecurityWarningPress = jest.fn();

      const { result } = renderHook(() =>
        useSendBannerContent({
          isMalicious: false,
          isSuspicious: false,
          isRequiredMemoMissing: true,
          onSecurityWarningPress,
        }),
      );

      expect(result.current).toBeUndefined();
    });

    it("should return suspicious banner when scanResult alone is flagged but no unfunded context", () => {
      const onSecurityWarningPress = jest.fn();

      const { result } = renderHook(() =>
        useSendBannerContent({
          isMalicious: false,
          isSuspicious: true,
          onSecurityWarningPress,
        }),
      );

      expect(result.current).toEqual({
        text: "transactionAmountScreen.errors.suspicious",
        variant: "warning",
        onPress: onSecurityWarningPress,
      });
    });

    it("should return expected-to-fail banner when explicitly flagged", () => {
      const onSecurityWarningPress = jest.fn();

      const { result } = renderHook(() =>
        useSendBannerContent({
          isMalicious: false,
          isSuspicious: false,
          isExpectedToFail: true,
          onSecurityWarningPress,
        }),
      );

      expect(result.current).toEqual({
        text: "blockaid.security.transaction.expectedToFail",
        variant: "warning",
        onPress: onSecurityWarningPress,
      });
    });

    it("should prioritize suspicious over an unfunded destination", () => {
      const onSecurityWarningPress = jest.fn();
      mockIsUnfundedDestinationError.mockReturnValue(true);

      const { result } = renderHook(() =>
        useSendBannerContent({
          isMalicious: false,
          isSuspicious: true,
          unfundedContext: {} as never,
          onSecurityWarningPress,
        }),
      );

      expect(result.current).toEqual({
        text: "transactionAmountScreen.errors.suspicious",
        variant: "warning",
        onPress: onSecurityWarningPress,
      });
    });

    it("should return normal suspicious banner when error is not unfunded destination", () => {
      const onSecurityWarningPress = jest.fn();
      mockIsUnfundedDestinationError.mockReturnValue(false);

      const { result } = renderHook(() =>
        useSendBannerContent({
          isMalicious: false,
          isSuspicious: true,
          onSecurityWarningPress,
        }),
      );

      expect(result.current).toEqual({
        text: "transactionAmountScreen.errors.suspicious",
        variant: "warning",
        onPress: onSecurityWarningPress,
      });
    });
  });

  describe("buildUnfundedContext", () => {
    it("returns undefined when no balance is selected", () => {
      expect(
        buildUnfundedContext({
          selectedBalance: undefined,
          isDestinationFunded: false,
          tokenAmount: "1",
        }),
      ).toBeUndefined();
    });

    it("returns undefined when destination funding status is unknown", () => {
      expect(
        buildUnfundedContext({
          selectedBalance: {
            tokenCode: "XLM",
            tokenType: TokenTypeWithCustomToken.NATIVE,
          },
          isDestinationFunded: null,
          tokenAmount: "1",
        }),
      ).toBeUndefined();
    });

    it("flags native XLM as classic and computes canCreateAccountWithAmount", () => {
      expect(
        buildUnfundedContext({
          selectedBalance: {
            tokenCode: "XLM",
            tokenType: TokenTypeWithCustomToken.NATIVE,
          },
          isDestinationFunded: false,
          tokenAmount: "5",
        }),
      ).toEqual({
        assetCode: "XLM",
        isNativeAsset: true,
        isDestinationFunded: false,
        canCreateAccountWithAmount: true,
        isClassicAsset: true,
        isContractDestination: false,
      });
    });

    it("reports canCreateAccountWithAmount=false for native XLM below the reserve", () => {
      expect(
        buildUnfundedContext({
          selectedBalance: {
            tokenCode: "XLM",
            tokenType: TokenTypeWithCustomToken.NATIVE,
          },
          isDestinationFunded: false,
          tokenAmount: "0.5",
        }),
      ).toEqual({
        assetCode: "XLM",
        isNativeAsset: true,
        isDestinationFunded: false,
        canCreateAccountWithAmount: false,
        isClassicAsset: true,
        isContractDestination: false,
      });
    });

    it("flags a contract (C...) recipient as a contract destination", () => {
      expect(
        buildUnfundedContext({
          selectedBalance: {
            tokenCode: "USDC",
            tokenType: TokenTypeWithCustomToken.CREDIT_ALPHANUM4,
          },
          isDestinationFunded: false,
          tokenAmount: "10",
          recipientAddress:
            "CAZXRTOKNUQ2JQQF3NCRU7GYMDJNZ2NMQN6IGN4FCT5DWPODMPVEXSND",
        }),
      ).toMatchObject({
        assetCode: "USDC",
        isClassicAsset: true,
        isContractDestination: true,
      });
    });

    it("flags a muxed contract (W...) recipient as a contract destination", () => {
      expect(
        buildUnfundedContext({
          selectedBalance: {
            tokenCode: "XLM",
            tokenType: TokenTypeWithCustomToken.NATIVE,
          },
          isDestinationFunded: false,
          tokenAmount: "0.5",
          recipientAddress: MUXED_CONTRACT_ID_0,
        }),
      ).toMatchObject({
        isClassicAsset: true,
        isContractDestination: true,
      });
    });

    it("flags a G-address recipient as a classic destination", () => {
      expect(
        buildUnfundedContext({
          selectedBalance: {
            tokenCode: "USDC",
            tokenType: TokenTypeWithCustomToken.CREDIT_ALPHANUM4,
          },
          isDestinationFunded: false,
          tokenAmount: "10",
          recipientAddress:
            "GACJYENHYW2LGHBNNGNZ4NCBGZYVTGTZM4CJLQIOQQ5IUZU3SYWOW5EK",
        }),
      ).toMatchObject({
        assetCode: "USDC",
        isClassicAsset: true,
        isContractDestination: false,
      });
    });

    it("flags classic credit_alphanum4 assets (e.g. USDC) as classic", () => {
      expect(
        buildUnfundedContext({
          selectedBalance: {
            tokenCode: "USDC",
            tokenType: TokenTypeWithCustomToken.CREDIT_ALPHANUM4,
          },
          isDestinationFunded: false,
          tokenAmount: "10",
        }),
      ).toMatchObject({
        assetCode: "USDC",
        isClassicAsset: true,
        canCreateAccountWithAmount: undefined,
      });
    });

    it("flags credit_alphanum12 assets as classic", () => {
      expect(
        buildUnfundedContext({
          selectedBalance: {
            tokenCode: "LONGCODE12",
            tokenType: TokenTypeWithCustomToken.CREDIT_ALPHANUM12,
          },
          isDestinationFunded: false,
          tokenAmount: "10",
        }),
      ).toMatchObject({ assetCode: "LONGCODE12", isClassicAsset: true });
    });

    it("flags SAC-wrapped classic assets as classic (critical for SAC transfer semantics)", () => {
      // A SAC balance keeps the classic tokenType (NATIVE / CREDIT_ALPHANUM*)
      // even though it has a contractId — the wallet normalizes this at
      // import time. SAC transfers fail to unfunded G-accounts, so the
      // warning must fire.
      expect(
        buildUnfundedContext({
          selectedBalance: {
            tokenCode: "USDC",
            tokenType: TokenTypeWithCustomToken.CREDIT_ALPHANUM4,
          },
          isDestinationFunded: false,
          tokenAmount: "10",
        }),
      ).toMatchObject({ isClassicAsset: true });
    });

    it("flags pure Soroban custom tokens as non-classic", () => {
      expect(
        buildUnfundedContext({
          selectedBalance: {
            tokenCode: "PBT",
            tokenType: TokenTypeWithCustomToken.CUSTOM_TOKEN,
          },
          isDestinationFunded: false,
          tokenAmount: "10",
        }),
      ).toMatchObject({
        assetCode: "PBT",
        isClassicAsset: false,
        canCreateAccountWithAmount: undefined,
      });
    });

    it("falls back to 'unknown' asset code when tokenCode is missing", () => {
      expect(
        buildUnfundedContext({
          selectedBalance: {
            tokenType: TokenTypeWithCustomToken.CUSTOM_TOKEN,
          },
          isDestinationFunded: false,
          tokenAmount: "1",
        }),
      ).toMatchObject({ assetCode: "unknown", isClassicAsset: false });
    });
  });

  describe("buildUnfundedContext — isNativeAsset", () => {
    it("marks only the NATIVE tokenType as native, regardless of code", () => {
      const nonNative = buildUnfundedContext({
        selectedBalance: {
          tokenCode: "XLM",
          tokenType: TokenTypeWithCustomToken.CREDIT_ALPHANUM4,
        },
        isDestinationFunded: false,
        tokenAmount: "5",
        recipientAddress:
          "GBEO62ZYAOEKVL4WMF5Q6VYTOJQUT7H2QYRDVFO5LT4W7VQPFDWVKUHO",
      });
      expect(nonNative?.isNativeAsset).toBe(false);
      expect(nonNative?.canCreateAccountWithAmount).toBeUndefined();

      const native = buildUnfundedContext({
        selectedBalance: {
          tokenCode: "XLM",
          tokenType: TokenTypeWithCustomToken.NATIVE,
        },
        isDestinationFunded: false,
        tokenAmount: "5",
        recipientAddress:
          "GBEO62ZYAOEKVL4WMF5Q6VYTOJQUT7H2QYRDVFO5LT4W7VQPFDWVKUHO",
      });
      expect(native?.isNativeAsset).toBe(true);
      expect(native?.canCreateAccountWithAmount).toBe(true);
    });
  });
});
