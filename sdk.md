# SDK

`ownables-sdk` is a development kit for Ownables. It includes the Ownables SDK wallet as a web application and a local setup to build Ownables packages.

The SDK wallet is used to connect a wallet account, import or create Ownables, run widget actions, publish public events, and manage transfer and consume flows. The same repository also contains Ownable projects under `ownables/` and build tooling that produces zip packages from those projects.

## Requirements

- Node.js 20+
- Yarn 4
- Rust toolchain and `wasm32-unknown-unknown` target if you want to build Ownables locally

## Install steps

Clone and install in `../ownables-sdk`.

```bash
cd ../ownables-sdk
yarn install
```

The wallet works with installed browser wallets such as MetaMask without extra configuration. To also enable WalletConnect and the full list of popular wallets, create a `.env` file in the SDK root and set a WalletConnect Project ID:

```dotenv
VITE_WALLETCONNECT_PROJECT_ID=your_project_id
```

You can create a project at [WalletConnect](https://walletconnect.network/).

If you plan to build Ownables from source:

```bash
yarn rustup
yarn ownables:build
```

This builds Ownables in the `ownables/` workspace and generates package zips like `ownables/*.zip` that you can import in the wallet.

## Running the SDK wallet

```bash
cd ../ownables-sdk
yarn start
```

Open the local URL printed by Vite.

## Tutorials

- [My First Ownable](my-first-ownable.md)
- [Public Events](public-events.md)

### Environment variables

You can configure the Hub and Base endpoints via the `.env` file.

For the Public Events tutorial on Base Sepolia, configure:

- `VITE_BASE_SEPOLIA_RPC_URL`: the RPC endpoint used by the wallet
- `VITE_BASE_SEPOLIA_ANCHOR_ADDRESS`: the deployed Anchor contract address. The current Base Sepolia deployment (`0xe518BB784B8cB17e6F16e445A9275A16d61700b5`) is listed under [Deployed addresses](https://github.com/eqty-dao/eqty-contracts#deployed-addresses) in `eqty-contracts`
- `VITE_HUB`: the Hub URL, used to track indexed public events

Use the Anchor deployment and RPC network that match the Hub's Base Sepolia configuration. Restart the SDK after changing `.env`.

The Hub must allow your SDK's exact origin through CORS. For a local SDK at `http://localhost:3000`, set `CORS_ORIGINS=http://localhost:3000` on your Hub. `localhost` and `127.0.0.1` are different origins, and the port must match too. The hosted demo Hub does not allow arbitrary local origins; use your own Hub for local development.

Run the Hub's indexer against Base Sepolia as well. A healthy Hub without an active indexer cannot confirm new public events.

Choose a Hub RPC that supports `eth_getLogs` requests spanning 2,000 blocks. The public `https://sepolia.base.org` endpoint rejected ranges above 200 blocks during testing, which prevents the current Hub indexer from catching up. Also check that your wallet RPC accepts requests from the browser. `https://base-sepolia-rpc.publicnode.com` worked for both checks during testing.

`VITE_WALLETCONNECT_PROJECT_ID` is optional, both locally and when hosting the SDK wallet. Without it, the wallet only supports installed browser wallets.
