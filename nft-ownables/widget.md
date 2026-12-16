---
sidebar_label: Build the widget
---

# Build the widget

Work in `ownables-sdk`. The Ownable can now process mood events. We will build its interface in three steps: draw the controls, receive the state, and request a contract call.

The widget runs in an iframe. The wallet hosts that iframe, checks its requests and constructs the NFT transaction. We will call that wallet-side code the **host**.

## 1. Draw the emoji and controls

Replace `ownables/nft-mood/assets/index.html` with this shell:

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
    // Widget code goes here.
  </script>
</body>
</html>
```

The `emoji` element displays the current mood. The buttons move one position in either direction. They start disabled until the host supplies the state and confirms that the connected account can act. The status paragraph gives transaction feedback.

## 2. Render the state

Inside the empty `<script>` element, add:

```javascript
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
```

`moods[2]` is 😐, matching the Rust initializer. `render` draws the current mood and enables each button only when an action is available and the requested direction stays in range.

`pending` will hold a request ID while the wallet handles a click. Keeping it prevents a second request from being sent while the first one is awaiting confirmation.

## 3. Receive host messages

Add this listener after `render`:

```javascript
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
      : "Transaction confirmed.";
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
```

The listener accepts messages from the iframe's parent. Once it knows its Ownable ID, it checks that subsequent messages refer to the same instance.

A state message supplies `state.mood` and `actions.set_mood.enabled`. The host enables this action after resolving the NFT holder against the connected account. The widget validates the mood before using it as an array index.

A `contract_call_result` refers to a particular request ID. It releases the controls and displays the result, including wallet cancellation or a reverted transaction. The emoji is rendered from Ownable state, which arrives after processing the public event.

## 4. Declare the contract action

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
        {
          "binding": "nft.id"
        },
        {
          "input": "mood",
          "type": "uint8",
          "minimum": 0,
          "maximum": 4
        }
      ],
      "payment": {
        "quote": "quoteRequest()"
      }
    }
  },
  "mint": {
    "target": "bound_nft",
    "function": "mint(address,uint256)",
    "arguments": [
      {
        "input": "recipient",
        "type": "address"
      },
      {
        "binding": "nft.id"
      }
    ],
    "value": "0"
  }
}
```

The `mint` declaration describes the transaction used by the forge flow. It takes the selected recipient and the NFT ID already calculated by the Ownable. The host checks it against the recognized contract profile and runs it as the issuer. The widget's interactive action remains `set_mood`.

Read the action declaration from the action name down:

- `set_mood` is the action the widget requests.
- `bound_nft` tells the host to resolve the target from this Ownable's signed NFT binding.
- `setMood(uint256,uint8)` identifies the Solidity method.
- The first argument comes from the bound token ID; the second is a mood between 0 and 4.
- `quoteRequest()` supplies the ETH value for the selected payment mode.

The package includes this declaration. The host checks it against its supported `erc721-mood-v1` policy. It verifies the deployment signer against the Ownable issuer, resolves the chain and target, and constructs the transaction with the permitted arguments and payment. The confirmation shows the resulting contract call and ETH value.

## 5. Turn a click into a request

Add this code inside the script, before the message listener:

```javascript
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
```

For a click on **☀️** while the mood is 2, the request contains `action: "set_mood"` and `args: { mood: 3 }`. The host combines that with the declaration to call `MoodNFT.setMood(NFT_ID, 3)` on the bound address.

`request_id` connects this click to its result. The host replies with `type: "contract_call_result"`, the same `ownable_id` and `request_id`, and either a confirmed `transaction_hash` or `error: { code, message }`.

The message target is `"*"` because the widget can run in different wallet origins. The host checks the sending iframe and Ownable ID before handling the request.

## 6. Build and check the interaction

Rebuild:

```bash
yarn ownables:build nft-mood
```

On the [next page](deployment.md), we will deploy, issue and open this package. Use these checks when its widget is open:

| Action | Expected result |
| --- | --- |
| Open as Alice, the NFT holder | The middle emoji appears and both buttons are enabled |
| Click **☀️** | Buttons disable and the wallet requests confirmation for `setMood(NFT_ID, 3)` |
| Cancel the wallet request | An error message appears; buttons become available and the mood stays the same |
| Click again and confirm | The transaction succeeds and the Ownable state changes the emoji to 🙂 |
| Open as another account | The host disables mood actions |
| Reach mood 4 | The Happier button is disabled; Sadder remains available |

A successful click follows the full path: widget request, host validation, NFT holder check, Anchor fee payment, public event, Ownable replay, widget state.
