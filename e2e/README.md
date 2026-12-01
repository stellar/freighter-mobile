# E2E Testing with Maestro

This directory contains end-to-end (E2E) tests for **freighter-mobile** using
[Maestro](https://maestro.mobile.dev/). E2E tests validate critical user flows
by running the app in a simulator/emulator and simulating real user
interactions.

## Contents

- [Overview](#overview)
- [Documentation Index](#documentation-index)
- [Prerequisites](#prerequisites)
- [Test Structure](#test-structure)
- [Quick Start](#quick-start)
- [Test Flows](#test-flows)
- [Known Limitations](#known-limitations)
- [Troubleshooting](#troubleshooting)
- [Resources](#resources)

---

## Overview

```mermaid
flowchart LR
  subgraph Local
    A[.env + Simulator] --> B[yarn test:e2e]
    B --> C[Maestro runs flows]
  end
  subgraph CI
    D[GitHub Actions] --> E[Build app]
    E --> F[Matrix: 3 flows × Android/iOS]
    F --> G[Upload artifacts]
  end
  C --> H[e2e-artifacts/]
  G --> H
```

E2E tests run **locally** (with Maestro CLI + simulator/emulator) or in **CI**
(GitHub Actions). Both produce artifacts (logs, recordings, screenshots) under
`e2e-artifacts/` for debugging.

---

## Documentation Index

Detailed guides live in `e2e/docs/`:

| Topic                     | File                                                          | Description                                                                                                    |
| ------------------------- | ------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| **CI & Triggers**         | [ci-and-triggers.md](docs/ci-and-triggers.md)                 | When tests run, branch filters, manual runs (workflow_dispatch, `/e2e`), CI matrix parallelism                 |
| **Local Setup & Env**     | [local-setup-and-env.md](docs/local-setup-and-env.md)         | `.env` for E2E, `E2E_TEST_RECOVERY_PHRASE`, `E2E_TEST_FUNDED_RECOVERY_PHRASE`, how secrets/vars are used in CI |
| **Running Tests**         | [running-tests.md](docs/running-tests.md)                     | Run in CI vs locally, single flow by platform + name                                                           |
| **Artifacts & Debugging** | [artifacts-and-debugging.md](docs/artifacts-and-debugging.md) | Artifact layout, logs, recordings, screenshots, how to debug failures                                          |
| **Creating Tests**        | [creating-tests.md](docs/creating-tests.md)                   | Maestro YAML (API), Maestro Studio, recording flows, best practices (e.g. prefer `testID`)                     |

---

## Prerequisites

### 1. Install Maestro

```bash
brew tap mobile-dev-inc/tap
brew install mobile-dev-inc/tap/maestro
maestro --version
```

### 2. Environment

- Set `IS_E2E_TEST=true` in `.env` (enables test-specific app behavior).
- For **Import Wallet** flows: set `E2E_TEST_RECOVERY_PHRASE` in `.env`.
- For **Send/Swap/WalletConnect** flows (use ImportFundedWallet): set
  `E2E_TEST_FUNDED_RECOVERY_PHRASE` in `.env`. See
  [local-setup-and-env.md](docs/local-setup-and-env.md) and `.env.example`.

### 3. iOS Simulator / Android Emulator

- **iOS**: Run `yarn ios` (or `yarn ios-dev`) to boot a simulator and install
  the app
- **Android**: Run `yarn android` (or `yarn android-dev`) to start an emulator
  and install the app

---

## Test Structure

```
e2e/
├── config.yaml           # Maestro config (appId, disableAnimations)
├── README.md             # This file
├── docs/                 # Detailed guides (see Documentation Index)
├── scripts/              # Helper scripts (start/stop mock server)
└── flows/
    ├── accounts/         # Multi-source account flows (phrases and imported secret keys)
    │   ├── AddAccountToPhrase.yaml
    │   ├── ImportSecondPhrase.yaml
    │   ├── OnboardSecretKey.yaml
    │   ├── RenameAndLock.yaml
    │   └── RevealSecrets.yaml
    ├── debug/            # Debug flows for development
    ├── onboarding/       # Wallet creation and import flows
    │   ├── CreateWallet.yaml
    │   ├── ImportWallet.yaml
    │   └── ImportFundedWallet.yaml
    ├── transactions/     # Transaction flows (send and swap on testnet)
    │   ├── SendClassicToken.yaml             # Send 0.000001 XLM on testnet to a provisioned recipient
    │   ├── SendCustomTokenToMuxedContractBlocked.yaml # A custom (SEP-41) token to a muxed contract (W) address is blocked on the amount screen
    │   ├── SendFederatedAddress.yaml         # Send 0.000001 XLM and 0.000001 USDC on testnet to a federated address (freighter.c7*lobstr.co)
    │   ├── SendXlmToMuxedContract.yaml       # XLM to a muxed contract (W) address up to the review sheet, memo disabled; uses the DEV W simulation stub and never confirms
    │   └── SwapClassicToken.yaml             # Swap 0.000001 XLM → USDC on testnet
    └── walletconnect/    # WalletConnect integration tests
        └── SignMessageMockDapp.yaml
```

---

## Quick Start

1. **Configure `.env`** Check `.env.example`, set `IS_E2E_TEST=true` and:

   - `E2E_TEST_RECOVERY_PHRASE` for Import Wallet flows
   - `E2E_TEST_FUNDED_RECOVERY_PHRASE` for Send/Swap/WalletConnect flows

   See [local-setup-and-env.md](docs/local-setup-and-env.md).

2. **Build and run the app** (e.g. iOS):

   ```bash
   yarn ios-dev
   ```

3. **Run an E2E test**:

   ```bash
   yarn test:e2e:ios CreateWallet
   ```

   For Android use `yarn test:e2e:android`. See
   [running-tests.md](docs/running-tests.md) for **all platforms**,
   **single-flow** runs, and **CI** behaviour.

---

## Test Flows

| Flow                             | File                                                            | Description                                                                                                                                                                                                                                                                                           |
| -------------------------------- | --------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Create Wallet**                | `flows/onboarding/CreateWallet.yaml`                            | "Create a new wallet" → password → recovery phrase → skip biometrics → home                                                                                                                                                                                                                           |
| **Import Wallet**                | `flows/onboarding/ImportWallet.yaml`                            | "Import wallet" → recovery phrase → password → skip biometrics → home                                                                                                                                                                                                                                 |
| **Import Funded Wallet**         | `flows/onboarding/ImportFundedWallet.yaml`                      | Import wallet with funded account (uses `E2E_TEST_FUNDED_RECOVERY_PHRASE`)                                                                                                                                                                                                                            |
| **Onboard Secret Key**           | `flows/accounts/OnboardSecretKey.yaml`                          | Imports a secret key at onboarding → Create new wallet, Security and Edit account offer no recovery phrase                                                                                                                                                                                            |
| **Reveal Secrets**               | `flows/accounts/RevealSecrets.yaml`                             | Imports wallet → Edit account reveals the recovery phrase → imports a secret key → Edit account reveals it. Each reveal rejects a wrong password first                                                                                                                                                |
| **Rename and Lock**              | `flows/accounts/RenameAndLock.yaml`                             | Imports wallet → renames Account 1 from Edit account → Log Out → unlock → the new name shows in the header and the manage-accounts sheet                                                                                                                                                              |
| **Add Account to Phrase**        | `flows/accounts/AddAccountToPhrase.yaml`                        | Imports wallet → creates a wallet with a new recovery phrase → adds an account under it → both land in "Recovery phrase 2"                                                                                                                                                                            |
| **Import Second Phrase**         | `flows/accounts/ImportSecondPhrase.yaml`                        | Imports wallet → imports a second recovery phrase from Add wallet → both phrase groups show                                                                                                                                                                                                           |
| **Send Classic Token**           | `flows/transactions/SendClassicToken.yaml`                      | Imports funded wallet → home → switch to testnet → send 0.000001 XLM to provisioned recipient → confirm → "Sent"                                                                                                                                                                                      |
| **Send Federated Address**       | `flows/transactions/SendFederatedAddress.yaml`                  | Imports provisioned funded wallet → home → switch to testnet → send 0.000001 XLM then 0.000001 USDC to a federated address (`freighter.c7*lobstr.co`) → confirm each                                                                                                                                  |
| **Swap Classic Token**           | `flows/transactions/SwapClassicToken.yaml`                      | Imports funded wallet → home → switch to testnet → swap 0.000001 XLM → USDC → confirm → "Swapped"                                                                                                                                                                                                     |
| **Send XLM to a W**              | `flows/transactions/SendXlmToMuxedContract.yaml`                | Imports funded wallet → switch to testnet → turns on the DEV-only W simulation stub (needs a debug build) → XLM to a muxed contract (`W...`) address up to the review sheet, memo disabled → cancels, never confirms                                                                                  |
| **Custom token to a W, blocked** | `flows/transactions/SendCustomTokenToMuxedContractBlocked.yaml` | Imports funded wallet → switch to testnet → adds the custom token `E2E_TEST_CUSTOM_TOKEN_CONTRACT` → picks `E2E_TEST_CUSTOM_TOKEN_CODE` and a `W...` address → banner, Continue disabled even with an amount, no build error → the banner's explanation sheet. The funded account must hold the token |
| **WC Sign Message (Mock dApp)**  | `flows/walletconnect/SignMessageMockDapp.yaml`                  | Connect to dApp → approve signMessage → verify signature returned                                                                                                                                                                                                                                     |

**Test data**: Password `TestPassword123!`;

- Recovery phrase from `E2E_TEST_RECOVERY_PHRASE` for ImportWallet
- Funded recovery phrase from `E2E_TEST_FUNDED_RECOVERY_PHRASE` for
  ImportFundedWallet

See [Test Data](docs/local-setup-and-env.md#test-data) in local-setup-and-env.
**Never** use these in production or commit real secrets.

**WalletConnect tests**: Require mock dApp server running. See
[WalletConnect E2E Testing](docs/walletconnect-e2e-testing.md) for setup and
[Mock dApp README](../mock-dapp/README.md) for server usage.

---

## Known Limitations

- **Recovery phrase validation** (Create Wallet): The flow skips validation
  (taps "Skip") and does not exercise the word-grid confirmation. Adding full
  validation would require test flow changes and UI-specific selectors.
- **Biometrics**: Always skipped in E2E flows for simplification (we tap Skip /
  Don't Allow). Biometric enrollment or verification is not exercised.
- **ImportWallet vs ImportFundedWallet**:
  - `ImportWallet` uses `E2E_TEST_RECOVERY_PHRASE` for basic wallet import flows
  - `ImportFundedWallet` uses `E2E_TEST_FUNDED_RECOVERY_PHRASE` and is required
    for Send/Swap/WalletConnect flows that need funded accounts
  - Ensure both recovery phrases are set in `.env` locally or in CI secrets
- **WalletConnect**: Requires mock dApp server to simulate external requests.
  Server must be running before executing WalletConnect flows. Not all
  production dApps support all WalletConnect methods in testing.

---

## Troubleshooting

| Issue                 | Checklist                                                                                            |
| --------------------- | ---------------------------------------------------------------------------------------------------- |
| **Tests don't start** | App built and running in simulator/emulator; `IS_E2E_TEST=true` in `.env`; `maestro --version` works |
| **Element not found** | Correct screen; `testID`s in components; run `maestro test --debug`                                  |
| **Timeouts**          | Increase timeouts in flows; ensure simulator/emulator has enough resources; check network            |

For **debugging failures** using logs, recordings, and screenshots, see
[artifacts-and-debugging.md](docs/artifacts-and-debugging.md).

---

## Resources

- [Maestro Documentation](https://maestro.mobile.dev/)
- [Maestro GitHub](https://github.com/mobile-dev-inc/maestro)
- [Maestro Best Practices](https://maestro.mobile.dev/best-practices)
