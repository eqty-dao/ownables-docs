---
sidebar_label: NFT Ownables
---

# NFT Ownables

This guide walks through creating an NFT with an Ownable mood widget, based on `ownables/basic`.

We build the emoji widget again. Its buttons call an ERC-721 contract on Base Sepolia. That contract checks who owns the NFT, pays the Anchor fee, and publishes a public event. The Ownable processes the event to update its mood.

The NFT determines ownership. Transferring it also transfers control of the widget, without a private Ownable transfer or an owner-update event.

## Prerequisites

- The [SDK](sdk.md) is set up in `ownables-sdk`, with dependencies installed using `yarn install` and Rust configured using `yarn rustup`.
- The SDK uses a Base Sepolia RPC, Anchor contract, and Hub, following the [SDK setup](sdk.md#environment-variables). The Hub allows the SDK origin through CORS and runs its Base Sepolia indexer.
- [Foundry](https://getfoundry.sh/) is installed, providing `forge` and `cast`.
- An issuer account has Base Sepolia ETH for deployment and EQTY for event fees.
- Two holder accounts, Alice and Bob, have Base Sepolia ETH for gas.

[My First Ownable](my-first-ownable.md) introduces widgets and state. [Public Events](public-events.md) introduces the Anchor event flow. You don't need their projects or existing Ownables.

Use the issuer account to deploy the NFT contract and issue the Ownable. Alice will receive NFT #17. These accounts can be different: the issuer creates the asset, while the NFT holder controls it.

Run the Ownable commands from `ownables-sdk`. Keep the Solidity project in a separate `nft-mood-contract` directory.

## 1. Create the NFT contract

Create a Solidity project and install OpenZeppelin:

```bash
forge init --empty --no-git nft-mood-contract
cd nft-mood-contract
forge install OpenZeppelin/openzeppelin-contracts@v5.1.0 --no-git
```

Add this line to `remappings.txt`:

```text
@openzeppelin/contracts/=lib/openzeppelin-contracts/contracts/
```

Create `src/MoodNFT.sol`:

```solidity
// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {ERC721} from "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

interface IAnchor {
    function emitPublicEvent(
        bytes32 subjectId, string calldata eventType, bytes calldata data
    ) external payable;
    function quoteEqtyCost(uint256 count) external view returns (uint256);
    function quoteEthCost(uint256 count) external view returns (uint256);
}

contract MoodNFT is ERC721, ReentrancyGuard {
    using SafeERC20 for IERC20;

    enum FeeMode { Eqty, Eth, EqtyWithRevenue }

    address public immutable issuer;
    IAnchor public immutable anchor;
    IERC20 public immutable eqty;
    FeeMode public feeMode;
    uint256 public requestPrice;
    mapping(uint256 => bytes32) public subjects;

    modifier onlyIssuer() {
        require(msg.sender == issuer, "Only issuer");
        _;
    }

    constructor(address anchorAddress, address eqtyAddress)
        ERC721("Ownable Mood", "MOOD")
    {
        require(anchorAddress != address(0) && eqtyAddress != address(0), "Zero address");
        issuer = msg.sender;
        anchor = IAnchor(anchorAddress);
        eqty = IERC20(eqtyAddress);
    }

    function mint(address to, uint256 tokenId) external onlyIssuer {
        _safeMint(to, tokenId);
    }

    function bind(uint256 tokenId, bytes32 subjectId) external onlyIssuer {
        ownerOf(tokenId);
        require(subjectId != bytes32(0), "Empty subject");
        require(subjects[tokenId] == bytes32(0), "Already bound");
        subjects[tokenId] = subjectId;
    }

    function setFees(FeeMode mode, uint256 price) external onlyIssuer {
        require(mode == FeeMode.EqtyWithRevenue || price == 0, "Unexpected price");
        feeMode = mode;
        requestPrice = price;
    }

    function quoteRequest() public view returns (uint256) {
        if (feeMode == FeeMode.Eth) return anchor.quoteEthCost(1);
        if (feeMode == FeeMode.EqtyWithRevenue) return requestPrice;
        return 0;
    }

    function setMood(uint256 tokenId, uint8 mood) external payable nonReentrant {
        require(ownerOf(tokenId) == msg.sender, "Only NFT holder");
        require(mood <= 4, "Invalid mood");
        bytes32 subjectId = subjects[tokenId];
        require(subjectId != bytes32(0), "Not bound");
        require(msg.value == quoteRequest(), "Incorrect payment");

        uint256 ethFee;
        if (feeMode == FeeMode.Eth) {
            ethFee = msg.value;
        }
        // Anchor selects EQTY payment when no ETH is sent.
        if (ethFee == 0) {
            uint256 fee = anchor.quoteEqtyCost(1);
            require(eqty.balanceOf(address(this)) >= fee, "Fund EQTY treasury");
            eqty.forceApprove(address(anchor), fee);
        }
        anchor.emitPublicEvent{value: ethFee}(
            subjectId, "set_mood", abi.encode(tokenId, mood)
        );
    }

    function withdrawRevenue(address payable recipient) external onlyIssuer nonReentrant {
        require(recipient != address(0), "Zero recipient");
        (bool success,) = recipient.call{value: address(this).balance}("");
        require(success, "Withdrawal failed");
    }
}
```

The NFT contract calls Anchor itself, so Anchor records the NFT contract as the event's `source`. An unrelated account cannot change the mood by publishing the same payload directly to Anchor.

`bind` fixes each token's Ownable subject once. `setMood` checks the current holder on every request. It does not accept an approved operator as a substitute for the holder.

Build the contract:

```bash
forge build
```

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

## 3. Copy the Ownable and add NFT state

Return to `ownables-sdk` and copy the starter:

```bash
yarn ownables:copy basic nft-mood
```

Edit `ownables/nft-mood/Cargo.toml`:

```toml
description = "An NFT with an Ownable mood widget."
version = "0.1.1"
```

Add to its existing `[dependencies]`:

```toml
alloy-sol-types = { workspace = true }
```

Replace `ownables/nft-mood/src/state.rs` with:

```rust
use cosmwasm_std::Addr;
use cw_storage_plus::Item;
use ownable_std::{Metadata, NFT};
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, JsonSchema)]
pub struct Config {
    pub mood: u8,
}

pub const CONFIG: Item<Config> = Item::new("config");
pub const ISSUER: Item<Addr> = Item::new("issuer");
pub const NFT_ITEM: Item<NFT> = Item::new("nft");
pub const METADATA: Item<Metadata> = Item::new("metadata");
pub const PACKAGE_CID: Item<String> = Item::new("package_cid");
pub const NETWORK_ID: Item<u32> = Item::new("network_id");
```

There is no `owner` in this state. The wallet resolves ownership with `ownerOf(17)` on the bound NFT contract.

In `ownables/nft-mood/src/msg.rs`, remove `ownables_transfer` from the imports and remove `#[ownables_transfer]` above `ExecuteMsg`. Keep the empty `ExecuteMsg` enum and all the instantiate and query macros. Remove the now-unused `use cosmwasm_std::Addr;` import.

The Ownable has no private transfer or mood commands. NFT transfers happen on the ERC-721 contract; mood changes arrive as public events.

## 4. Process events from the NFT

Replace `ownables/nft-mood/src/contract.rs` with:

```rust
use alloy_sol_types::sol;
use cosmwasm_std::{
    to_json_binary, Addr, Binary, Deps, DepsMut, Env, MessageInfo, Response, StdResult,
};
use cw2::set_contract_version;
use ownable_std::{
    decode_abi_for, package_title_from_name, EncodePublicEventRequest,
    Metadata, NFT, OwnableEvent, PublicEvent,
};
use serde::Serialize;

use crate::error::ContractError;
use crate::msg::{ExecuteMsg, InstantiateMsg, QueryMsg};
use crate::state::{Config, CONFIG, ISSUER, METADATA, NETWORK_ID, NFT_ITEM, PACKAGE_CID};

const SET_MOOD: &str = "set_mood";

// Must match abi.encode(tokenId, mood) in MoodNFT.setMood.
type MoodEvent = sol!((uint256, uint8));

#[derive(Serialize)]
struct NftInfoResponse {
    issuer: Addr,
    nft: NFT,
    ownable_type: String,
}

pub fn instantiate(
    deps: DepsMut,
    _env: Env,
    info: MessageInfo,
    msg: InstantiateMsg,
) -> Result<Response, ContractError> {
    let nft = msg.nft.ok_or_else(|| ContractError::CustomError {
        val: "An NFT binding is required".to_string(),
    })?;
    set_contract_version(
        deps.storage, env!("CARGO_PKG_NAME"), env!("CARGO_PKG_VERSION"),
    )?;
    ISSUER.save(deps.storage, &info.sender)?;
    NFT_ITEM.save(deps.storage, &nft)?;
    NETWORK_ID.save(deps.storage, &msg.network_id)?;
    PACKAGE_CID.save(deps.storage, &msg.package)?;
    CONFIG.save(deps.storage, &Config { mood: 2 })?;
    METADATA.save(deps.storage, &Metadata {
        name: Some(package_title_from_name(env!("CARGO_PKG_NAME"))),
        description: Some(env!("CARGO_PKG_DESCRIPTION").to_string()),
        image: None,
        image_data: None,
        external_url: None,
        background_color: None,
        animation_url: None,
        youtube_url: None,
    })?;
    Ok(Response::new().add_attribute("method", "instantiate"))
}

pub fn execute(
    _deps: DepsMut,
    _env: Env,
    _info: MessageInfo,
    msg: ExecuteMsg,
) -> Result<Response, ContractError> {
    match msg {}
}

pub fn register(
    _info: MessageInfo,
    deps: DepsMut,
    event: PublicEvent,
) -> Result<Response, ContractError> {
    let nft = NFT_ITEM.load(deps.storage)?;
    if !event.source.eq_ignore_ascii_case(&nft.address) {
        return Err(ContractError::Unauthorized {
            val: "Only the bound NFT contract may change the mood".to_string(),
        });
    }
    let (token_id, mood) = decode_abi_for::<MoodEvent>(&event, SET_MOOD)
        .map_err(|_| ContractError::InvalidExternalEventArgs {})?;
    if token_id.to_string() != nft.id.to_string() || mood > 4 {
        return Err(ContractError::InvalidExternalEventArgs {});
    }
    CONFIG.save(deps.storage, &Config { mood })?;
    Ok(Response::new()
        .add_attribute("method", "register_set_mood")
        .add_attribute("mood", mood.to_string()))
}

pub fn ingest(
    _info: MessageInfo,
    _deps: DepsMut,
    event: OwnableEvent,
) -> Result<Response, ContractError> {
    Err(ContractError::MatchEventError { val: event.event_type })
}

pub fn encode_public_event(request: EncodePublicEventRequest) -> Result<Vec<u8>, ContractError> {
    Err(ContractError::MatchEventError { val: request.event_type })
}

pub fn query(deps: Deps, _env: Env, msg: QueryMsg) -> StdResult<Binary> {
    match msg {
        QueryMsg::GetInfo {} => to_json_binary(&NftInfoResponse {
            issuer: ISSUER.load(deps.storage)?,
            nft: NFT_ITEM.load(deps.storage)?,
            ownable_type: "nft-mood".to_string(),
        }),
        QueryMsg::GetMetadata {} => to_json_binary(&METADATA.load(deps.storage)?),
        QueryMsg::GetWidgetState {} => to_json_binary(&CONFIG.load(deps.storage)?),
    }
}
```

Keep the starter's `src/lib.rs` and `src/error.rs`. They provide the host ABI and error types.

The wallet and Hub validate the configured chain, Anchor address, Ownable subject and event identity before passing events to `register`. The Ownable checks the NFT source, token ID and mood. The NFT contract has already checked the holder when the transaction ran. Replaying an older event must not check today's holder again.

`encode_public_event` rejects requests because this widget calls the NFT contract. It does not publish an EOA-originated Anchor event through `emit`.

## 5. Declare the widget action

Create `ownables/nft-mood/contract-actions.json`:

```json
{
  "version": 1,
  "profile": "erc721-mood-v1",
  "actions": {
    "set_mood": {
      "target": "bound_nft",
      "function": "setMood(uint256,uint8)",
      "arguments": [
        { "binding": "nft.id" },
        { "input": "mood", "type": "uint8", "minimum": 0, "maximum": 4 }
      ],
      "payment": { "quote": "quoteRequest()" }
    }
  }
}
```

The package includes this declaration. The wallet recognizes the `erc721-mood-v1` profile and checks the declared action against its supported policy. It supplies the verified NFT address, chain and token ID, encodes the call, and quotes the ETH amount. The widget supplies only a mood.

The wallet automatically matches the signed Ownable issuer to the signer of the NFT contract's deployment transaction. It does not trust a contract's `owner()` or `issuer()` getter as proof of that relationship. This example uses a direct, non-upgradeable deployment.

This action permits `setMood` on the bound NFT. It grants no token approvals, permits, arbitrary contract targets or arbitrary calldata. Transaction confirmation shows the actual contract, method and ETH payment.

## 6. Make the widget call the NFT

Replace `ownables/nft-mood/assets/index.html` with:

```html
<html>
<head>
  <style>
    html, body { margin: 0; height: 100%; }
    body { display: flex; align-items: center; justify-content: center; font-family: sans-serif; }
    .container { text-align: center; }
    .emoji { font-size: 30vh; line-height: 1; margin-bottom: 3vh; }
    .controls { display: flex; justify-content: center; gap: 1rem; }
    button { font-size: 2rem; padding: 0.4rem 0.8rem; cursor: pointer; }
    button:disabled { opacity: 0.4; cursor: default; }
    #status { min-height: 1.5em; }
  </style>
</head>
<body>
  <div class="container">
    <div id="emoji" class="emoji">😐</div>
    <div class="controls">
      <button id="cloud" aria-label="Sadder" disabled>☁️</button>
      <button id="sun" aria-label="Happier" disabled>☀️</button>
    </div>
    <p id="status" role="status"></p>
  </div>
  <script>
    let ownable_id;
    let moodIndex = 2;
    let canAct = false;
    let pending;
    const moods = ["😭", "☹️", "😐", "🙂", "😄"];
    const emoji = document.getElementById("emoji");
    const cloud = document.getElementById("cloud");
    const sun = document.getElementById("sun");
    const status = document.getElementById("status");

    const render = () => {
      emoji.textContent = moods[moodIndex];
      cloud.disabled = !canAct || !!pending || moodIndex === 0;
      sun.disabled = !canAct || !!pending || moodIndex === 4;
    };

    const changeMood = (mood) => {
      if (!ownable_id || !canAct || pending || mood < 0 || mood > 4) return;
      pending = crypto.randomUUID();
      status.textContent = "Confirm the NFT transaction in your wallet.";
      render();
      window.parent.postMessage({
        type: "contract_call",
        ownable_id,
        request_id: pending,
        action: "set_mood",
        args: { mood },
      }, "*");
    };

    cloud.addEventListener("click", () => changeMood(moodIndex - 1));
    sun.addEventListener("click", () => changeMood(moodIndex + 1));

    window.addEventListener("message", (event) => {
      if (event.source !== window.parent) return;
      const message = event.data;
      if (typeof message?.ownable_id !== "string") return;
      if (ownable_id && message.ownable_id !== ownable_id) return;

      if (message.type === "contract_call_result") {
        if (!pending || message.request_id !== pending) return;
        pending = undefined;
        status.textContent = message.error
          ? message.error.message
          : "Transaction confirmed. Waiting for the Ownable state.";
        render();
        return;
      }

      const mood = message.state?.mood;
      if (!Number.isInteger(mood) || mood < 0 || mood > 4) return;
      ownable_id = message.ownable_id;
      moodIndex = mood;
      canAct = message.actions?.set_mood?.enabled === true;
      if (!pending) status.textContent = canAct ? "" : "Connect the NFT holder's wallet to change its mood.";
      render();
    });
  </script>
</body>
</html>
```

The host includes `actions.set_mood.enabled` with widget state after checking the connected account against the current NFT holder. That disables the controls for other accounts. The on-chain holder check remains authoritative, including when a transfer happens between opening the widget and submitting a transaction.

The host answers with `contract_call_result`, the same `ownable_id` and `request_id`, and either a `transaction_hash` after confirmation or `error: { code, message }` on failure or cancellation. The widget changes its emoji only when the Ownable's updated state arrives.

## 7. Build, issue and bind the Ownable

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

The wallet checks the deployment signer automatically. Alice does not sign issuance, and the issuer does not become the NFT holder by issuing the companion.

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

There is no `owner` field. The `nft` value is part of the signed instantiate message, so a holder cannot replace the association by editing the widget.

In the Solidity project terminal, bind the copied subject using the issuer account:

```bash
export SUBJECT_ID="0xCOPIED_32_BYTE_PUBLIC_EVENT_SUBJECT"
cast send "$NFT_ADDRESS" "bind(uint256,bytes32)" 17 "$SUBJECT_ID" \
  --rpc-url "$BASE_SEPOLIA_RPC_URL" --interactive
```

Copy the subject ID exactly, including `0x`. It identifies the Ownable's event stream; it is not the package CID, NFT ID or NFT address.

## 8. Fund the event fees and change the mood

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

The contract approves only the quoted EQTY fee from its own treasury. Alice does not approve any of her EQTY or other tokens. If the treasury runs out, the request reverts and the mood stays unchanged.

## 9. Try the other payment modes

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

## 10. Transfer the NFT and keep the mood

1. Connect as Alice, select **Transfer** on the NFT Ownable, and enter Bob's address.
2. Confirm the ERC-721 `safeTransferFrom(Alice, Bob, 17)` transaction.
3. Connect as Bob and open the same Ownable from his NFT inventory.
4. Check that its mood is unchanged, then use **☁️** to change it.
5. Reconnect as Alice. Her controls are disabled and `setMood` from her account now reverts.

The wallet transfers the NFT, not a private event-chain owner field. Bob loads the already-published Ownable history from the Hub. Its issuer, NFT binding and mood history remain the same.

To test a transfer outside the Ownables wallet, send the NFT back with `cast`, signing as **Bob**:

```bash
export BOB_ADDRESS="0xBOB_ADDRESS"
cast send "$NFT_ADDRESS" "safeTransferFrom(address,address,uint256)" \
  "$BOB_ADDRESS" "$ALICE_ADDRESS" 17 \
  --rpc-url "$BASE_SEPOLIA_RPC_URL" --interactive
```

Refresh the SDK wallet as Alice. She can use the widget again. No public owner-update event is needed: the wallet reads the NFT's current holder, while the Ownable replays only its application events.
