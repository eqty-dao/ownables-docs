---
sidebar_label: Build the Ownable
---

# Build the Ownable

Work in `ownables-sdk`. The Solidity contract now publishes `(tokenId, mood)` through Anchor. We will build the Rust contract that reads those bytes and turns them into state for the widget.

The Ownable keeps its issuer and NFT reference alongside the mood. The wallet reads the NFT's current holder on Base Sepolia when it needs to establish ownership.

## 1. Copy the starter package

```bash
yarn ownables:copy basic nft-mood
```

In `ownables/nft-mood/Cargo.toml`, set:

```toml
description = "An NFT with an Ownable mood widget."
version = "0.1.1"
```

Add to the existing `[dependencies]` section:

```toml
alloy-sol-types = { workspace = true }
```

This library decodes Solidity ABI data. The SDK workspace supplies its version.

## 2. Store the mood and NFT binding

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

`Config` is the widget's state; `mood` starts at 2, the middle emoji. Each `Item` names a value in the Ownable's storage. `NFT_ITEM` identifies the chain, contract and token. `ISSUER` records who issued this Ownable.

`PACKAGE_CID`, `NETWORK_ID` and `METADATA` retain the starter's package and display information.

In `src/msg.rs`, remove `ownables_transfer` from the imports and remove `#[ownables_transfer]` above `ExecuteMsg`. Remove `use cosmwasm_std::Addr;` too. Keep the empty `ExecuteMsg` enum and all the instantiate and query macros. The NFT's ERC-721 functions handle its transfers.

In `examples/schema.rs`, replace `InfoResponse` with `NftInfoResponse` in the import and in `schema_for!`. The package build will then export the schema for the NFT response returned by `get_info`.

## 3. Define the event layout and info response

In `src/contract.rs`, replace the imports and the `CONTRACT_NAME` and `CONTRACT_VERSION` constants at the top with:

```rust
use alloy_sol_types::sol;
use cosmwasm_std::{
    to_json_binary, Binary, Deps, DepsMut, Env, MessageInfo, Response, StdResult,
};
use cw2::set_contract_version;
use ownable_std::{
    decode_abi_for, package_title_from_name, EncodePublicEventRequest,
    Metadata, NftInfoResponse, OwnableEvent, PublicEvent,
};

use crate::error::ContractError;
use crate::msg::{ExecuteMsg, InstantiateMsg, QueryMsg};
use crate::state::{Config, CONFIG, ISSUER, METADATA, NETWORK_ID, NFT_ITEM, PACKAGE_CID};

const SET_MOOD: &str = "set_mood";

// Must match abi.encode(tokenId, mood) in MoodNFT.setMood.
type MoodEvent = sol!((uint256, uint8));
```

`MoodEvent` matches the tuple passed to `abi.encode(tokenId, mood)` in Solidity. Both sides must agree on field order and integer widths.

`NftInfoResponse` is the shared NFT-mode response provided by `ownable-std` for `get_info`. It returns the signed issuer and NFT reference so the host can resolve the holder. The widget will receive the separate `Config` state.

## 4. Initialize a bound instance

Replace `instantiate` with:

```rust
pub fn instantiate(
    deps: DepsMut,
    _env: Env,
    info: MessageInfo,
    msg: InstantiateMsg,
) -> Result<Response, ContractError> {
    let nft = msg.nft.ok_or_else(|| ContractError::CustomError {
        val: "An NFT binding is required".to_string(),
    })?.into_nft(&msg.ownable_id)?;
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
```

The issuance message supplies the NFT network and contract address. `into_nft(&msg.ownable_id)` runs inside the Ownable contract during forging: it derives the NFT ID from its own ID using Keccak-256 of the decoded hexadecimal bytes. It returns an `NFT` value with a `Uint256` ID. The first check makes the NFT contract reference mandatory for this package. The issuer comes from the authenticated message sender. The function stores the calculated identity, initializes the mood and creates the display metadata.

Replace `execute` with the following and remove the starter's `try_transfer` function:

```rust
pub fn execute(
    _deps: DepsMut,
    _env: Env,
    _info: MessageInfo,
    msg: ExecuteMsg,
) -> Result<Response, ContractError> {
    match msg {}
}
```

The empty enum has zero commands, so its exhaustive match has zero branches. Application changes arrive through `register`.

Replace `query` and remove the starter's three `query_ownable_*` helper functions:

```rust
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

`GetInfo` returns the binding, `GetMetadata` returns display information, and `GetWidgetState` returns `{ "mood": 2 }` after issuance. `to_json_binary` serializes each response for the host.

## 5. Apply the public event

Replace `register` with:

```rust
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
```

There are three checks before the state write:

1. The source must be the bound NFT contract. This is the contract that called Anchor.
2. The event type must be `set_mood`, with the expected ABI tuple. `decode_abi_for` checks the type and decodes the bytes.
3. The tuple must contain this token ID and a valid mood.

The host verifies the configured blockchain, Anchor deployment, subject and event identity before delivering the event. The NFT checked the holder when the transaction ran. Replaying the event applies its recorded mood.

Keep the starter's `ingest` and `encode_public_event` functions, which reject their requests. Also keep `src/lib.rs` and `src/error.rs`, which provide the host ABI and error types.

Remove the starter's `#[cfg(test)] mod tests` block at the bottom of `src/contract.rs`. It tests the generic starter and no longer compiles with the new imports. This package's tests go in a separate `src/tests.rs` file below.

## 6. Build a repeatable event test

Add to the bottom of `src/lib.rs`:

```rust
#[cfg(test)]
mod tests;
```

Create `ownables/nft-mood/src/tests.rs` with these imports and helpers:

```rust
use alloy_sol_types::sol;
use cosmwasm_std::testing::{mock_dependencies, mock_env};
use cosmwasm_std::{Addr, Binary, DepsMut, MessageInfo, Uint256};
use ownable_std::{encode_abi, NftInput, PublicEvent};

use crate::contract::{instantiate, register};
use crate::msg::InstantiateMsg;
use crate::state::CONFIG;

const NFT_ADDRESS: &str = "0x1111111111111111111111111111111111111111";
type MoodPayload = sol!((uint256, uint8));

fn info() -> MessageInfo {
    MessageInfo { sender: Addr::unchecked("issuer"), funds: vec![] }
}

fn init(deps: DepsMut) {
    instantiate(deps, mock_env(), info(), InstantiateMsg {
        ownable_id: "00".to_string(),
        ownable_type: Some("nft-mood".to_string()),
        network_id: 1,
        package: "test-package".to_string(),
        nft: Some(NftInput {
            network: "eip155:84532".to_string(),
            address: NFT_ADDRESS.to_string(),
        }),
    }).unwrap();
}

fn token_id() -> Uint256 {
    NftInput { network: "eip155:84532".into(), address: NFT_ADDRESS.into() }
        .into_nft("00").unwrap().id
}

fn event(token: Uint256, mood: u8) -> PublicEvent {
    PublicEvent {
        source: NFT_ADDRESS.to_string(),
        event_type: "set_mood".to_string(),
        data: Binary::from(encode_abi::<MoodPayload>(&(token.to_string().parse().unwrap(), mood))),
        block_number: 1,
        transaction_hash: Binary::from(vec![0; 32]),
        transaction_index: 0,
        log_index: 0,
    }
}
```

`init` forges an instance before an NFT is minted. The input specifies only the NFT contract and network. `token_id` reads the same deterministic derivation used by the contract. `event` builds the same ABI payload as Solidity, wrapped in the public-event envelope the host delivers. The test addresses and event identifiers are local fixture data.

Add the replay test to the same file:

```rust
#[test]
fn replay_applies_moods_in_order() {
    let mut deps = mock_dependencies();
    init(deps.as_mut());
    assert_eq!(CONFIG.load(&deps.storage).unwrap().mood, 2);
    register(info(), deps.as_mut(), event(token_id(), 3)).unwrap();
    assert_eq!(CONFIG.load(&deps.storage).unwrap().mood, 3);
    register(info(), deps.as_mut(), event(token_id(), 1)).unwrap();
    assert_eq!(CONFIG.load(&deps.storage).unwrap().mood, 1);
}
```

It starts at 😐, applies 🙂, then applies ☹️. This demonstrates that replay follows the event sequence and reconstructs application state.

## 7. Check rejected events

Add the source test:

```rust
#[test]
fn rejects_a_different_event_source() {
    let mut deps = mock_dependencies();
    init(deps.as_mut());
    let mut forged = event(token_id(), 3);
    forged.source = "0x2222222222222222222222222222222222222222".to_string();
    assert!(register(info(), deps.as_mut(), forged).is_err());
    assert_eq!(CONFIG.load(&deps.storage).unwrap().mood, 2);
}
```

A correctly encoded payload from another source is rejected. This covers a direct call to Anchor from an unrelated account.

Then add the payload tests:

```rust
#[test]
fn rejects_wrong_token_and_invalid_mood() {
    let mut deps = mock_dependencies();
    init(deps.as_mut());
    assert!(register(info(), deps.as_mut(), event(token_id() + Uint256::one(), 3)).is_err());
    assert!(register(info(), deps.as_mut(), event(token_id(), 5)).is_err());
    assert_eq!(CONFIG.load(&deps.storage).unwrap().mood, 2);
}

#[test]
fn rejects_malformed_payload() {
    let mut deps = mock_dependencies();
    init(deps.as_mut());
    let mut broken = event(token_id(), 3);
    broken.data = Binary::from(vec![1]);
    assert!(register(info(), deps.as_mut(), broken).is_err());
    assert_eq!(CONFIG.load(&deps.storage).unwrap().mood, 2);
}
```

These exercise a different token in the same collection, an out-of-range mood and bytes that cannot be decoded. In each case the mood stays at its initial value.

Add a test for the forged NFT metadata:

```rust
#[test]
fn forging_returns_calculated_nft_id_before_minting() {
    use cosmwasm_std::from_json;
    use ownable_std::NFT;
    #[derive(serde::Deserialize)]
    struct Info { nft: NFT }
    let mut deps = mock_dependencies();
    init(deps.as_mut());
    let response: Info = from_json(crate::contract::query(
        deps.as_ref(), mock_env(), crate::msg::QueryMsg::GetInfo {},
    ).unwrap()).unwrap();
    assert_eq!(response.nft.id, token_id());
    assert_eq!(hex_for_subject(response.nft.id),
        "bc36789e7a1e281436464229828f817d6612f7b477d66591ff96a9e064bcc98a");
}

fn hex_for_subject(id: Uint256) -> String {
    id.to_be_bytes().iter().map(|byte| format!("{byte:02x}")).collect()
}
```

This test only runs the Ownable's Wasm contract logic. It calculates and returns the final NFT identity while the NFT has not yet been minted. The expected hash is an independent test vector for the decoded Ownable ID byte `00`.

From `ownables-sdk`, run:

```bash
cargo test --manifest-path ownables/Cargo.toml -p ownable-nft-mood --lib
```

Expect five passing tests. Build the package:

```bash
yarn ownables:build nft-mood
```

The package now reconstructs its mood from validated NFT events. Next we will [build the widget](widget.md) that displays that state and requests a new mood.
