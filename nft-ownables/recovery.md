---
sidebar_label: Recover an interrupted flow
---

# Recover an interrupted flow

Use the NFT Mood package and deployed collection from [Deploy and use it](deployment.md). These exercises test interrupted requests after you have completed the normal forge, mint, mood and transfer flow.

The wallet saves each Ownable and its progress. Recovery continues that instance, with the same Ownable ID and calculated NFT ID.

## 1. Cancel a mint request

1. Start forging a second NFT Mood Ownable as the issuer, with Alice as recipient.
2. Sign the Ownable issuance and confirm its anchoring transaction.
3. Cancel the NFT mint confirmation.
4. Check that the Ownable remains in the list with **NFT mint pending**.
5. Reload, open that instance, and click **Retry mint**.
6. Confirm the transaction and wait for **Minted**.

Open **More information** before and after the retry. The Ownable ID and NFT ID should be unchanged. The wallet verifies the token's existence before constructing the retry.

## 2. Resume after an interrupted confirmation

1. Start another instance and confirm its mint transaction.
2. After submission, close the SDK tab before it displays the result.
3. Reopen the SDK and open the same instance.
4. Let the wallet reconcile its saved transaction with the chain.

If the mint succeeded, the wallet shows the confirmed transaction and actual holder. If it is pending, the wallet continues tracking it. If the wallet offers a retry after a failed transaction, it checks the token again before submitting.

The history should contain one successful mint for this instance. Compare the transaction's NFT ID with `get_info`.

## 3. Distinguish a connection error from an unminted NFT

Interrupt the wallet's RPC connection while it checks a pending mint. The wallet should show a connection failure and keep its last confirmed progress. Restore the connection and resume the existing instance.

A verified nonexistent-token result allows the forge flow to request its initial mint. An unavailable RPC provides no ownership evidence, so it leaves the token's state unresolved until the connection returns.

Similarly, a temporary Hub publication failure leaves the Ownable saved locally. Resume publication from that stage; the mint step proceeds after the Hub accepts its package and initial history.

## 4. Cancel a widget action

1. Open a minted Ownable as its holder and click **Happier**.
2. Cancel the contract call in the wallet.
3. Check that an error message appears and the buttons become available again.
4. Check that the emoji still shows its previous mood.
5. Click again, confirm the request and wait for the public event to update the mood.

The widget renders the Ownable's replayed state. A cancelled request produces no new public event.

## 5. Check a failed payment

Use a separate test instance and collection when exercising treasury exhaustion, so the primary example remains funded.

In sponsored EQTY mode, let the treasury fall below one event fee, then request a new mood. The wallet reports the failed simulation or reverted transaction. The Ownable's mood stays unchanged.

Fund the collection treasury using the issuer's transfer step from [Deploy and use it](deployment.md#5-fund-the-event-fees-and-change-the-mood), then request the action again. For an ETH quote that changes before submission, the wallet shows a fresh quote and requests a new confirmation.

## 6. Wait for indexed confirmation

After a successful mood transaction, the wallet may show the event as pending while the Hub indexes it. The receipt already identifies the NFT source, subject and payload. When the Hub confirms that event, the wallet updates its confirmation status and keeps a single application of the mood change.

Reopen the Ownable and compare its event history with the transaction receipt. The final state should agree with the confirmed event sequence.
