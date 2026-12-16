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

Expect nineteen passing tests. From `ownables-sdk`, run the replay tests and build the package:

```bash
cargo test --manifest-path ownables/Cargo.toml -p ownable-nft-mood --lib
yarn ownables:build nft-mood
yarn dev
```

Open the SDK URL printed by Vite. Its RPC, Anchor and Hub configuration must refer to the same Base Sepolia environment. The Hub must allow that SDK origin through CORS and run its Base Sepolia indexer, as described in [SDK setup](../sdk.md#environment-variables).

Use three roles throughout this page: the **issuer** deploys and issues, **Alice** starts as holder, and **Bob** receives the NFT. The issuer signs the contract deployment and the Ownable issuance with the same account. This allows the wallet to verify their provenance automatically.

## 2. Deploy and mint NFT #17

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

Mint token #17, signing with the same issuer account:

```bash
cast send "$NFT_ADDRESS" "mint(address,uint256)" "$ALICE_ADDRESS" 17 \
  --rpc-url "$BASE_SEPOLIA_RPC_URL" --interactive
```

Check its holder:

```bash
cast call "$NFT_ADDRESS" "ownerOf(uint256)(address)" 17 \
  --rpc-url "$BASE_SEPOLIA_RPC_URL"
```

The result should be Alice's address. Keep these environment variables for the later Solidity commands.


The deployment command uses the two-argument constructor we added on the fees page. A Base Sepolia transaction now creates the actual collection; the local test fixture remains a separate environment.

## 3. Issue and bind the Ownable

Build the package:

```bash
yarn ownables:build nft-mood
```

Open the SDK wallet with the **issuer account**, the account that deployed `MoodNFT`:

1. Click **Issue an Ownable**, then **Upload package**.
2. Select `ownables/nft-mood.zip`, then **NFT Mood**.
3. Choose **Link to NFT**.
4. Select **Base Sepolia**, enter the `NFT_ADDRESS`, and set token ID to **17**.
5. Issue the Ownable and publish its package and initial event chain to the Hub.
6. Open **More information** and copy the **Public event subject ID**.

The wallet checks the deployment signer automatically. The issuer signs the Ownable issuance; Alice holds the NFT.

For this instance, `get_info` returns the following shape, with the real addresses substituted:

```json
{
  "issuer": "0xISSUER_ADDRESS",
  "ownable_type": "nft-mood",
  "nft": {
    "network": "eip155:84532",
    "address": "0xDEPLOYED_MOOD_NFT_ADDRESS",
    "id": "17",
    "lock_service": null
  }
}
```

The `nft` value is part of the signed instantiate message, which authenticates the association.

In the Solidity project terminal, bind the copied subject using the issuer account:

```bash
export SUBJECT_ID="0xCOPIED_32_BYTE_PUBLIC_EVENT_SUBJECT"
cast send "$NFT_ADDRESS" "bind(uint256,bytes32)" 17 "$SUBJECT_ID" \
  --rpc-url "$BASE_SEPOLIA_RPC_URL" --interactive
```

Copy the subject ID exactly, including `0x`. It identifies the Ownable's event stream.


Check the on-chain association from the Solidity terminal:

```bash
cast call "$NFT_ADDRESS" "subjects(uint256)(bytes32)" 17 \
  --rpc-url "$BASE_SEPOLIA_RPC_URL"
```

It should equal the copied subject. This completes the connection in both directions: the signed Ownable identifies the NFT, and the NFT routes application events to that Ownable's subject.

## 4. Fund the event fees and change the mood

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
2. Click **☀️** and approve `MoodNFT.setMood(17, 3)` in the wallet.
3. The transaction sends **0 ETH** to `MoodNFT`, apart from the network gas fee.
4. Wait for the emoji to change from 😐 to 🙂.
5. Open **More information** to see a `set_mood` public event whose source is `NFT_ADDRESS`.
6. Refresh and reopen the same Ownable. Its mood remains 🙂, reconstructed from its event history.

The contract approves the quoted EQTY fee from its own treasury. If the treasury runs out, the request reverts and the mood stays unchanged.


If the transaction reverts, inspect the reason: `Only NFT holder` means the signing account differs from `ownerOf(17)`; `Not bound` means the subject still needs binding; `Fund EQTY treasury` means the NFT balance is below the current event fee. If the receipt succeeds while the emoji is still unchanged, check Hub indexing and the public event's subject and source in **More information**.

## 5. Try the other payment modes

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

## 6. Transfer the NFT and keep the mood

1. Connect as Alice, select **Transfer** on the NFT Ownable, and enter Bob's address.
2. Confirm the ERC-721 `safeTransferFrom(Alice, Bob, 17)` transaction.
3. Connect as Bob and open the same Ownable from his NFT inventory.
4. Check that its mood is unchanged, then use **☁️** to change it.
5. Reconnect as Alice. Her controls are disabled and `setMood` from her account now reverts.

The wallet transfers the NFT. Bob loads the already-published Ownable history from the Hub. Its issuer, NFT binding and mood history remain the same.

To test a transfer outside the Ownables wallet, send the NFT back with `cast`, signing as **Bob**:

```bash
export BOB_ADDRESS="0xBOB_ADDRESS"
cast send "$NFT_ADDRESS" "safeTransferFrom(address,address,uint256)" \
  "$BOB_ADDRESS" "$ALICE_ADDRESS" 17 \
  --rpc-url "$BASE_SEPOLIA_RPC_URL" --interactive
```

Refresh the SDK wallet as Alice. She can use the widget again. The wallet reads the NFT's current holder, while the Ownable replays its application events.

You have now exercised the same ownership, event and fee behavior first in local tests and then through the NFT, Ownable and widget together.
