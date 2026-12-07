---
sidebar_label: NFT Ownables (draft)
---

# An NFT-owned Ownable with contract actions

Create an Ownable whose ownership comes from an ERC-721 token. Its widget calls the NFT contract to change a mood. The NFT contract checks the caller, pays an event fee, and publishes a public event that updates the Ownable.

**Design draft:** this is the intended tutorial, incorporating the NFT ownership and payment model. The NFT integration contract, ownerless Ownable mode, issuer verifier and guarded widget-call bridge still need implementation. The snippets below describe proposed interfaces or expected data, not a runnable integration supplied by the current SDK.

## The three participants

- **Issuer** deploys the NFT contract and issues the Ownable. The wallet automatically matches the signed Ownable issuer to the signer of the NFT contract deployment transaction.
- **Alice** initially holds token 17. She uses the widget and can transfer the NFT.
- **Bob** receives token 17 and becomes the Ownable's effective owner automatically.

For this tutorial, NFT issuer means the signer of the NFT contract deployment transaction. Token ownership and transfer follow [ERC-721](https://eips.ethereum.org/EIPS/eip-721). A contract's reported `owner()` is not used to establish its issuer.

Use Base Sepolia, non-sensitive example content and the [SDK setup](sdk.md) with its Hub and Anchor indexer. Keep transaction gas separate from the event fee: paying the event fee in EQTY does not itself sponsor the user's ETH gas.

## 1. Prepare an issuer-controlled NFT contract

The first example uses a known, non-upgradeable ERC-721 integration contract deployed by Issuer. Mint token 17 to Alice. The contract needs:

- A verifiable deployment transaction signed by the same issuer as the Ownable.
- A verified association between the token and its Ownable subject.
- A proposed `setMood(tokenId, mood)` method that checks the current holder and validates the mood.
- A configured Anchor and explicit event-fee payment mode.
- An EQTY treasury and the ability to approve Anchor to collect its event fees.

The contract does not need to store the mood itself. It publishes the authorized input; the Ownable derives its mood from the resulting public events.

This integration contract is a missing tutorial component. A generic existing ERC-721 does not automatically implement these application methods.

## 2. Build an Ownable with NFT-derived ownership

Start the package from the basic starter:

```bash
yarn ownables:copy basic nft-mood
yarn ownables:build nft-mood
```

These existing commands build the current starter, which still has its own owner and private transfer method. The NFT-specific starter required by this tutorial must remove that competing ownership path and accept the NFT contract's verified mood events.

The proposed `get_info` result is:

```json
{
  "issuer": "VERIFIED_ISSUER_ADDRESS",
  "ownable_type": "nft_mood",
  "nft": {
    "network": "eip155:84532",
    "address": "BOUND_NFT_CONTRACT_ADDRESS",
    "id": "17"
  }
}
```

There is no `owner`. The wallet and Hub resolve the effective holder from the NFT contract's `ownerOf(17)`. The Ownable does not mirror it in storage or need an owner-update public event. Ordinary standalone Ownables retain their own direct ownership.

The existing Rust NFT reference uses `Uint128`; general ERC-721 support needs the full `uint256` token-ID range. Token 17 fits the current representation while that change is designed.

## 3. Issue, verify and publish the binding

Issuer signs creation of the Ownable with its NFT reference. Alice does not become the issuer just because she holds the token.

The wallet and Hub automatically verify that the signed Ownable issuer equals the signer of the NFT contract deployment transaction. The confirmed transaction and receipt must correspond to the referenced contract on the referenced chain. Contract-returned `owner()` or `issuer()` values are not accepted as substitutes.

This tutorial uses direct deployment. Factory-created contracts need explicit deployment provenance support; the factory address or signer of an unrelated transaction must not be guessed as the issuer.

The issuer check runs in the background. The user does not need to find deployment evidence, inspect ownership history or approve a separate issuer-trust dialog. A deployment transaction hash can be supplied as a lookup hint, but the wallet/Hub verify it rather than trusting the supplied value. Missing evidence does not enable widget writes.
Publish the initial package, signed chain and necessary state to the Hub. This lets a future holder recover the companion while the previous holder is offline. Unpublished files or private state on the seller's device cannot be recovered from an NFT transaction.

Current gaps: the normal issue flow does not pass NFT identity into creation, the binding verifier does not exist, and forging does not automatically publish the new Ownable to the Hub.

## 4. Fund sponsored event fees

Load EQTY into the NFT contract's treasury and authorize Anchor to collect the required event fees from that treasury. Configure a fee ceiling and bounded sponsor usage in the NFT integration.

Funding the NFT means funding its contract treasury in this example. Separate budgets per token ID require explicit accounting; a shared ERC-20 balance does not provide per-token isolation.

Alice should not need to approve spending her EQTY for a sponsored request. She still needs ETH gas for her transaction unless a separate gas-sponsorship mechanism is added.

## 5. Request the mood action from the widget

The widget requests a declared action. This is a proposed bridge message, not an API available in the current SDK:

```json
{
  "type": "contract_call",
  "ownable_id": "CURRENT_OWNABLE_ID",
  "request_id": "UNIQUE_REQUEST_ID",
  "action": "set_mood",
  "args": { "mood": 3 }
}
```

The wallet host resolves the NFT address, chain and token ID from the verified binding. It validates `set_mood` against the authenticated action policy, supplies token 17, checks the mood range, obtains the applicable price, and constructs the transaction.

For this sponsored example, the permitted ETH value sent to the NFT contract is zero. A wallet-controlled confirmation shows the NFT contract, action, token, value and gas. The widget cannot replace the recipient contract or request a larger payment.

Issuer matching is automatic provenance verification. The host also enforces permitted targets, methods, arguments, value and approvals without asking the user to configure those rules. Generic signing, token approvals, unrestricted executors and opaque multicalls are outside this widget grant. Transferring the NFT uses a separate wallet-owned action with an explicitly confirmed recipient.

Calls to additional contracts must pass the same deployment-signer check and the host action policy. A widget cannot redirect the request to an unrelated token contract, for example to transfer LINK from the connected wallet. The host does not create token approvals or expose arbitrary signing for that purpose. A contract with a pre-existing token allowance can still spend within that allowance through its own code; issuer matching alone is not a universal safety guarantee.

## 6. Publish and replay the action

Alice confirms a call to the NFT contract's proposed mood method. At execution time, the NFT contract checks that Alice is the current holder and that the request satisfies its action and payment rules. It then calls Anchor to publish the event for the bound Ownable.

The existing Anchor records its caller as the public-event `source`. Here that is the NFT contract. The Ownable accepts the expected mood event from that contract and applies the new mood. It does not update an owner field.

The wallet and Hub verify the configured Anchor, chain, subject, NFT source, token and event identity before applying the event. An EOA calling Anchor directly with an equivalent payload has a different source and must not be accepted as the NFT application's state change.

A failed transaction produces no accepted mood update. A successful transaction awaiting indexing is shown as pending synchronization, without creating a replacement private event.

## 7. Choose how requests are priced

All three models use the same event path:

| Model | ETH value sent by the user to the NFT contract | Payment from NFT contract to Anchor | ETH retained by the NFT contract |
|---|---|---|---|
| Sponsored event | Zero | EQTY treasury funds the event fee | Zero |
| ETH-funded event | Quoted ETH event fee plus any declared service price | Required ETH event fee | The service component |
| ETH revenue, EQTY event | Declared request price | EQTY treasury funds the event fee | The request price |

Transaction gas is additional to the values in this table. The user must approve the actual ETH value and pricing must remain within explicit limits.

The current Anchor burns EQTY from its caller when the call sends no ETH and an EQTY fee is configured. Positive ETH selects its ETH path, which forwards all received ETH to Redeem. To keep service revenue, the NFT contract forwards only the required event fee, or sends no ETH to Anchor and pays in EQTY.

An empty sponsored treasury must not silently switch to a user-funded payment. Fee quotes and ceilings must also be checked at execution time.

## 8. Transfer the NFT and open the same Ownable

Transfer token 17 from Alice to Bob using the wallet's NFT transfer action. It submits the NFT contract's `safeTransferFrom` transaction, with no private Ownable ownership transfer.

After confirmation, `ownerOf(17)` returns Bob. The wallet and Hub use that result for the effective holder and recipient discovery. The Ownable keeps its identity, package and mood history; no owner-update public event is necessary.

Bob opens the published companion and uses the same mood action. The NFT contract rejects later holder-only requests from Alice, even if her wallet has stale cached information.

Finally transfer token 17 back to Alice through an external ERC-721 wallet while the Ownables wallet is closed. Reopening must resolve the new holder and recover the same published companion. Standard NFT transfer indexing may refresh discovery and caches; it does not create an owner field in the Ownable runtime.

## Completion checks

The tutorial is ready to run when:

- NFT-mode `get_info` has no owner field or hidden owner-based authorization path.
- Issuer/binding provenance is verified consistently by wallet and Hub.
- The guarded widget call reaches the NFT contract and the resulting Anchor event has the NFT contract as source.
- Mood updates replay without ownership synchronization events.
- The three fee modes show the correct ETH value, retained revenue and EQTY debit.
- Undeclared targets, approvals and payments are rejected by the host.
- An external NFT transfer changes the effective holder and recipient discovery while preserving the published companion.

Owner-exclusive content access is a separate policy. The current Hub bundle endpoint does not enforce NFT-holder-only downloads, and ownership changes cannot revoke bytes a previous holder has already downloaded.
