---
sidebar_label: NFT Ownables (draft)
---

# An Ownable for an NFT

Build an Ownable companion for an existing ERC-721 token. Alice owns the NFT, creates its companion, and transfers the NFT to Bob. Bob should receive the same Ownable, with its published state and history intact. Transferring the NFT through another wallet should produce the same result.

**Draft:** the NFT reference is supported today; the complete ownership and transfer flow below still needs implementation. Steps 1 and 2 are usable preparation. Step 3 identifies the first blocker. Later steps describe the intended tutorial and its expected results, not existing wallet controls.

## Before you start

- Set up the [Ownables SDK](sdk.md) and its Base Sepolia Hub/indexer connection.
- Use SDK source containing the NFT restoration and `ownable-std` / `ownable-std-macros` 0.13.0 or later.
- Have an ERC-721 token on Base Sepolia that Alice owns, plus Alice's and Bob's wallets. Alice needs test ETH to send the NFT and pay any Ownable anchoring costs.
- Know the NFT contract address and token ID. This example uses a token ID below `2^128`, the current Rust reference type's limit.
- Use non-sensitive demo content. The current Hub bundle endpoint does not enforce NFT-owner-only downloads.

The NFT stays in Alice's or Bob's wallet. This example uses no escrow, NFT locking, or wrapping contract.

## 1. Identify the NFT and its owner

Run the following from the SDK directory, where `viem` is already a dependency. Set your RPC URL and replace the example contract address and token ID with your own:

```bash
export NFT_RPC_URL='REPLACE_WITH_YOUR_BASE_SEPOLIA_RPC_URL'
export NFT_CONTRACT_ADDRESS='REPLACE_WITH_YOUR_ERC721_ADDRESS'
export NFT_TOKEN_ID='17'
```

Read the collection and owner at the same observed block:

```bash
node --input-type=module <<'JS'
import { createPublicClient, getAddress, http, parseAbi } from 'viem';
import { baseSepolia } from 'viem/chains';

const address = getAddress(process.env.NFT_CONTRACT_ADDRESS);
const tokenId = BigInt(process.env.NFT_TOKEN_ID);
if (tokenId < 0n || tokenId >= (1n << 128n)) {
  throw new Error('Use a token ID supported by the current Ownable NFT reference.');
}
const client = createPublicClient({
  chain: baseSepolia,
  transport: http(process.env.NFT_RPC_URL),
});
const chainId = await client.getChainId();
if (chainId !== baseSepolia.id) throw new Error('Expected Base Sepolia.');
const blockNumber = await client.getBlockNumber();
const abi = parseAbi([
  'function supportsInterface(bytes4 interfaceId) view returns (bool)',
  'function ownerOf(uint256 tokenId) view returns (address)',
]);
const isErc721 = await client.readContract({
  address, abi, functionName: 'supportsInterface', args: ['0x80ac58cd'], blockNumber,
});
if (!isErc721) throw new Error('The collection does not advertise ERC-721 support.');
const owner = await client.readContract({
  address, abi, functionName: 'ownerOf', args: [tokenId], blockNumber,
});
console.log(JSON.stringify({
  nft: { network: `eip155:${chainId}`, address, id: tokenId.toString(), lock_service: null },
  owner,
  observedBlock: blockNumber.toString(),
}, null, 2));
JS
```

Check that `owner` is Alice's address. Keep the printed NFT reference and block number. This read is a diagnostic observation; it does not create an authenticated Ownable binding.

The NFT is identified by the combination of network, contract address, and token ID. Its title, image, and `tokenURI` are display information. The ownership interfaces and transfer event are defined by [ERC-721](https://eips.ethereum.org/EIPS/eip-721).

## 2. Build the companion package

Copy and build the basic starter:

```bash
yarn ownables:copy basic nft-companion
yarn ownables:build nft-companion
```

This creates `ownables/nft-companion.zip`. The starter already accepts an optional `nft` reference, stores it, and returns it from `get_info`. Its initial owner is still the account signing creation, and its private `transfer` handler still changes that owner independently of the NFT.

Inspect the generated `instantiate_msg.json` and `info_response.json` schemas. Both should include `nft`. The expected reference has this shape, using the actual values printed in step 1:

```json
{
  "nft": {
    "network": "eip155:84532",
    "address": "REPLACE_WITH_YOUR_ERC721_ADDRESS",
    "id": "17",
    "lock_service": null
  }
}
```

This is a fragment of an instantiate message, not a complete message or a package-wide setting. Each issued Ownable needs its own reference. The legacy `lock_service` field is unused in this tutorial.

## 3. Issue a companion bound to Alice's NFT

**Current blocker:** the normal SDK issue flow calls `create(pkg, progress)`, which constructs the signed instantiate event without an NFT reference. Although the lower-level builder can construct a message containing `nft`, the wallet does not expose a binding flow.

The intended step is to choose the NFT from step 1 when issuing the companion. Before treating it as NFT-owned, the system must establish that Alice can create this binding and define which Ownable is the companion for this token. An arbitrary NFT reference supplied by a caller is not ownership evidence.

Expected result: the signed creation event contains the reference, `get_info` returns it, and the companion's owner agrees with the verified NFT owner. Keep its Ownable ID for the remaining steps.

## 4. Publish the companion for the next owner

Publish the companion to the Hub before transferring the NFT. Confirm that the signed event chain, package, and required state are available and verified there.

Expected result: Bob can recover the companion even if Alice's wallet is offline after the sale. The ordinary issue flow does not currently upload a newly forged Ownable to the Hub automatically.

This tutorial transfers the latest published state. State or files that remain only on Alice's device cannot be recovered from an NFT transaction. Applications with later state changes also need a publication policy.

## 5. Transfer the NFT from the Ownables wallet

The intended **Transfer** action submits ERC-721 `safeTransferFrom(Alice, Bob, tokenId)` to the referenced NFT contract. Alice confirms that NFT transaction in her wallet.

Expected result, after confirmation and synchronization:

1. `ownerOf(tokenId)` returns Bob.
2. The companion retains its Ownable ID, package, and published history.
3. The companion's effective owner is Bob in both wallet and Hub.
4. Alice cannot change ownership by signing a private Ownable transfer.

**Current blocker:** the SDK always executes a private Ownable `transfer`. The starter has no NFT ownership handler. Routing the button alone would leave an independent private ownership path available.

An unsuccessful or rejected NFT transaction must leave ownership unchanged. A successful NFT transfer whose Hub synchronization is pending must be shown as pending synchronization, without falling back to a private transfer.

## 6. Repeat the transfer outside the Ownables wallet

Have Bob transfer the NFT back to Alice through a separate ERC-721 wallet. Close the Ownables wallet during the transaction, then reopen it.

Expected result: the companion follows the confirmed NFT transfer and retains the same identity and published state. The transaction sender may be an approved operator; the NFT's resulting owner is the recipient, not necessarily the sender.

**Current blocker:** Hub indexing currently reads the configured Anchor contract's `Anchored` and `PublicEvent` logs. A normal ERC-721 `Transfer` log comes from the NFT contract and does not enter that pipeline. Calling Anchor from a wallet with a claimed transfer payload is not a substitute for verifying the NFT transfer.

Supporting existing collections therefore needs verified NFT ownership evidence, a replayable ownership update, and catch-up when a wallet was offline. The mechanism is still to be designed.

## 7. Open the companion as its new owner

Open Alice's wallet after the external transfer and find the existing companion through the Hub. Download it and check the same Ownable ID, package, and published history.

**Current blocker:** recipient discovery uses the Hub's persisted Ownable owner state. NFT indexing, ownership replay, and the NFT-to-Ownable lookup must be connected before this discovery flow can follow an external transfer automatically.

The complete tutorial is ready when both transfer paths work, the old owner cannot change the NFT-derived ownership, failed transactions preserve ownership, and an offline recipient can recover the published companion. Until then, storing an NFT reference demonstrates association only.
