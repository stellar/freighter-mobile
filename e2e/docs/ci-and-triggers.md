# CI & Triggers

E2E tests run in GitHub Actions via **Android** and **iOS** workflows. This page
covers when they run, how to trigger them manually, and how the CI matrix works.

## When do E2E tests run?

```mermaid
flowchart TD
  PR[Pull request] --> BR{Target branch?}
  PU[Push] --> BR
  WD[workflow_dispatch] --> RUN
  BR --> |main, release, v*.*.*| RUN[Run E2E workflow]
  BR --> |Other| SKIP[Skip]
```

| Trigger               | Condition                                                                                          |
| --------------------- | -------------------------------------------------------------------------------------------------- |
| **Pull request**      | `opened`, `synchronize`, `reopened`, `ready_for_review` on `main`, `release`, or `v*.*.*` branches |
| **Push**              | Same branches as above                                                                             |
| **workflow_dispatch** | Manual run from **Actions** tab                                                                    |

**Branch patterns**: `v*.*.*` matches semantic versions (e.g. `v1.2.3`), not
arbitrary names like `vrandombranch`.

## Manual runs

Use **workflow_dispatch** to run E2E tests on demand:

1. Open **Actions** → **Android E2E Tests** or **iOS E2E Tests**.
2. Click **Run workflow**.
3. In **Use workflow from**, pick the branch or tag to test.
4. Run.

The workflow tests the branch or tag you pick. It has no input to test another
commit, because that commit would run with this repo's secrets and cache.

To test code from a fork pull request, review the code first. Then push it to a
branch in this repo and run the workflow from that branch.

## CI matrix & parallelism

```mermaid
flowchart LR
  BUILD[Build job] --> A[Test CreateWallet]
  BUILD --> B[Test ImportWallet]
  BUILD --> C[Test SignMessageMockDapp]
  A --> ART_A[Artifacts shard 0]
  B --> ART_B[Artifacts shard 1]
  C --> ART_C[Artifacts shard 2]
```

- **One build job** per workflow (Android or iOS). Output: `app.apk` /
  `app.tar.gz`.
- **Test job** uses a **matrix**: 3 shards, each running a **single flow**.
  - Shard 0 → `CreateWallet` - Basic wallet creation
  - Shard 1 → `ImportWallet` - Wallet import with recovery phrase
  - Shard 2 → `SignMessageMockDapp` - WalletConnect sign message flow

**Note:** `SendClassicToken`, `SendFederatedAddress`, and `SwapClassicToken` are
all part of the CI matrix and now run on testnet (small amount: 0.000001 XLM)
using freshly provisioned accounts (`SwapClassicToken` uses a sender with a
pre-provisioned USDC trustline). All three transaction flows are migrated to
testnet. You can also run any of these locally, e.g.
`yarn test:e2e:ios SendClassicToken`.

Matrix is **fail-fast: false**, so one failing flow does not cancel the others.
Each matrix job uploads its own artifacts (see
[Artifacts & Debugging](artifacts-and-debugging.md)).

## Workflow files

| Platform | Workflow file                       |
| -------- | ----------------------------------- |
| Android  | `.github/workflows/android-e2e.yml` |
| iOS      | `.github/workflows/ios-e2e.yml`     |
