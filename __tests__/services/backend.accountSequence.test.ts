import { NETWORKS } from "config/constants";
import { fetchAccountSequence, freighterBackendV2 } from "services/backend";

jest.mock("services/apiFactory", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports, global-require
  const actual = jest.requireActual("services/apiFactory");
  return {
    ...actual,
    createApiService: jest.fn(() => ({
      get: jest.fn(),
      post: jest.fn(),
    })),
  };
});

jest.mock("config/logger", () => ({
  logger: { error: jest.fn(), info: jest.fn(), warn: jest.fn() },
  normalizeError: jest.fn((error) => error),
}));

const ACCOUNT = "GBTYAFHGNZSTE4VBWZYAGB3SRGJEPTI5I4Y22KZ4JTVAN56LESB6JZOF";
const MISSING = "ledger-key response is missing the account's sequence";

const reply = (entry: object | undefined) => ({
  data: {
    data: {
      ledger_key_accounts: entry ? { [ACCOUNT]: entry } : {},
      error: {},
    },
  },
});

describe("fetchAccountSequence", () => {
  let mockV2Post: jest.MockedFunction<any>;

  beforeEach(() => {
    jest.clearAllMocks();
    mockV2Post = freighterBackendV2.post as jest.MockedFunction<any>;
  });

  it("asks backend-v2 for the account on the network", async () => {
    mockV2Post.mockResolvedValue(reply({ seq_num: "5802500816924" }));

    await fetchAccountSequence({
      publicKey: ACCOUNT,
      network: NETWORKS.PUBLIC,
    });

    expect(mockV2Post).toHaveBeenCalledWith(
      "/ledger-key/accounts",
      { public_keys: [ACCOUNT] },
      { params: { network: NETWORKS.PUBLIC } },
    );
  });

  it("returns seq_num exactly, past what a JS number holds", async () => {
    mockV2Post.mockResolvedValue(
      reply({ seq_num: "263882790666240123", sequence_number: 0 }),
    );

    await expect(
      fetchAccountSequence({ publicKey: ACCOUNT, network: NETWORKS.PUBLIC }),
    ).resolves.toBe("263882790666240123");
  });

  it.each([
    ["the account is missing", undefined],
    ["seq_num is missing (only sequence_number)", { sequence_number: 0 }],
    ["seq_num is a number", { seq_num: 1000 }],
    ["seq_num isn't digits", { seq_num: "-1" }],
  ])("throws when %s", async (_name, entry) => {
    mockV2Post.mockResolvedValue(reply(entry));

    await expect(
      fetchAccountSequence({ publicKey: ACCOUNT, network: NETWORKS.PUBLIC }),
    ).rejects.toThrow(MISSING);
  });

  it("rejects when backend-v2 answers with an error", async () => {
    mockV2Post.mockRejectedValue(new Error("No entries found"));

    await expect(
      fetchAccountSequence({ publicKey: ACCOUNT, network: NETWORKS.PUBLIC }),
    ).rejects.toThrow("No entries found");
  });
});
