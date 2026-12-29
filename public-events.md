# Public Events

This guide walks through creating an Ownable whose mood changes through public events, based on `ownables/basic`.

We build the emoji widget again, this time with both buttons publishing events to the Base blockchain. The Ownable processes those events to update its mood.

## Prerequisites

- The [SDK](sdk.md) is already set up in `ownables-sdk`
- Dependencies are installed with `yarn install`
- Rust toolchain setup is completed with `yarn rustup`
- A wallet is connected to Base Sepolia, with test ETH for transaction gas and any Anchor fee
  - Get test ETH and test EQTY from the [EQTY faucet](https://faucet.eqty.me/)
- The SDK is configured with a Base Sepolia RPC, Anchor contract, and Hub, following the [SDK setup](sdk.md#environment-variables). The Hub must allow the SDK's origin through CORS and run its Base Sepolia indexer.

[My First Ownable](my-first-ownable.md) introduces packages, widgets, and state. You don't need its project or an existing Ownable for this guide. Run the commands from the `ownables-sdk` directory.

Public events are blockchain transactions. The sender, event type, and payload are public, so don't include private information in them.

## 1. Copy, Build, and Issue the package

Copy the starter Ownable:

```bash
yarn ownables:copy basic public-mood
```

Build the Ownable package:

```bash
yarn ownables:build public-mood
```

Then open the Ownables SDK wallet and issue it:

1. Click **Issue an Ownable**
2. Click **Upload package**
3. Select `ownables/public-mood.zip`
4. Select **Public Mood** from the available packages

This is a new package and a new Ownable, separate from the one created in My First Ownable.

## 2. Customize the widget

Edit `ownables/public-mood/Cargo.toml` to set the description and bump the version:

```toml
description = "An Ownable that changes mood through public events."
version = "0.1.1"
```

Then replace `ownables/public-mood/assets/index.html` with:

```html
<html>
<head>
  <style>
    html, body { margin: 0; height: 100%; }
    body { display: flex; align-items: center; justify-content: center; }
    div { font-size: 30vh; }
  </style>
</head>
<body>
  <div>😐</div>
</body>
</html>
```

Rebuild after this change:

```bash
yarn ownables:build public-mood
```

In the SDK wallet import `public-mood.zip` again. After the import, the version number should be `v0.1.1`. Issue a new "Public Mood" Ownable.

## 3. Add mood to contract state

Edit `ownables/public-mood/Cargo.toml` again and bump:

```toml
version = "0.1.2"
```

Edit `ownables/public-mood/src/state.rs` to add `mood` to `Config`:

```rust
pub struct Config {
    pub mood: u8,
}
```

Keep the existing derive attributes above `Config`.

Then edit `ownables/public-mood/src/contract.rs`. In `instantiate`, replace the empty config with the middle mood:

```rust
CONFIG.save(deps.storage, &Config { mood: 2 })?;
```

The five moods are numbered 0 to 4. The starter's `GetWidgetState` query already returns `Config`, so it will also return `mood`.

## 4. Define the public event

Both buttons will publish a `set_mood` event containing the new mood. For example, `{ "mood": 3 }` changes the emoji to 🙂.

The SDK publishes this through the existing Anchor contract. You don't need to deploy a Solidity contract. Anchor records a `PublicEvent` log for this Ownable, with `set_mood` as its application-defined event type.

### 4.1 Add ABI encoding

The widget sends a JavaScript object. The SDK passes its payload to the Ownable as CBOR, and the Ownable encodes it into ABI bytes for the public event.

Add this dependency to the existing `[dependencies]` section in `ownables/public-mood/Cargo.toml`:

```toml
alloy-sol-types = { workspace = true }
```

On top of `ownables/public-mood/src/contract.rs`, add these imports. Keep the existing imports:

```rust
use alloy_sol_types::sol;
use ownable_std::abi::cbor_from_slice;
use ownable_std::{decode_abi_for, encode_abi};
```

Below the imports, add the event type and payload definitions:

```rust
const SET_MOOD_EVENT_TYPE: &str = "set_mood";

sol! {
    struct MoodEvent {
        uint8 mood;
    }
}

#[derive(serde::Deserialize)]
struct MoodPayload {
    mood: u8,
}
```

`MoodPayload` reads the widget's payload. `MoodEvent` describes how that same value is encoded in the public event. It is an ABI payload layout, not a second Solidity contract.

### 4.2 Encode the public event

Replace the starter's `encode_public_event` function in `ownables/public-mood/src/contract.rs` with:

```rust
pub fn encode_public_event(request: EncodePublicEventRequest) -> Result<Vec<u8>, ContractError> {
    if request.event_type != SET_MOOD_EVENT_TYPE {
        return Err(ContractError::MatchEventError {
            val: request.event_type,
        });
    }

    let payload: MoodPayload = cbor_from_slice(request.data.as_slice())
        .map_err(|_| ContractError::InvalidExternalEventArgs {})?;

    if payload.mood > 4 {
        return Err(ContractError::InvalidExternalEventArgs {});
    }

    Ok(encode_abi::<MoodEvent>(&MoodEvent {
        mood: payload.mood,
    }))
}
```

This function checks the event type and mood, then returns the ABI-encoded payload. It doesn't update the mood. The event still needs to be published and processed.

### 4.3 Process the public event

The wallet passes public events for this Ownable to `register`. This is where we check the sender, decode the payload, and update state.

Replace the starter's `register` function with:

```rust
pub fn register(
    _info: MessageInfo,
    deps: DepsMut,
    event: PublicEvent,
) -> Result<Response, ContractError> {
    let owner = OWNABLE_INFO.load(deps.storage)?.owner;
    if !event.source.eq_ignore_ascii_case(owner.as_str()) {
        return Err(ContractError::Unauthorized {
            val: "Only the owner may change the public mood".to_string(),
        });
    }

    if event.event_type != SET_MOOD_EVENT_TYPE {
        return Err(ContractError::MatchEventError {
            val: event.event_type,
        });
    }

    let decoded = decode_abi_for::<MoodEvent>(&event, SET_MOOD_EVENT_TYPE)
        .map_err(|_| ContractError::InvalidExternalEventArgs {})?;

    if decoded.mood > 4 {
        return Err(ContractError::InvalidExternalEventArgs {});
    }

    CONFIG.update(deps.storage, |mut config| -> Result<_, ContractError> {
        config.mood = decoded.mood;
        Ok(config)
    })?;

    Ok(Response::new()
        .add_attribute("method", "register_set_mood")
        .add_attribute("mood", decoded.mood.to_string()))
}
```

`event.source` is the address that called Anchor, not the Anchor contract's address. We compare it with the owner so other accounts can't change this Ownable's mood.

We validate the payload here too. Events can be submitted outside the widget, so the encoder's checks alone aren't enough. The wallet and Hub verify the blockchain event; `register` enforces the Ownable's rules.

## 5. Make the widget publish events

Replace `ownables/public-mood/assets/index.html` again with:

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
    const moods = ["😭", "☹️", "😐", "🙂", "😄"];

    const emojiEl = document.getElementById("emoji");
    const cloudBtn = document.getElementById("cloud");
    const sunBtn = document.getElementById("sun");

    const renderMood = () => {
      emojiEl.textContent = moods[moodIndex];
      cloudBtn.disabled = !ownable_id || moodIndex === 0;
      sunBtn.disabled = !ownable_id || moodIndex === moods.length - 1;
    };

    const publishMood = (mood) => {
      if (!ownable_id || mood < 0 || mood >= moods.length) return;

      window.parent.postMessage({
        type: "emit",
        ownable_id,
        msg: { set_mood: { mood } },
      }, "*");
    };

    cloudBtn.addEventListener("click", () => publishMood(moodIndex - 1));
    sunBtn.addEventListener("click", () => publishMood(moodIndex + 1));

    window.addEventListener("message", (event) => {
      if (event.source !== window.parent || typeof event.data?.ownable_id !== "string") return;

      const mood = event.data?.state?.mood;
      if (!Number.isInteger(mood) || mood < 0 || mood >= moods.length) return;

      ownable_id = event.data.ownable_id;
      moodIndex = mood;
      renderMood();
    });
  </script>
</body>
</html>
```

The message has type `emit`. Its `msg` contains one event type, `set_mood`, and that event's payload.

Clicking a button asks the wallet to publish the event. The widget only changes the emoji when it receives the updated state from the Ownable.

## 6. Rebuild and re-import

```bash
yarn ownables:build public-mood
```

In the SDK wallet import `public-mood.zip` again. After the import, the version number should be `v0.1.2`. Issue a new "Public Mood" Ownable.

## 7. Try the public events

1. Open the new Ownable with the wallet account that issued it.
2. Click **☀️** (Happier) and approve the transaction in your wallet.
3. Wait for the transaction to be included and the emoji to change from 😐 to 🙂.
4. Click **☁️** (Sadder), approve the transaction, and wait for the mood to return to 😐.
5. Open **More information** to see the `set_mood` public events.

Each click publishes a transaction and costs gas. Any Anchor fee is paid in ETH, or in EQTY when the wallet has sufficient EQTY and has approved an allowance. Gas still requires ETH.

A submitted event can appear as **Pending** while the Hub catches up. The SDK can already apply the event from its transaction receipt. Hub confirmation changes it to **Confirmed** without applying the mood update a second time.

Refresh the page and reopen the same Ownable. The emoji should still show the last mood, reconstructed from its event history.
