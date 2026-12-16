---
sidebar_label: NFT Ownables
slug: /nft-ownables
---

# NFT Ownables

We will build a mood NFT: its holder presses a button in an Ownable widget to change an emoji. The request travels through three pieces of code:

1. An ERC-721 contract checks the holder and calls Anchor to publish a `set_mood` event.
2. A Rust Ownable processes that event and stores the mood.
3. An HTML widget displays the mood and asks the wallet to call the NFT contract.

We forge the Ownable first. Its Rust contract calculates the NFT ID from its Ownable ID, then we mint the NFT using the ID returned in its metadata. The NFT determines who can use the widget. We will test each contract feature locally before deploying to Base Sepolia.

## 1. Install the Solidity tools

Foundry provides `forge` for compiling and testing Solidity, and `cast` for calling deployed contracts. Install its version manager following the [Foundry installation guide](https://getfoundry.sh/introduction/installation/):

```bash
curl -L https://foundry.paradigm.xyz | bash
```

Open a new terminal so the installer changes are loaded, then install the toolchain:

```bash
foundryup
forge --version
cast --version
```

Both version commands should print a version. Run the shell commands in this guide in Bash or Zsh.

## 2. Create the Solidity project

Choose a development directory and run:

```bash
forge init --empty --no-git nft-mood-contract
cd nft-mood-contract
forge install OpenZeppelin/openzeppelin-contracts@v5.1.0 --no-git
```

`forge init` creates `src/` for contracts and `test/` for Solidity tests. It also installs `forge-std`, the test library. OpenZeppelin supplies the ERC-721 implementation that tracks token holders and handles transfers.

Set the Solidity compiler in the existing `[profile.default]` section of `foundry.toml`:

```toml
solc_version = "0.8.28"
```

Create `remappings.txt` with these lines, or append them if the file already exists:

```text
forge-std/=lib/forge-std/src/
@openzeppelin/contracts/=lib/openzeppelin-contracts/contracts/
```

These mappings tell the compiler where imports beginning with `forge-std/` and `@openzeppelin/contracts/` live.

Your project now has this structure:

```text
nft-mood-contract/
  foundry.toml
  remappings.txt
  src/
  test/
  lib/
    forge-std/
    openzeppelin-contracts/
```

Run `forge build`. With the empty project it reports that there is nothing to compile. On the next page we will add the first contract and run its first test.

## 3. Prepare the Ownables tools

Follow [SDK setup](../sdk.md) to install and configure the SDK. From its `ownables-sdk` directory, install the JavaScript dependencies and the Rust toolchain:

```bash
yarn install
yarn rustup
```

The SDK will build the Rust Ownable into WebAssembly and package it with the widget. Keep two terminal tabs: one in `nft-mood-contract`, one in `ownables-sdk`. Each page says which project it uses.

## Follow the tutorial

| Part | Build | Check |
| --- | --- | --- |
| [An NFT and its holder](nft-contract.md) | Deployment, minting and transfer | Issuer and holder tests |
| [Publish a mood event](public-events.md) | Deterministic subject and `setMood` | Event payload and authorization tests |
| [Pay the event fee](fees.md) | EQTY sponsorship and two ETH modes | Treasury, payment and rollback tests |
| [Build the Ownable](ownable.md) | NFT binding, mood state and replay | Rust event-processing tests |
| [Build the widget](widget.md) | Render state and request an NFT call | State, buttons and confirmed calls |
| [Deploy and use it](deployment.md) | Base Sepolia deployment and issuance | Change the mood and transfer the NFT |

For the final page, prepare an issuer account and two holder accounts, Alice and Bob, on Base Sepolia. The issuer needs test ETH for deployment and EQTY to fund event fees. Both holders need test ETH for transaction gas. Configure the SDK and Hub for the same Base Sepolia RPC and Anchor deployment using the [SDK environment settings](../sdk.md#environment-variables). The Hub must allow the SDK origin through CORS and run its Base Sepolia indexer.

[Recover an interrupted flow](recovery.md) covers cancellation, retry and failed requests after completing the normal flow.
