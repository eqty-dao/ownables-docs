---
sidebar_label: Deploy and use it
---

# Deploy and use it

We have tested the NFT contract locally, tested Ownable replay and built the widget. Now we will connect them on Base Sepolia, using the real Anchor and Hub.

Keep the Solidity terminal in `nft-mood-contract` and the SDK terminal in `ownables-sdk`.

## 1. Check the environment

Run the contract tests one last time from `nft-mood-contract`:

```bash
forge test -vv
```

Expect seventeen passing tests. From `ownables-sdk`, run the replay tests and build the package:

```bash
cargo test --manifest-path ownables/Cargo.toml -p ownable-nft-mood --lib
yarn ownables:build nft-mood
yarn dev
```

Open the SDK URL printed by Vite. Its RPC, Anchor and Hub configuration must refer to the same Base Sepolia environment. The RPC must serve historical contract code. Set the Hub's `INDEXER_LOG_BLOCK_RANGE` to fit the RPC's log query limit (200 blocks for the public Base Sepolia RPC). The Hub must allow that SDK origin through CORS, enable recipient discovery, and run its Base Sepolia indexer, as described in [SDK setup](../sdk.md#environment-variables).

You can also use the [public SDK demo](https://demo.ownables.me/) with the [public Hub](https://hub.ownables.me/). Connect your wallet on Base Sepolia and upload the ZIP you build below. The public Hub provides discovery for verified Base Sepolia NFT Ownables.

Use three roles throughout this page: the **issuer** deploys and issues, **Alice** starts as holder, and **Bob** receives the NFT. The issuer signs the contract deployment and the Ownable issuance with the same account. This allows the wallet to verify their provenance automatically.

## 2. Deploy the NFT contract

Set the Base Sepolia RPC and the Anchor and EQTY addresses from the same environment used by the SDK. Set Alice's address as well:

```bash
export BASE_SEPOLIA_RPC_URL="https://YOUR_BASE_SEPOLIA_RPC"
export ANCHOR_ADDRESS="0xYOUR_ANCHOR_ADDRESS"
export EQTY_ADDRESS="0xYOUR_EQTY_ADDRESS"
export ALICE_ADDRESS="0xALICE_ADDRESS"
```

Deploy directly from the issuer account. `--interactive` prompts for its private key locally:

```bash
forge create src/MoodNFT.sol:MoodNFT \
  --rpc-url "$BASE_SEPOLIA_RPC_URL" --interactive --broadcast \
  --constructor-args "$ANCHOR_ADDRESS" "$EQTY_ADDRESS"
```

Copy the reported **Deployed to** address:

```bash
export NFT_ADDRESS="0xDEPLOYED_MOOD_NFT_ADDRESS"
```

Keep the deployed address for forging. The contract exists now; we will mint the NFT after the Ownable has calculated its ID.

## 3. Forge the Ownable

Build the package:

```bash
yarn ownables:build nft-mood
```

Open the SDK wallet with the **issuer account**, the account that deployed `MoodNFT`:

1. Click **Issue an Ownable**, then **Upload package**.
2. Select `ownables/nft-mood.zip`, then **NFT Mood**.
3. On **Link to NFT**, check that the connected network is **Base Sepolia** and enter `NFT_ADDRESS`.
4. Enter Alice's address as **NFT recipient** and click **Forge and mint**.
5. Sign the Ownable issuance and confirm its anchoring transaction. Its contract calculates the NFT ID and returns it through `get_info`.
6. Wait while the wallet saves the Ownable and publishes its package and initial history to the Hub.
7. The wallet checks whether the NFT exists. For this fresh instance it asks you to confirm `MoodNFT.mint(ALICE_ADDRESS, NFT_ID)`.
8. Review the mint details and click **Continue to wallet**. Confirm the mint transaction as the issuer. Wait for the wallet to verify the receipt and show the NFT as minted to Alice.

The wallet checks the deployment signer automatically. Its forge flow reads the calculated token ID directly from the Ownable, resolves the declared mint method, and constructs the mint transaction. The confirmation shows the NFT contract, recipient, calculated ID and network fee.

For this instance, `get_info` returns the following shape, with the real addresses substituted:

```json
{
  "issuer": "0xISSUER_ADDRESS",
  "ownable_type": "nft-mood",
  "nft": {
    "network": "eip155:84532",
    "address": "0xDEPLOYED_MOOD_NFT_ADDRESS",
    "id": "CALCULATED_UINT256_TOKEN_ID"
  }
}
```

The signed instantiate message contains the NFT network and contract address. The Ownable contract calculates `nft.id` itself from `msg.ownable_id`; the caller supplies no token ID.

## 4. Check the forged instance

The mint confirmation shows the calculated **Token ID**. Save it for the transfer exercise. After minting, the Ownable detail shows Alice as **NFT holder**. The NFT ID in the confirmed mint matches the value returned by the forged Ownable.

The wallet derives the current holder from the NFT contract. The Ownable's metadata keeps its issuer and NFT reference, while its application state keeps the mood.

For this successful forge, the package and initial history are already on the Hub. This will let Bob open the same Ownable after the transfer later in this guide.

## 5. Fund the event fees and change the mood

The default fee mode is `Eqty`. Fund the NFT contract from the issuer's EQTY balance. First quote the fee for one event:

```bash
cast call "$ANCHOR_ADDRESS" "quoteEqtyCost(uint256)(uint256)" 1 \
  --rpc-url "$BASE_SEPOLIA_RPC_URL"
```

Copy its integer result into `EVENT_FEE`, using raw token units. Calculate a budget for 100 clicks:

```bash
export EVENT_FEE="COPIED_INTEGER_FEE"
export FUNDING_AMOUNT="$(python3 -c 'import os; print(int(os.environ["EVENT_FEE"]) * 100)')"
cast send "$EQTY_ADDRESS" "transfer(address,uint256)" "$NFT_ADDRESS" "$FUNDING_AMOUNT" \
  --rpc-url "$BASE_SEPOLIA_RPC_URL" --interactive
```

1. Connect the SDK wallet as **Alice** and open the NFT's Ownable.
2. Click **☀️**, review the payment, click **Continue to wallet**, and approve `MoodNFT.setMood(NFT_ID, 3)` in the wallet.
3. The transaction sends **0 ETH** to `MoodNFT`, apart from the network gas fee.
4. Wait for the emoji to change from 😐 to 🙂.
5. Open **More information** to see a `set_mood` public event whose source is `NFT_ADDRESS`.
6. Refresh and reopen the same Ownable. Its mood remains 🙂, reconstructed from its event history.

The contract approves the quoted EQTY fee from its own treasury. If the treasury runs out, the request reverts and the mood stays unchanged.


## 6. Try the other payment modes

Use the issuer account for `setFees`. The widget stays the same: the host reads `quoteRequest()` and shows the payment before asking for a signature.

### Let the holder pay the Anchor fee in ETH

Select mode `1`:

```bash
cast send "$NFT_ADDRESS" "setFees(uint8,uint256)" 1 0 \
  --rpc-url "$BASE_SEPOLIA_RPC_URL" --interactive
```

Click the widget again as Alice. The transaction sends the quoted ETH fee to the NFT contract, which forwards that fee to Anchor. This requires Anchor's ETH payment path to be configured. With a zero ETH quote, Anchor uses its zero-value payment path, so keep the EQTY treasury funded if its EQTY fee is nonzero.

### Keep ETH revenue and pay the event fee in EQTY

Select mode `2` with a request price of `0.000001 ETH`, expressed in wei:

```bash
cast send "$NFT_ADDRESS" "setFees(uint8,uint256)" 2 1000000000000 \
  --rpc-url "$BASE_SEPOLIA_RPC_URL" --interactive
```

Click the widget as Alice. The NFT contract keeps the request payment and pays Anchor from its EQTY treasury. Gas remains a separate ETH expense for Alice in every mode.

Withdraw collected revenue to an address chosen by the issuer:

```bash
export REVENUE_ADDRESS="0xREVENUE_RECIPIENT"
cast send "$NFT_ADDRESS" "withdrawRevenue(address)" "$REVENUE_ADDRESS" \
  --rpc-url "$BASE_SEPOLIA_RPC_URL" --interactive
```

Return to sponsored event fees before the transfer exercise:

```bash
cast send "$NFT_ADDRESS" "setFees(uint8,uint256)" 0 0 \
  --rpc-url "$BASE_SEPOLIA_RPC_URL" --interactive
```

## 7. Transfer the NFT and keep the mood

1. Connect as Alice, select **Transfer** on the NFT Ownable, and enter Bob's address.
2. Confirm the ERC-721 `safeTransferFrom(Alice, Bob, NFT_ID)` transaction.
3. Open a separate browser profile with an empty Ownables wallet, connect as Bob, select the Ownable from his available assets, and click **Import from Hub**.
4. Check that its mood is unchanged, then use **☁️** to change it.
5. Reconnect as Alice. Her controls are disabled and `setMood` from her account now reverts.

The wallet transfers the NFT. The Hub refreshes availability from NFT ownership. Bob's fresh wallet discovers the association and loads the already-published Ownable package and history from the Hub. Its issuer, NFT binding and mood history remain the same.

To test a transfer outside the Ownables wallet, send the NFT back with `cast`, signing as **Bob**:

```bash
export BOB_ADDRESS="0xBOB_ADDRESS"
export NFT_ID="TOKEN_ID_OF_THE_FIRST_INSTANCE"
cast send "$NFT_ADDRESS" "safeTransferFrom(address,address,uint256)" \
  "$BOB_ADDRESS" "$ALICE_ADDRESS" "$NFT_ID" \
  --rpc-url "$BASE_SEPOLIA_RPC_URL" --interactive
```

Refresh the SDK wallet as Alice. She can use the widget again. The wallet reads the NFT's current holder, while the Ownable replays its application events.

You have now exercised the same ownership, event and fee behavior first in local tests and then through the NFT, Ownable and widget together.

To exercise cancellation, interruption and failed requests with this same example, continue with [Recover an interrupted flow](recovery.md).
