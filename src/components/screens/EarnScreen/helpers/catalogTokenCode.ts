import { NATIVE_TOKEN_CODE } from "config/constants";

/**
 * The code a Blend catalog token is shown by, in the token picker and in
 * Positions, as in the extension: its symbol; then, in the picker, the code
 * the wallet's own balance of it carries; its classic canonical's code; "XLM"
 * for the native SAC; and finally its contract's first characters.
 *
 * `symbol` is null for native XLM on the live catalog, and `name` holds the
 * canonical ("USDC:GA5ZSEJY…") rather than a friendly name, so neither can be
 * shown as is.
 */
export const getCatalogTokenCode = ({
  assetId,
  symbol,
  heldCode,
  canonicalCode,
  isNative,
}: {
  assetId: string;
  symbol: string | null;
  /** The held balance's code, where the caller has one. */
  heldCode?: string;
  canonicalCode: string | undefined;
  isNative: boolean;
}): string =>
  symbol ||
  heldCode ||
  canonicalCode ||
  (isNative ? NATIVE_TOKEN_CODE : "") ||
  `${assetId.slice(0, 4)}…`;
