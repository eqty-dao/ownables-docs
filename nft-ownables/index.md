---
sidebar_label: NFT Ownables
slug: /nft-ownables
---

# NFT Ownables

This guide creates an Ownable linked to an ERC-721 token, starting from `ownables/nft`. We first issue the static example and transfer its NFT. Then we add the ☁️ and ☀️ buttons to lower or raise its mood by one through public events from the NFT contract.

## Prerequisites

- The [SDK](../sdk.md) is set up in `ownables-sdk`.
- Dependencies are installed with `yarn install` and the Rust toolchain is ready after `yarn rustup`.

## 1. Set up Foundry and the issuer account

### Install Foundry

```bash
curl -L https://foundry.paradigm.xyz | bash
```

Open a new terminal, then install and check the tools.

```bash
foundryup
forge --version
cast --version
```

### Create the issuer account

Create a dedicated test account in Foundry. Set a password when prompted. Foundry saves its encrypted keystore as `issuer.json`.

```bash
mkdir -p ~/.foundry/keystores
cast wallet new ~/.foundry/keystores issuer.json
cast wallet address --account issuer.json
```

In the MetaMask extension, [import an account from a JSON file](https://support.metamask.com/start/use-an-existing-wallet/). Select `~/.foundry/keystores/issuer.json` and enter its password. Select Base Sepolia and check that MetaMask shows the same address as Foundry.

### Get test ETH on Base Sepolia

Follow the [EQTY Faucet installation instructions](https://faucet.eqty.me/). Check that `eqty-faucet --version` reports `0.3.0` or later for ETH payouts. Mine to the address printed by Foundry.

```bash
eqty-faucet mine --address 0xYOUR_ISSUER_ADDRESS
```

After payout, the issuer uses this ETH for gas and Anchor fees. Keep a second account ready in your browser wallet to receive the NFT and import the Ownable.

## 2. Copy, Build, and Issue the package

From `ownables-sdk`, start the local wallet in one terminal.

```bash
yarn dev
```

Open the URL printed by Vite. Keep the wallet running and use a second terminal in `ownables-sdk` for the following commands.

```bash
yarn ownables:copy nft my-nft
yarn ownables:nft:test my-nft
yarn ownables:build my-nft
yarn ownables:nft:deploy my-nft --rpc-url https://sepolia.base.org --account issuer.json
```

The starter stores the NFT reference and displays a static widget. The test command runs the Solidity and Rust tests. The build compiles both contracts and packs the NFT ABI with the widget and Wasm. Deploy saves the collection's network and address in `ownables/my-nft/nft.json` and updates the metadata in `ownables/my-nft.zip`.

In the local SDK wallet, connect the issuer account on Base Sepolia.

1. Click **Issue an Ownable**, then **Upload package**. Select `ownables/my-nft.zip` and open **My nft**.
2. Follow **Verify the NFT collection**, **Sign event**, **Anchor event**, **Publish to Hub**, and **Mint NFT**. The wallet reads the collection address from the package and mints to your connected account. A payable call with a quote shows its ETH amount next to the step.
3. Transfer the NFT to the second account. Open the same local SDK URL in another browser profile and connect that account. Select the available Ownable and click **Import from Hub**.

The wallet verifies the collection's deployment signer against the Ownable issuer. It signs the package's NFT binding into the initial event, and the Ownable stores it at initialization. The Ownable derives the token ID from its Ownable ID. The NFT contract's `ownerOf` supplies the current holder.

## 3. Customize the widget

In `ownables/my-nft/Cargo.toml`, set `version = "0.1.1"`. Replace `ownables/my-nft/assets/index.html` with:

```html
<!doctype html>
<html lang="en">
  <body style="display: grid; place-content: center; min-height: 100vh; margin: 0">
    <div id="mood" style="font-size: 30vh" aria-live="polite">😐</div>
  </body>
</html>
```

Run `yarn ownables:build my-nft`, upload the ZIP again, and issue version `0.1.1` to your issuer account. It uses the same collection and shows 😐.

## 4. Add mood to contract state

Bump the package version to `0.1.2`. In `src/state.rs`, add `pub mood: u8` inside `Config`. In `instantiate` in `src/contract.rs`, replace the empty config with:

```rust
CONFIG.save(deps.storage, &Config { mood: 2 })?;
```

`GetWidgetState` already returns `Config`, so it now supplies the mood. The five moods run from `0` (😭) to `4` (😄), starting at `2` (😐). Each button moves one step; the Ownable keeps the value within that range.

## 5. Define the public event

The ☁️ button requests `-1`, and ☀️ requests `1`. Both call `changeMood` on the NFT contract. That contract checks the holder and publishes a `change_mood` event through Anchor. The Ownable applies the change to its current mood.

### Publish from the NFT

In `ownables/my-nft/evm/src/Nft.sol`, add these functions inside `Nft`. The starter already connects the collection to Anchor and supplies `IAnchor`.

```solidity
function quoteChangeMood(uint256, int8) public view returns (uint256) {
    return anchor.quoteEthCost(1);
}

function changeMood(uint256 tokenId, int8 delta) external payable {
    require(ownerOf(tokenId) == msg.sender, "Only NFT holder");
    require(delta == -1 || delta == 1, "Invalid mood change");
    require(msg.value == quoteChangeMood(tokenId, delta), "Incorrect payment");
    anchor.emitPublicEvent{value: msg.value}(
        bytes32(tokenId), "change_mood", abi.encode(tokenId, delta)
    );
}
```

The `int8` argument is signed so it can carry a negative step. The NFT contract publishes the requested change; the mood itself remains in the Ownable's state.

The wallet quotes this action with the same arguments and caller as the transaction. This example charges for one event. The quote function can calculate a price for several events or include an application fee. For a payable function, the wallet looks in the packaged ABI for `quote` followed by the capitalized function name, with the same argument types. Without that quote function it sends zero ETH.

Add these tests inside `NftTest` in `evm/test/Nft.t.sol`.

```solidity
function testHolderPaysAndPublishes() public {
    nft.mint(alice, TOKEN_ID);
    int8[2] memory steps = [int8(-1), int8(1)];
    uint256 fee = nft.quoteChangeMood(TOKEN_ID, 1);
    for (uint256 i = 0; i < steps.length; i++) {
        vm.deal(alice, fee);
        vm.expectEmit(true, true, false, true, address(anchor));
        emit MockAnchor.PublicEvent(
            bytes32(TOKEN_ID), address(nft), "change_mood",
            abi.encode(TOKEN_ID, steps[i]), uint64(block.timestamp)
        );
        vm.prank(alice);
        nft.changeMood{value: fee}(TOKEN_ID, steps[i]);
    }
    assertEq(address(anchor).balance, fee * 2);
    assertEq(address(nft).balance, 0);
}

function testWrongPaymentReverts() public {
    nft.mint(alice, TOKEN_ID);
    vm.prank(alice);
    vm.expectRevert("Incorrect payment");
    nft.changeMood(TOKEN_ID, 1);
}

function testPreviousHolderCannotPublish() public {
    nft.mint(alice, TOKEN_ID);
    vm.prank(alice);
    nft.transferFrom(alice, bob, TOKEN_ID);
    vm.prank(alice);
    vm.expectRevert("Only NFT holder");
    nft.changeMood(TOKEN_ID, 1);
}

function testOnlySingleStepsAreAccepted() public {
    nft.mint(alice, TOKEN_ID);
    vm.prank(alice);
    vm.expectRevert("Invalid mood change");
    nft.changeMood(TOKEN_ID, 2);
}
```

### Process the event in the Ownable

Add `alloy-sol-types = { workspace = true }` under `[dependencies]` in the Ownable's `Cargo.toml`. At the top of `src/contract.rs`, add:

```rust
use alloy_sol_types::sol;
use ownable_std::decode_abi_for;

type MoodEvent = sol!((uint256, int8));
```

Replace `register` in that file with:

```rust
pub fn register(
    _info: MessageInfo,
    deps: DepsMut,
    event: PublicEvent,
) -> Result<Response, ContractError> {
    let nft = NFT_ITEM.load(deps.storage)?;
    if !event.source.eq_ignore_ascii_case(&nft.address) {
        return Err(ContractError::Unauthorized { val: "Only bound NFT".into() });
    }
    let (token_id, delta) = decode_abi_for::<MoodEvent>(&event, "change_mood")
        .map_err(|_| ContractError::InvalidExternalEventArgs {})?;
    if token_id.to_string() != nft.id.to_string() || ![-1, 1].contains(&delta) {
        return Err(ContractError::InvalidExternalEventArgs {});
    }
    CONFIG.update(deps.storage, |mut config| -> Result<_, ContractError> {
        config.mood = (i16::from(config.mood) + i16::from(delta)).clamp(0, 4) as u8;
        Ok(config)
    })?;
    Ok(Response::new())
}
```

The host verifies the blockchain, Anchor and subject. This handler checks the source, event type, token ID and single-step payload. It adds that step to the stored mood and clamps the result to `0..4`. Add these replay tests in `src/tests.rs`.

```rust
fn mood_event(deps: cosmwasm_std::Deps, delta: i8) -> ownable_std::PublicEvent {
    use cosmwasm_std::Binary;
    use ownable_std::{encode_abi, PublicEvent};
    type Payload = alloy_sol_types::sol!((uint256, int8));
    let nft = crate::state::NFT_ITEM.load(deps.storage).unwrap();
    PublicEvent {
        source: COLLECTION.into(),
        event_type: "change_mood".into(),
        data: Binary::from(encode_abi::<Payload>(&(
            nft.id.to_string().parse().unwrap(), delta,
        ))),
        block_number: 1,
        transaction_hash: Binary::from(vec![0; 32]),
        transaction_index: 0,
        log_index: 0,
    }
}

#[test]
fn public_events_change_mood_one_step_and_clamp() {
    let mut deps = mock_dependencies();
    init(deps.as_mut());
    for (delta, expected) in [(-1, 1), (-1, 0), (-1, 0),
                             (1, 1), (1, 2), (1, 3), (1, 4), (1, 4)] {
        let event = mood_event(deps.as_ref(), delta);
        crate::contract::register(info(), deps.as_mut(), event).unwrap();
        assert_eq!(crate::state::CONFIG.load(&deps.storage).unwrap().mood, expected);
    }
}

#[test]
fn public_events_reject_invalid_steps_and_sources() {
    let mut deps = mock_dependencies();
    init(deps.as_mut());
    let invalid_step = mood_event(deps.as_ref(), 2);
    assert!(crate::contract::register(info(), deps.as_mut(), invalid_step).is_err());
    let mut wrong_source = mood_event(deps.as_ref(), 1);
    wrong_source.source = "0x2222222222222222222222222222222222222222".into();
    assert!(crate::contract::register(info(), deps.as_mut(), wrong_source).is_err());
    assert_eq!(crate::state::CONFIG.load(&deps.storage).unwrap().mood, 2);
}
```

## 6. Make the widget request the NFT action

The package's `contract-actions.json` points to `nft-abi.json`, generated from the Solidity contract during the build. Replace its empty `actions` object with:

```json
{
  "change_mood": {
    "target": "bound_nft",
    "function": "changeMood(uint256,int8)",
    "arguments": [
      { "binding": "nft.id" },
      { "input": "delta", "type": "int8", "minimum": -1, "maximum": 1 }
    ]
  }
}
```

The ABI marks `changeMood` as payable, so the wallet discovers `quoteChangeMood` there automatically. It uses the same arguments and caller. The quote returns the total ETH to attach. A failed quote stops the request. Gas is a separate expense.

Replace `assets/index.html` with the two-button widget:

```html
<html>
<head>
  <style>
    html, body { margin: 0; height: 100%; }
    body { width: 100%; overflow: hidden; display: flex; align-items: center; justify-content: center; font-family: sans-serif; }
    .container { text-align: center; }
    .emoji { font-size: 30vh; line-height: 1; margin-bottom: 3vh; }
    .controls { display: flex; justify-content: center; gap: 1rem; }
    button { font-size: 2rem; padding: 0.4rem 0.8rem; border: 1px solid #d1d5db; border-radius: 0.6rem; background: #fff; cursor: pointer; }
    button:disabled { opacity: 0.4; cursor: default; }
  </style>
</head>
<body>
  <div class="container">
    <div id="emoji" class="emoji">😐</div>
    <div class="controls">
      <button id="cloud" aria-label="Sadder" disabled>☁️</button>
      <button id="sun" aria-label="Happier" disabled>☀️</button>
    </div>
  </div>

  <script>
    let ownable_id;
    let moodIndex = 2;
    let actionEnabled = false;
    const moods = ["😭", "☹️", "😐", "🙂", "😄"];
    const emojiEl = document.getElementById("emoji");
    const cloudBtn = document.getElementById("cloud");
    const sunBtn = document.getElementById("sun");

    const renderMood = () => {
      emojiEl.textContent = moods[moodIndex];
      cloudBtn.disabled = !actionEnabled || moodIndex === 0;
      sunBtn.disabled = !actionEnabled || moodIndex === moods.length - 1;
    };

    const changeMood = (delta) => {
      if (!ownable_id || !actionEnabled || moodIndex + delta < 0 ||
          moodIndex + delta >= moods.length) return;
      window.parent.postMessage({
        type: "contract_call",
        ownable_id,
        action: "change_mood",
        args: { delta },
      }, "*");
    };

    cloudBtn.addEventListener("click", () => changeMood(-1));
    sunBtn.addEventListener("click", () => changeMood(1));

    window.addEventListener("message", (event) => {
      if (event.source !== window.parent || typeof event.data?.ownable_id !== "string") return;
      const mood = event.data?.state?.mood;
      if (!Number.isInteger(mood) || mood < 0 || mood >= moods.length) return;
      ownable_id = event.data.ownable_id;
      moodIndex = mood;
      actionEnabled = !!event.data.actions?.change_mood?.enabled;
      renderMood();
    });
  </script>
</body>
</html>
```

The widget requests the named action. It changes the emoji when it receives the updated state from the Ownable.

## 7. Rebuild and re-import

From `ownables-sdk`, test, build and deploy the updated example.

```bash
yarn ownables:nft:test my-nft
yarn ownables:build my-nft
yarn ownables:nft:deploy my-nft --rpc-url https://sepolia.base.org --account issuer.json
```

Expect seven Solidity tests and three Rust tests. Upload `ownables/my-nft.zip` again and issue version `0.1.2`. Its package metadata supplies the new collection address automatically.

## 8. Try the NFT action

1. Open the new Ownable as the holder. Click **☀️** (Happier), check **Call changeMood** and its `(costs … ETH)` text in the progress dialog, and approve the transaction in your browser wallet. Wait for 😐 to become 🙂.
2. Click **☁️** (Sadder), approve the transaction, and wait for the mood to return to 😐. Continue in either direction to reach 😭 or 😄; the matching button is disabled at that end of the range.
3. Open **More information** and check that `change_mood` lists the NFT contract as its source. Refresh and reopen the same Ownable: its mood is reconstructed from those events.
4. Transfer the NFT to the second account and open that Ownable in the second browser profile. It keeps its last mood, and both buttons follow the new holder's permissions.
