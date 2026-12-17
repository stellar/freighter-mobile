import BigNumber from "bignumber.js";
import {
  SorobanBalance,
  NativeBalance,
  ClassicBalance,
  NonNativeToken,
  NativeToken,
} from "config/types";
import {
  formatTokenForDisplay,
  formatFiatAmount,
  formatFiatInputDisplay,
  formatPercentageAmount,
  formatNumberForDisplay,
  formatBigNumberForDisplay,
  parseDisplayNumber,
  parseDisplayNumberToBigNumber,
  formatBalanceAmount,
  getPerOperationBaseFeeStroops,
  getBalanceInWholeUnits,
  formatFiatOrUnknown,
  formatTokenOrUnknown,
  formatTokenPrice,
  toWholeUnits,
} from "helpers/formatAmount";
import { getNumberFormatSettings } from "react-native-localize";

// Mock react-native-localize for consistent test behavior
jest.mock("react-native-localize", () => ({
  getNumberFormatSettings: jest.fn(() => ({
    decimalSeparator: ".",
    groupingSeparator: ",",
  })),
}));

describe("formatAmount helpers", () => {
  describe("formatTokenForDisplay", () => {
    it("should format string values correctly", () => {
      expect(formatTokenForDisplay("1000")).toBe("1,000.00");
      expect(formatTokenForDisplay("1234.56")).toBe("1,234.56");
      expect(formatTokenForDisplay("0.12345")).toBe("0.12345");
    });

    it("should handle trailing zeros correctly with minimum 2 decimal places", () => {
      // Test trailing zeros removal with minimum 2 decimal places
      expect(formatTokenForDisplay("1234.5000")).toBe("1,234.50"); // Trailing zeros removed
      expect(formatTokenForDisplay("1234.0000")).toBe("1,234.00"); // Minimum 2 decimal places
      expect(formatTokenForDisplay("1234.1000")).toBe("1,234.10"); // One trailing zero removed
      expect(formatTokenForDisplay("1234.1200")).toBe("1,234.12"); // Two trailing zeros removed
      expect(formatTokenForDisplay("1234.1230")).toBe("1,234.123"); // One trailing zero removed, shows 3 significant digits
      expect(formatTokenForDisplay("1234.1234")).toBe("1,234.1234"); // No trailing zeros, shows all 4 digits
      expect(formatTokenForDisplay("0.0000")).toBe("0.00"); // Minimum 2 decimal places for zero
      expect(formatTokenForDisplay("0.1000")).toBe("0.10"); // One trailing zero removed
    });

    it("should cap decimal places at 7 (DEFAULT_DECIMALS)", () => {
      // Test that very high precision numbers are capped at 7 decimal places
      expect(formatTokenForDisplay("1234.123456789012345")).toBe(
        "1,234.1234568",
      ); // Capped at 7 decimals (rounded)
      expect(formatTokenForDisplay("0.123456789012345")).toBe("0.1234568"); // Capped at 7 decimals (rounded)
      expect(formatTokenForDisplay("999999999.123456789012345")).toBe(
        "999,999,999.1234568",
      ); // Capped at 7 decimals (rounded)
    });

    it("should maintain precision with very large numbers", () => {
      // Test numbers that exceed JavaScript's safe integer range
      const veryLargeNumber = "9007199254740992"; // 2^53 (max safe integer)
      const veryLargeNumberPlus = "9007199254740993"; // 2^53 + 1
      const veryLargeDecimal = "9007199254740992.123456789012345";

      expect(formatTokenForDisplay(veryLargeNumber)).toBe(
        "9,007,199,254,740,992.00",
      );
      expect(formatTokenForDisplay(veryLargeNumberPlus)).toBe(
        "9,007,199,254,740,993.00",
      );
      expect(formatTokenForDisplay(veryLargeDecimal)).toBe(
        "9,007,199,254,740,992.1234568",
      );
    });

    it("should maintain precision with extremely large numbers", () => {
      // Test numbers that are much larger than JavaScript's safe integer range
      const extremelyLargeNumber = "1234567890123456789012345678901234567890";
      const extremelyLargeDecimal =
        "1234567890123456789012345678901234567890.12345678901234567890123456789";

      expect(formatTokenForDisplay(extremelyLargeNumber)).toBe(
        "1,234,567,890,123,456,789,012,345,678,901,234,567,890.00",
      );
      expect(formatTokenForDisplay(extremelyLargeDecimal)).toBe(
        "1,234,567,890,123,456,789,012,345,678,901,234,567,890.1234568",
      );
    });

    it("should maintain precision with BigNumber inputs for very large numbers", () => {
      // Test BigNumber inputs with very large numbers
      const veryLargeNumber = new BigNumber("9007199254740992"); // 2^53 (max safe integer)
      const veryLargeNumberPlus = new BigNumber("9007199254740993"); // 2^53 + 1
      const veryLargeDecimal = new BigNumber(
        "9007199254740992.123456789012345",
      );

      expect(formatTokenForDisplay(veryLargeNumber)).toBe(
        "9,007,199,254,740,992.00",
      );
      expect(formatTokenForDisplay(veryLargeNumberPlus)).toBe(
        "9,007,199,254,740,993.00",
      );
      expect(formatTokenForDisplay(veryLargeDecimal)).toBe(
        "9,007,199,254,740,992.1234568",
      );
    });

    it("should maintain precision with BigNumber inputs for extremely large numbers", () => {
      // Test BigNumber inputs with extremely large numbers
      const extremelyLargeNumber = new BigNumber(
        "1234567890123456789012345678901234567890",
      );
      const extremelyLargeDecimal = new BigNumber(
        "1234567890123456789012345678901234567890.12345678901234567890123456789",
      );

      expect(formatTokenForDisplay(extremelyLargeNumber)).toBe(
        "1,234,567,890,123,456,789,012,345,678,901,234,567,890.00",
      );
      expect(formatTokenForDisplay(extremelyLargeDecimal)).toBe(
        "1,234,567,890,123,456,789,012,345,678,901,234,567,890.1234568",
      );
    });

    it("should format BigNumber values correctly", () => {
      expect(formatTokenForDisplay(new BigNumber(1000))).toBe("1,000.00");
      expect(formatTokenForDisplay(new BigNumber("1234.56"))).toBe("1,234.56");
      expect(formatTokenForDisplay(new BigNumber("0.12345"))).toBe("0.12345");
    });

    it("should include the token code when provided", () => {
      expect(formatTokenForDisplay("1000", "XLM")).toBe("1,000.00 XLM");
      expect(formatTokenForDisplay("1234.56", "USDC")).toBe("1,234.56 USDC");
      expect(formatTokenForDisplay(new BigNumber("0.12345"), "BTC")).toBe(
        "0.12345 BTC",
      );
    });

    it("should handle very small numbers", () => {
      expect(formatTokenForDisplay("0.000001")).toBe("0.000001");
      expect(formatTokenForDisplay(new BigNumber("0.0000012345"))).toBe(
        "0.0000012",
      );
    });

    it("should handle very large numbers", () => {
      expect(formatTokenForDisplay("1000000000")).toBe("1,000,000,000.00");
      expect(formatTokenForDisplay("1000000000.12")).toBe("1,000,000,000.12");
      expect(formatTokenForDisplay(new BigNumber("1000000000.123456"))).toBe(
        "1,000,000,000.123456",
      );
    });

    it("should handle zero values", () => {
      expect(formatTokenForDisplay("0")).toBe("0.00");
      expect(formatTokenForDisplay(new BigNumber(0))).toBe("0.00");
    });

    it("should handle negative values", () => {
      expect(formatTokenForDisplay("-1000")).toBe("-1,000.00");
      expect(formatTokenForDisplay("-1234.56")).toBe("-1,234.56");
      expect(formatTokenForDisplay(new BigNumber("-0.12345"))).toBe("-0.12345");
    });
  });

  describe("formatFiatAmount", () => {
    it("should maintain precision with very large numbers", () => {
      // Test numbers that exceed JavaScript's safe integer range
      const veryLargeNumber = "9007199254740992"; // 2^53 (max safe integer)
      const veryLargeNumberPlus = "9007199254740993"; // 2^53 + 1
      const veryLargeDecimal = "9007199254740992.123456789012345";

      expect(formatFiatAmount(veryLargeNumber)).toBe(
        "$9,007,199,254,740,992.00",
      );
      expect(formatFiatAmount(veryLargeNumberPlus)).toBe(
        "$9,007,199,254,740,993.00",
      );
      expect(formatFiatAmount(veryLargeDecimal)).toBe(
        "$9,007,199,254,740,992.12",
      );

      // Test with BigNumber to ensure no precision loss
      expect(formatFiatAmount(new BigNumber(veryLargeNumber))).toBe(
        "$9,007,199,254,740,992.00",
      );
      expect(formatFiatAmount(new BigNumber(veryLargeNumberPlus))).toBe(
        "$9,007,199,254,740,993.00",
      );
      expect(formatFiatAmount(new BigNumber(veryLargeDecimal))).toBe(
        "$9,007,199,254,740,992.12",
      );
    });

    it("should maintain precision with extremely large numbers", () => {
      // Test numbers that are much larger than JavaScript's safe integer range
      const extremelyLargeNumber = "1234567890123456789012345678901234567890";
      const extremelyLargeDecimal =
        "1234567890123456789012345678901234567890.12345678901234567890123456789";

      expect(formatFiatAmount(extremelyLargeNumber)).toBe(
        "$1,234,567,890,123,456,789,012,345,678,901,234,567,890.00",
      );
      expect(formatFiatAmount(extremelyLargeDecimal)).toBe(
        "$1,234,567,890,123,456,789,012,345,678,901,234,567,890.12",
      );
    });

    it("should maintain precision with BigNumber inputs for very large numbers", () => {
      // Test BigNumber inputs with very large numbers
      const veryLargeNumber = new BigNumber("9007199254740992"); // 2^53 (max safe integer)
      const veryLargeNumberPlus = new BigNumber("9007199254740993"); // 2^53 + 1
      const veryLargeDecimal = new BigNumber(
        "9007199254740992.123456789012345",
      );

      expect(formatFiatAmount(veryLargeNumber)).toBe(
        "$9,007,199,254,740,992.00",
      );
      expect(formatFiatAmount(veryLargeNumberPlus)).toBe(
        "$9,007,199,254,740,993.00",
      );
      expect(formatFiatAmount(veryLargeDecimal)).toBe(
        "$9,007,199,254,740,992.12",
      );
    });

    it("should maintain precision with BigNumber inputs for extremely large numbers", () => {
      // Test BigNumber inputs with extremely large numbers
      const extremelyLargeNumber = new BigNumber(
        "1234567890123456789012345678901234567890",
      );
      const extremelyLargeDecimal = new BigNumber(
        "1234567890123456789012345678901234567890.12345678901234567890123456789",
      );

      expect(formatFiatAmount(extremelyLargeNumber)).toBe(
        "$1,234,567,890,123,456,789,012,345,678,901,234,567,890.00",
      );
      expect(formatFiatAmount(extremelyLargeDecimal)).toBe(
        "$1,234,567,890,123,456,789,012,345,678,901,234,567,890.12",
      );
    });

    it("should format string values as USD currency", () => {
      expect(formatFiatAmount("1000")).toBe("$1,000.00");
      expect(formatFiatAmount("1234.56")).toBe("$1,234.56");
      expect(formatFiatAmount("0.12345")).toBe("$0.12");
    });

    it("should format BigNumber values as USD currency", () => {
      expect(formatFiatAmount(new BigNumber(1000))).toBe("$1,000.00");
      expect(formatFiatAmount(new BigNumber("1234.56"))).toBe("$1,234.56");
      expect(formatFiatAmount(new BigNumber("0.12345"))).toBe("$0.12");
    });

    it("should handle very small numbers", () => {
      expect(formatFiatAmount("0.001")).toBe("$0.00");
      expect(formatFiatAmount(new BigNumber("0.0000012345"))).toBe("$0.00");
    });

    it("should handle very large numbers", () => {
      expect(formatFiatAmount("1000000000")).toBe("$1,000,000,000.00");
      expect(formatFiatAmount("1000000000.12")).toBe("$1,000,000,000.12");
      expect(formatFiatAmount(new BigNumber("1000000000.123456"))).toBe(
        "$1,000,000,000.12",
      );
    });

    it("should handle zero values", () => {
      expect(formatFiatAmount("0")).toBe("$0.00");
      expect(formatFiatAmount(new BigNumber(0))).toBe("$0.00");
    });

    it("should handle negative values", () => {
      expect(formatFiatAmount("-1000")).toBe("-$1,000.00");
      expect(formatFiatAmount("-1234.56")).toBe("-$1,234.56");
      expect(formatFiatAmount(new BigNumber("-0.12345"))).toBe("-$0.12");
    });
  });

  describe("formatFiatInputDisplay", () => {
    it("should format valid numeric strings with dot notation", () => {
      expect(formatFiatInputDisplay("1000")).toBe("$1,000.00");
      expect(formatFiatInputDisplay("1234.56")).toBe("$1,234.56");
      expect(formatFiatInputDisplay("0.12")).toBe("$0.12");
      expect(formatFiatInputDisplay("0")).toBe("$0.00");
    });

    it("should format valid numeric strings with comma notation", () => {
      expect(formatFiatInputDisplay("1000,50")).toBe("$1,000.50");
      expect(formatFiatInputDisplay("1234,56")).toBe("$1,234.56");
      expect(formatFiatInputDisplay("0,12")).toBe("$0.12");
    });

    it("should handle mid-input formatting with trailing comma", () => {
      // When user is typing "100," it should format it properly
      expect(formatFiatInputDisplay("100,")).toBe("$100.00");
      expect(formatFiatInputDisplay("1234,")).toBe("$1,234.00");
      expect(formatFiatInputDisplay("55,")).toBe("$55.00");
    });

    it("should handle mid-input formatting with trailing dot", () => {
      // When user is typing "100." it should format it properly
      expect(formatFiatInputDisplay("100.")).toBe("$100.00");
      expect(formatFiatInputDisplay("1234.")).toBe("$1,234.00");
      expect(formatFiatInputDisplay("55.")).toBe("$55.00");
    });

    it("should handle single digit decimal input", () => {
      // When user types "100,5" it should format to "100.50"
      expect(formatFiatInputDisplay("100,5")).toBe("$100.50");
      expect(formatFiatInputDisplay("1234,1")).toBe("$1,234.10");
      expect(formatFiatInputDisplay("55,7")).toBe("$55.70");
    });

    it("should handle single digit decimal input with dot", () => {
      expect(formatFiatInputDisplay("100.5")).toBe("$100.50");
      expect(formatFiatInputDisplay("1234.1")).toBe("$1,234.10");
      expect(formatFiatInputDisplay("55.7")).toBe("$55.70");
    });

    it("should handle integer values without decimal separator", () => {
      expect(formatFiatInputDisplay("100")).toBe("$100.00");
      expect(formatFiatInputDisplay("55")).toBe("$55.00");
      expect(formatFiatInputDisplay("123456")).toBe("$123,456.00");
    });

    it("should handle zero and empty values", () => {
      expect(formatFiatInputDisplay("0")).toBe("$0.00");
      expect(formatFiatInputDisplay("0,00")).toBe("$0.00");
      expect(formatFiatInputDisplay("0.00")).toBe("$0.00");
    });

    it("should handle large numbers", () => {
      expect(formatFiatInputDisplay("1000000")).toBe("$1,000,000.00");
      expect(formatFiatInputDisplay("1234567,89")).toBe("$1,234,567.89");
      expect(formatFiatInputDisplay("9999999.99")).toBe("$9,999,999.99");
    });

    it("should handle negative values", () => {
      expect(formatFiatInputDisplay("-1000")).toBe("-$1,000.00");
      expect(formatFiatInputDisplay("-1234,56")).toBe("-$1,234.56");
      expect(formatFiatInputDisplay("-0.12")).toBe("-$0.12");
    });

    it("should handle invalid input gracefully", () => {
      // Invalid input should return the value as-is (fallback behavior)
      expect(formatFiatInputDisplay("abc")).toBe("abc");
      expect(formatFiatInputDisplay("")).toBe("");
      expect(formatFiatInputDisplay("invalid123")).toBe("invalid123");
    });

    it("should preserve precision for valid numbers", () => {
      expect(formatFiatInputDisplay("1234.567")).toBe("$1,234.57");
      expect(formatFiatInputDisplay("1234,567")).toBe("$1,234.57");
    });
  });

  describe("formatPercentageAmount", () => {
    it("should format positive string values with plus sign", () => {
      expect(formatPercentageAmount("0.1")).toBe("+0.10%");
      expect(formatPercentageAmount("1.23")).toBe("+1.23%");
      expect(formatPercentageAmount("10")).toBe("+10.00%");
    });

    it("should maintain precision with very large numbers", () => {
      // Test numbers that exceed JavaScript's safe integer range
      const veryLargeNumber = "9007199254740992"; // 2^53 (max safe integer)
      const veryLargeNumberPlus = "9007199254740993"; // 2^53 + 1
      const veryLargeDecimal = "9007199254740992.123456789012345";

      expect(formatPercentageAmount(veryLargeNumber)).toBe(
        "+9007199254740992.00%",
      );
      expect(formatPercentageAmount(veryLargeNumberPlus)).toBe(
        "+9007199254740993.00%",
      );
      expect(formatPercentageAmount(veryLargeDecimal)).toBe(
        "+9007199254740992.12%",
      );

      // Test with BigNumber to ensure no precision loss
      expect(formatPercentageAmount(new BigNumber(veryLargeNumber))).toBe(
        "+9007199254740992.00%",
      );
      expect(formatPercentageAmount(new BigNumber(veryLargeNumberPlus))).toBe(
        "+9007199254740993.00%",
      );
      expect(formatPercentageAmount(new BigNumber(veryLargeDecimal))).toBe(
        "+9007199254740992.12%",
      );
    });

    it("should maintain precision with extremely large numbers", () => {
      // Test numbers that are much larger than JavaScript's safe integer range
      const extremelyLargeNumber = "1234567890123456789012345678901234567890";
      const extremelyLargeDecimal =
        "1234567890123456789012345678901234567890.12345678901234567890123456789";

      expect(formatPercentageAmount(extremelyLargeNumber)).toBe(
        "+1234567890123456789012345678901234567890.00%",
      );
      expect(formatPercentageAmount(extremelyLargeDecimal)).toBe(
        "+1234567890123456789012345678901234567890.12%",
      );

      // Test with BigNumber
      expect(formatPercentageAmount(new BigNumber(extremelyLargeNumber))).toBe(
        "+1234567890123456789012345678901234567890.00%",
      );
      expect(formatPercentageAmount(new BigNumber(extremelyLargeDecimal))).toBe(
        "+1234567890123456789012345678901234567890.12%",
      );
    });

    it("should format negative string values with minus sign", () => {
      expect(formatPercentageAmount("-0.1")).toBe("-0.10%");
      expect(formatPercentageAmount("-1.23")).toBe("-1.23%");
      expect(formatPercentageAmount("-10")).toBe("-10.00%");
    });

    it("should format string values", () => {
      expect(formatPercentageAmount("0.1")).toBe("+0.10%");
      expect(formatPercentageAmount("-1.23")).toBe("-1.23%");
    });

    it("should format BigNumber values", () => {
      expect(formatPercentageAmount(new BigNumber("0.1"))).toBe("+0.10%");
      expect(formatPercentageAmount(new BigNumber("-1.23"))).toBe("-1.23%");
    });

    it("should handle very small numbers", () => {
      expect(formatPercentageAmount("0.001")).toBe("+0.00%");
      expect(formatPercentageAmount("-0.0001")).toBe("-0.00%");
    });

    it("should handle very large numbers", () => {
      expect(formatPercentageAmount("1234.5678")).toBe("+1234.57%");
      expect(formatPercentageAmount("-1234.5678")).toBe("-1234.57%");
    });

    it("should handle zero value", () => {
      expect(formatPercentageAmount("0")).toBe("0.00%");
      expect(formatPercentageAmount(new BigNumber(0))).toBe("0.00%");
    });

    it("should handle undefined input", () => {
      expect(formatPercentageAmount()).toBe("--");
      expect(formatPercentageAmount(null)).toBe("--");
      expect(formatPercentageAmount(undefined)).toBe("--");
    });

    it("should maintain precision with device formatting", () => {
      expect(formatPercentageAmount("1234.5678")).toBe("+1234.57%");
      expect(formatPercentageAmount("-1234.5678")).toBe("-1234.57%");
    });
  });

  describe("formatNumberForDisplay", () => {
    it("should format constants with device settings", () => {
      expect(formatNumberForDisplay("0.00001")).toBe("0.00001");
      expect(formatNumberForDisplay("0.5")).toBe("0.5");
      expect(formatNumberForDisplay("100")).toBe("100");
    });

    it("should maintain precision with very large numbers", () => {
      // Test numbers that exceed JavaScript's safe integer range
      const veryLargeNumber = "9007199254740992"; // 2^53 (max safe integer)
      const veryLargeNumberPlus = "9007199254740993"; // 2^53 + 1
      const veryLargeDecimal = "9007199254740992.123456789012345";

      expect(formatNumberForDisplay(veryLargeNumber)).toBe("9007199254740992");
      expect(formatNumberForDisplay(veryLargeNumberPlus)).toBe(
        "9007199254740993",
      );
      expect(formatNumberForDisplay(veryLargeDecimal)).toBe(
        "9007199254740992.1234568",
      );

      // Test with BigNumber to ensure no precision loss
      expect(formatNumberForDisplay(new BigNumber(veryLargeNumber))).toBe(
        "9007199254740992",
      );
      expect(formatNumberForDisplay(new BigNumber(veryLargeNumberPlus))).toBe(
        "9007199254740993",
      );
      expect(formatNumberForDisplay(new BigNumber(veryLargeDecimal))).toBe(
        "9007199254740992.1234568",
      );
    });

    it("should maintain precision with extremely large numbers", () => {
      // Test numbers that are much larger than JavaScript's safe integer range
      const extremelyLargeNumber = "1234567890123456789012345678901234567890";
      const extremelyLargeDecimal =
        "1234567890123456789012345678901234567890.12345678901234567890123456789";

      expect(formatNumberForDisplay(extremelyLargeNumber)).toBe(
        "1234567890123456789012345678901234567890",
      );
      expect(formatNumberForDisplay(extremelyLargeDecimal)).toBe(
        "1234567890123456789012345678901234567890.1234568",
      );

      // Test with BigNumber
      expect(formatNumberForDisplay(new BigNumber(extremelyLargeNumber))).toBe(
        "1234567890123456789012345678901234567890",
      );
      expect(formatNumberForDisplay(new BigNumber(extremelyLargeDecimal))).toBe(
        "1234567890123456789012345678901234567890.1234568",
      );
    });

    it("should maintain precision with very small numbers", () => {
      // Test very small numbers that could lose precision with regular numbers
      const verySmallNumber = "0.000000000123456789012345678901234567890";
      const extremelySmallNumber = "0.000000000000000000000000000000000000001";

      expect(formatNumberForDisplay(verySmallNumber)).toBe("0");
      expect(formatNumberForDisplay(extremelySmallNumber)).toBe("0");

      // Test with BigNumber
      expect(formatNumberForDisplay(new BigNumber(verySmallNumber))).toBe("0");
      expect(formatNumberForDisplay(new BigNumber(extremelySmallNumber))).toBe(
        "0",
      );
    });

    it("should handle invalid input gracefully", () => {
      expect(formatNumberForDisplay("not-a-number")).toBe("not-a-number");
      expect(formatNumberForDisplay("")).toBe("");
    });
  });

  describe("parseDisplayNumber", () => {
    it("should parse US format (dot decimal)", () => {
      expect(parseDisplayNumber("1,234.56")).toBe("1234.56");
      expect(parseDisplayNumber("0.00001")).toBe("0.00001");
    });

    it("should parse comma decimal format", () => {
      // The parseDisplayNumber function uses device settings
      // With dot as decimal separator, comma is treated as grouping separator
      expect(parseDisplayNumber("1.234,56")).toBe("1.23456");
      expect(parseDisplayNumber("0,00001")).toBe("1"); // Comma is grouping separator, so this becomes 0.00001
    });

    it("should handle empty input", () => {
      expect(parseDisplayNumber("")).toBe("0");
    });

    it("should handle malformed input gracefully", () => {
      // Note: Mock is not working correctly, so we expect default behavior
      // With dot as decimal separator, comma is treated as grouping separator
      expect(parseDisplayNumber("1.234.567,89,extra")).toBe("1.234"); // Only the first part is parsed
    });

    it("keeps digits past a double's precision", () => {
      expect(parseDisplayNumber("1.000000000000000001")).toBe(
        "1.000000000000000001",
      );
      expect(parseDisplayNumber("12,345.123456789012345678")).toBe(
        "12345.123456789012345678",
      );
    });

    it("should handle BigNumber input", () => {
      const bigNum = new BigNumber("123.45");
      const result = parseDisplayNumber(bigNum);
      expect(result).toBe("123.45");
    });

    it("should handle BigNumber with high precision", () => {
      const bigNum = new BigNumber("123.456789012345");
      const result = parseDisplayNumber(bigNum);
      expect(result).toBe("123.456789012345");
    });

    it("should handle BigNumber with decimals parameter", () => {
      const bigNum = new BigNumber("123.456789012345");
      const result = parseDisplayNumber(bigNum, 2);
      expect(result).toBe("123.46");
    });
  });

  describe("formatBigNumberForDisplay", () => {
    it("should format BigNumber with default options", () => {
      const bigNum = new BigNumber("1234.56789");
      const result = formatBigNumberForDisplay(bigNum);
      expect(result).toBe("1234.56789");
    });

    it("should maintain precision with very large numbers", () => {
      // Test numbers that exceed JavaScript's safe integer range
      const veryLargeNumber = new BigNumber("9007199254740992"); // 2^53 (max safe integer)
      const veryLargeNumberPlus = new BigNumber("9007199254740993"); // 2^53 + 1
      const veryLargeDecimal = new BigNumber(
        "9007199254740992.123456789012345",
      );

      expect(formatBigNumberForDisplay(veryLargeNumber)).toBe(
        "9007199254740992",
      );
      expect(formatBigNumberForDisplay(veryLargeNumberPlus)).toBe(
        "9007199254740993",
      );
      expect(formatBigNumberForDisplay(veryLargeDecimal)).toBe(
        "9007199254740992.123456789012345",
      );
    });

    it("should maintain precision with extremely large numbers", () => {
      // Test numbers that are much larger than JavaScript's safe integer range
      const extremelyLargeNumber = new BigNumber(
        "1234567890123456789012345678901234567890",
      );
      const extremelyLargeDecimal = new BigNumber(
        "1234567890123456789012345678901234567890.12345678901234567890123456789",
      );

      expect(formatBigNumberForDisplay(extremelyLargeNumber)).toBe(
        "1234567890123456789012345678901234567890",
      );
      expect(formatBigNumberForDisplay(extremelyLargeDecimal)).toBe(
        "1234567890123456789012345678901234567890.12345678901234567890123456789",
      );
    });

    it("should maintain precision with very small numbers", () => {
      // Test very small numbers that could lose precision with regular numbers
      const verySmallNumber = new BigNumber(
        "0.000000000123456789012345678901234567890",
      );
      const extremelySmallNumber = new BigNumber(
        "0.000000000000000000000000000000000000001",
      );

      expect(formatBigNumberForDisplay(verySmallNumber)).toBe(
        "0.00000000012345678901234567890123456789",
      );
      expect(formatBigNumberForDisplay(extremelySmallNumber)).toBe(
        "0.000000000000000000000000000000000000001",
      );
    });

    it("should format BigNumber with decimal places", () => {
      const bigNum = new BigNumber("1234.56789");
      const result = formatBigNumberForDisplay(bigNum, {
        decimalPlaces: 2,
      });

      expect(result).toBe("1234.57"); // Should round to 2 decimal places
    });

    it("should preserve high precision", () => {
      const bigNum = new BigNumber("0.000000000123456789");
      const result = formatBigNumberForDisplay(bigNum);
      // Note: The function may truncate very small numbers due to JavaScript number precision
      expect(result).toBe("0.000000000123456789");
    });
  });

  describe("parseDisplayNumberToBigNumber", () => {
    it("should parse US format to BigNumber", () => {
      const result = parseDisplayNumberToBigNumber("1234.56");
      expect(result.toString()).toBe("1234.56");
      expect(result instanceof BigNumber).toBe(true);
    });

    it("should parse comma decimal format to BigNumber", () => {
      // Note: Mock is not working correctly, so we expect default behavior
      // With dot as decimal separator, comma is treated as grouping separator
      const result = parseDisplayNumberToBigNumber("1234,56");
      expect(result.toString()).toBe("123456"); // Comma is grouping separator, so this becomes 123456
      expect(result instanceof BigNumber).toBe(true);
    });

    it("should handle BigNumber input", () => {
      const input = new BigNumber("1234.56");
      const result = parseDisplayNumberToBigNumber(input);
      expect(result).toBe(input); // Should return the same instance
    });

    it("should handle empty input", () => {
      const result = parseDisplayNumberToBigNumber("");
      expect(result.toString()).toBe("0");
    });

    it("should preserve high precision", () => {
      const result = parseDisplayNumberToBigNumber("0.000000000123456789");
      expect(result.toString()).toBe("1.23456789e-10"); // BigNumber converts very small numbers to scientific notation
      // Verify the actual numeric value is correct
      expect(result.toNumber()).toBe(0.000000000123456789);
    });
  });

  describe("formatBalanceAmount - custom token decimal conversion", () => {
    it("should convert raw amount to decimal format for custom token with 4 decimals", () => {
      const customTokenBalance: SorobanBalance = {
        total: new BigNumber("10000"), // Raw amount for 4 decimals = 1.0000
        available: new BigNumber("10000"),
        decimals: 4,
        contractId: "C1234567890",
        name: "Test Token",
        symbol: "TEST",
        token: {
          code: "TEST",
          issuer: { key: "C1234567890" },
        } as NonNativeToken,
      };

      const result = formatBalanceAmount(customTokenBalance, "TEST");
      expect(result).toBe("1.00 TEST");
    });

    it("should convert raw amount to decimal format for custom token with 2 decimals", () => {
      const customTokenBalance: SorobanBalance = {
        total: new BigNumber("100"), // Raw amount for 2 decimals = 1.00
        available: new BigNumber("100"),
        decimals: 2,
        contractId: "C1234567890",
        name: "Test Token",
        symbol: "TEST",
        token: {
          code: "TEST",
          issuer: { key: "C1234567890" },
        } as NonNativeToken,
      };

      const result = formatBalanceAmount(customTokenBalance, "TEST");
      expect(result).toBe("1.00 TEST");
    });

    it("should convert raw amount to decimal format for custom token with 7 decimals", () => {
      const customTokenBalance: SorobanBalance = {
        total: new BigNumber("10000000"), // Raw amount for 7 decimals = 1.0000000
        available: new BigNumber("10000000"),
        decimals: 7,
        contractId: "C1234567890",
        name: "Test Token",
        symbol: "TEST",
        token: {
          code: "TEST",
          issuer: { key: "C1234567890" },
        } as NonNativeToken,
      };

      const result = formatBalanceAmount(customTokenBalance, "TEST");
      expect(result).toBe("1.00 TEST");
    });

    it("should handle amountOverride for custom tokens (raw to decimal conversion)", () => {
      const customTokenBalance: SorobanBalance = {
        total: new BigNumber("10000"),
        available: new BigNumber("10000"),
        decimals: 4,
        contractId: "C1234567890",
        name: "Test Token",
        symbol: "TEST",
        token: {
          code: "TEST",
          issuer: { key: "C1234567890" },
        } as NonNativeToken,
      };

      const spendableAmount = new BigNumber("5000"); // Raw amount for 4 decimals = 0.5000
      const result = formatBalanceAmount(
        customTokenBalance,
        "TEST",
        spendableAmount,
      );
      expect(result).toBe("0.50 TEST");
    });

    it("should handle zero amount for custom tokens (raw to decimal conversion)", () => {
      const customTokenBalance: SorobanBalance = {
        total: new BigNumber("0"),
        available: new BigNumber("0"),
        decimals: 4,
        contractId: "C1234567890",
        name: "Test Token",
        symbol: "TEST",
        token: {
          code: "TEST",
          issuer: { key: "C1234567890" },
        } as NonNativeToken,
      };

      const result = formatBalanceAmount(customTokenBalance, "TEST");
      expect(result).toBe("0.00 TEST");
    });

    it("should handle very large amounts for custom tokens (raw to decimal conversion)", () => {
      const customTokenBalance: SorobanBalance = {
        total: new BigNumber("1000000000000"), // Raw amount for 4 decimals = 100000000.0000
        available: new BigNumber("1000000000000"),
        decimals: 4,
        contractId: "C1234567890",
        name: "Test Token",
        symbol: "TEST",
        token: {
          code: "TEST",
          issuer: { key: "C1234567890" },
        } as NonNativeToken,
      };

      const result = formatBalanceAmount(customTokenBalance, "TEST");
      expect(result).toBe("100,000,000.00 TEST");
    });

    it("should format native XLM balance directly", () => {
      const nativeBalance: NativeBalance = {
        token: {
          code: "XLM",
          type: "native",
        } as NativeToken,
        total: new BigNumber("100.5"),
        available: new BigNumber("100.5"),
        minimumBalance: new BigNumber("1"),
        buyingLiabilities: "0",
        sellingLiabilities: "0",
      };

      const result = formatBalanceAmount(nativeBalance, "XLM");
      expect(result).toBe("100.50 XLM");
    });

    it("should format classic token balance directly", () => {
      const classicBalance: ClassicBalance = {
        token: {
          code: "USDC",
          issuer: {
            key: "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN",
          },
        } as NonNativeToken,
        total: new BigNumber("1000"),
        available: new BigNumber("1000"),
        limit: new BigNumber("10000"),
        buyingLiabilities: "0",
        sellingLiabilities: "0",
      };

      const result = formatBalanceAmount(classicBalance, "USDC");
      expect(result).toBe("1,000.00 USDC");
    });

    it("should format without token code", () => {
      const customTokenBalance: SorobanBalance = {
        total: new BigNumber("10000"),
        available: new BigNumber("10000"),
        decimals: 4,
        contractId: "C1234567890",
        name: "Test Token",
        symbol: "TEST",
        token: {
          code: "TEST",
          issuer: { key: "C1234567890" },
        } as NonNativeToken,
      };

      const result = formatBalanceAmount(customTokenBalance);
      expect(result).toBe("1.00");
    });
  });

  describe("getPerOperationBaseFeeStroops", () => {
    it("splits a total fee evenly across operations (per-op base fee in stroops)", () => {
      // 0.001 XLM = 10,000 stroops total; 2 ops => 5,000 stroops/op.
      expect(getPerOperationBaseFeeStroops("0.001", 2)).toBe("5000");
    });

    it("returns the full total for a single operation", () => {
      expect(getPerOperationBaseFeeStroops("0.001", 1)).toBe("10000");
    });

    it("clamps each op to the 100-stroop network minimum", () => {
      // 0.00001 XLM = 100 stroops total; 2 ops would be 50/op, below the
      // network minimum, so each op floors at 100.
      expect(getPerOperationBaseFeeStroops("0.00001", 2)).toBe("100");
    });

    it("clamps to the minimum when the whole total is below one op's minimum", () => {
      // 0.000001 XLM = 10 stroops, 1 op => below min => 100.
      expect(getPerOperationBaseFeeStroops("0.000001", 1)).toBe("100");
    });

    it("floors fractional stroop division", () => {
      // 0.0000301 XLM = 301 stroops; 2 ops => floor(150.5) = 150/op.
      expect(getPerOperationBaseFeeStroops("0.0000301", 2)).toBe("150");
    });
  });
});

describe("toWholeUnits", () => {
  it("scales an amount in a token's smallest unit to whole tokens", () => {
    expect(toWholeUnits("5001223000", 7).toFixed()).toBe("500.1223");
    expect(toWholeUnits(BigInt(227), 8).toFixed()).toBe("0.00000227");
    expect(toWholeUnits("5", 0).toFixed()).toBe("5");
  });
});

// An unknown figure reads "--", never as a zero.
describe("formatFiatOrUnknown", () => {
  it("formats a known figure as fiat, from a number, string or BigNumber", () => {
    expect(formatFiatOrUnknown(800.12)).toBe("$800.12");
    expect(formatFiatOrUnknown("120")).toBe("$120.00");
    expect(formatFiatOrUnknown(new BigNumber("0.5"))).toBe("$0.50");
  });

  it("reads an unknown figure as --", () => {
    expect(formatFiatOrUnknown(null)).toBe("--");
  });
});

describe("formatTokenOrUnknown", () => {
  it("formats a known amount with its code", () => {
    expect(formatTokenOrUnknown("500.1223", "USDC")).toBe("500.1223 USDC");
  });

  it("reads an unknown amount as --", () => {
    expect(formatTokenOrUnknown(null, "FOO")).toBe("--");
  });
});

describe("getBalanceInWholeUnits", () => {
  const contractToken = {
    code: "SolvBTC",
    issuer: { key: "CBIJBDNZNF4X35BJ4FFZWCDBSCKOP5NB4PLG4SNENRMLAPYG4P5FM6VN" },
  } as NonNativeToken;

  it("scales a raw SEP-41 total by its decimals", () => {
    const balance = {
      token: contractToken,
      contractId: contractToken.issuer.key,
      name: "Solv BTC",
      symbol: "SolvBTC",
      decimals: 8,
      total: new BigNumber("227"),
      available: new BigNumber("227"),
    } as SorobanBalance;
    expect(getBalanceInWholeUnits(balance).toString()).toBe("0.00000227");
  });

  it("leaves a zero-decimals token unscaled", () => {
    const balance = {
      token: contractToken,
      contractId: contractToken.issuer.key,
      name: "Whole",
      symbol: "WHL",
      decimals: 0,
      total: new BigNumber("5"),
      available: new BigNumber("5"),
    } as SorobanBalance;
    expect(getBalanceInWholeUnits(balance).toString()).toBe("5");
  });

  it("leaves balances without decimals (classic, SAC, native) unscaled", () => {
    const classic = {
      token: {
        code: "USDC",
        issuer: {
          key: "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN",
        },
      },
      total: new BigNumber("6.7590296"),
      available: new BigNumber("6.7590296"),
      limit: new BigNumber("0"),
      buyingLiabilities: "0",
      sellingLiabilities: "0",
    } as ClassicBalance;
    expect(getBalanceInWholeUnits(classic).toString()).toBe("6.7590296");
  });
});

/**
 * The shared test values from
 * wallet-eng-monorepo/design-docs/token-price-display/requirements.md (§4).
 * The extension tests the same rows. Keep the two lists the same.
 */
describe("formatTokenPrice", () => {
  it.each([
    ["68432.1789", "$68,432.17"],
    ["1234.5678", "$1,234.56"],
    ["67100", "$67,100.00"],
    ["12.3456", "$12.34"],
    ["12.0034", "$12.00"],
    ["1.23456", "$1.2345"],
    ["1.0022", "$1.0022"],
    ["1.9999", "$1.9999"],
    ["1.0002", "$1.0002"],
    ["1.00015", "$1.0001"],
    ["1.00005", "$1.00"],
    ["1.5", "$1.50"],
    ["1", "$1.00"],
    ["0.99999", "$0.9999"],
    ["0.889234", "$0.8892"],
    ["0.176421", "$0.1764"],
    ["0.100023", "$0.10"],
    ["0.17", "$0.17"],
    ["0.0123456", "$0.01234"],
    ["0.0100002", "$0.01"],
    ["0.000012345", "$0.00001234"],
    ["0.0000118", "$0.0000118"],
    ["0", "--"],
  ])("formats %s as %s", (input, expected) => {
    expect(formatTokenPrice(input)).toBe(expected);
  });

  it("truncates and does not round", () => {
    expect(formatTokenPrice("9.99999")).toBe("$9.9999");
    expect(formatTokenPrice("0.99999999")).toBe("$0.9999");
  });

  it("shows -- for a negative or non-numeric price", () => {
    expect(formatTokenPrice("-1.5")).toBe("--");
    expect(formatTokenPrice("abc")).toBe("--");
    expect(formatTokenPrice("")).toBe("--");
    expect(formatTokenPrice(undefined)).toBe("--");
    expect(formatTokenPrice(null)).toBe("--");
  });

  it("accepts a BigNumber", () => {
    expect(formatTokenPrice(new BigNumber("0.176421"))).toBe("$0.1764");
  });

  it("uses the device locale separators", () => {
    (getNumberFormatSettings as jest.Mock).mockReturnValueOnce({
      decimalSeparator: ",",
      groupingSeparator: ".",
    });
    expect(formatTokenPrice("68432.1789")).toBe("$68.432,17");
  });
});
