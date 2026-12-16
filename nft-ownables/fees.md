---
sidebar_label: Pay the event fee
---

# Pay the event fee

Work in `nft-mood-contract`. We will make the NFT treasury pay the Anchor fee, then add ETH payment and request revenue. The same holder action will work in all three modes.

There are two costs: the transaction sender pays blockchain gas in ETH; Anchor also charges an event fee. This page controls the event fee.

## 1. Add fee quotes to the Anchor interface

Add these two signatures inside `IAnchor` in `src/IAnchor.sol`:

```solidity
function quoteEqtyCost(uint256 count) external view returns (uint256);
function quoteEthCost(uint256 count) external view returns (uint256);
```

The `count` is the number of events. Each mood request publishes one event, so the NFT will quote for `1`.

## 2. Make the test Anchor charge a fee

Create `test/MockEqty.sol`:

```solidity
// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {ERC20Burnable} from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Burnable.sol";

contract MockEqty is ERC20, ERC20Burnable {
    constructor() ERC20("Test EQTY", "tEQTY") {}

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }
}
```

The test token can mint a treasury balance. Its inherited `burnFrom` consumes tokens using an allowance, matching the payment mechanism that Anchor uses for EQTY.

Add this import to `test/MockAnchor.sol`:

```solidity
import {MockEqty} from "./MockEqty.sol";
```

Add these fields, constructor and quote functions inside `MockAnchor`:

```solidity
MockEqty public immutable eqty;
uint256 public constant EQTY_FEE = 100;
uint256 public constant ETH_FEE = 0.000001 ether;

constructor(MockEqty eqtyToken) {
    eqty = eqtyToken;
}

function quoteEqtyCost(uint256 count) external pure returns (uint256) {
    return EQTY_FEE * count;
}

function quoteEthCost(uint256 count) external pure returns (uint256) {
    return ETH_FEE * count;
}
```

Replace its `emitPublicEvent` function with:

```solidity
function emitPublicEvent(
    bytes32 subjectId, string calldata eventType, bytes calldata data
) external payable {
    if (msg.value > 0) {
        require(msg.value >= ETH_FEE, "Insufficient ETH fee");
    } else {
        eqty.burnFrom(msg.sender, EQTY_FEE);
    }
    emit PublicEvent(subjectId, msg.sender, eventType, data, uint64(block.timestamp));
}
```

This mock now exercises both payment branches. A call carrying ETH must cover the ETH fee; a zero-value call burns EQTY from the caller. The event is emitted after payment succeeds.

## 3. Pay from the NFT treasury

In `src/MoodNFT.sol`, add these imports:

```solidity
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
```

`SafeERC20` wraps token calls and checks their results. `ReentrancyGuard` protects the action while it calls external contracts.

Change the contract declaration to:

```solidity
contract MoodNFT is ERC721, ReentrancyGuard {
```

Add these declarations inside the contract:

```solidity
using SafeERC20 for IERC20;
IERC20 public immutable eqty;
```

Replace its constructor with:

```solidity
constructor(address anchorAddress, address eqtyAddress)
    ERC721("Ownable Mood", "MOOD")
{
    require(anchorAddress != address(0) && eqtyAddress != address(0), "Zero address");
    issuer = msg.sender;
    anchor = IAnchor(anchorAddress);
    eqty = IERC20(eqtyAddress);
}
```

Add `nonReentrant` after `external` on `setMood`. Then insert this payment code immediately before its `anchor.emitPublicEvent` call:

```solidity
uint256 fee = anchor.quoteEqtyCost(1);
require(eqty.balanceOf(address(this)) >= fee, "Fund EQTY treasury");
eqty.forceApprove(address(anchor), fee);
```

The NFT owns the treasury. It quotes the fee and grants Anchor exactly that allowance from its own balance. Anchor burns the fee when publishing the event. If payment fails, the entire transaction reverts.

## 4. Fund each test and inspect the balance

In `test/MoodNFT.t.sol`, add this import and field:

```solidity
import {MockEqty} from "./MockEqty.sol";
```

```solidity
MockEqty eqty;
```

In `setUp`, replace the Anchor and NFT deployment lines with:

```solidity
eqty = new MockEqty();
anchor = new MockAnchor(eqty);
nft = new MoodNFT(address(anchor), address(eqty));
eqty.mint(address(nft), 1000);
```

The fixture gives every test ten event fees, in raw test-token units. Run `forge test -vv`: all eleven existing tests should still pass, now with actual token burns.

Add these tests inside `MoodNFTTest`:

```solidity
function testContractPaysEqtyFee() public {
    nft.mint(alice, 17);
    nft.bind(17, SUBJECT);
    uint256 beforeBalance = eqty.balanceOf(address(nft));
    vm.prank(alice);
    nft.setMood(17, 3);
    assertEq(eqty.balanceOf(address(nft)), beforeBalance - anchor.EQTY_FEE());
    assertEq(eqty.balanceOf(alice), 0);
    assertEq(eqty.allowance(address(nft), address(anchor)), 0);
}

function testEmptyTreasuryReverts() public {
    nft.mint(alice, 17);
    nft.bind(17, SUBJECT);
    uint256 balance = eqty.balanceOf(address(nft));
    vm.prank(address(nft));
    eqty.burn(balance);
    vm.prank(alice);
    vm.expectRevert("Fund EQTY treasury");
    nft.setMood(17, 3);
}
```

The first test checks that one click reduces the NFT treasury by exactly one fee and consumes the allowance. Alice starts with zero EQTY and the action succeeds. The second empties the treasury and verifies the request is rejected.

Run `forge test -vv`. Expect thirteen passing tests.

## 5. Quote an ETH request payment

We will support these choices:

| Mode | ETH sent with `setMood` | Anchor event fee | Revenue |
| --- | --- | --- | --- |
| `Eqty` (`0`) | 0 | NFT treasury EQTY | 0 |
| `Eth` (`1`) | Anchor's ETH quote | Forwarded ETH | 0 |
| `EqtyWithRevenue` (`2`) | Issuer's request price | NFT treasury EQTY | NFT keeps ETH |

Add the following declarations and functions inside `MoodNFT`:

```solidity
enum FeeMode { Eqty, Eth, EqtyWithRevenue }
FeeMode public feeMode;
uint256 public requestPrice;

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
```

The issuer selects the fee mode. Solidity initializes the enum to `Eqty`, its first value. `quoteRequest()` is what the wallet reads before constructing an action: it gives the exact ETH value to attach.

## 6. Route the payment

Make `setMood` payable and replace its fee-approval block and Anchor call with the routing code below. Keep the existing holder, mood and subject checks. The complete function now reads:

```solidity
function setMood(uint256 tokenId, uint8 mood) external payable nonReentrant {
    require(ownerOf(tokenId) == msg.sender, "Only NFT holder");
    require(mood <= 4, "Invalid mood");
    bytes32 subjectId = subjects[tokenId];
    require(subjectId != bytes32(0), "Not bound");
    require(msg.value == quoteRequest(), "Incorrect payment");
    uint256 ethFee = feeMode == FeeMode.Eth ? msg.value : 0;
    if (ethFee == 0) {
        uint256 fee = anchor.quoteEqtyCost(1);
        require(eqty.balanceOf(address(this)) >= fee, "Fund EQTY treasury");
        eqty.forceApprove(address(anchor), fee);
    }
    anchor.emitPublicEvent{value: ethFee}(
        subjectId, "set_mood", abi.encode(tokenId, mood)
    );
}
```

`msg.value` is the ETH attached to this request. In `Eth` mode it goes to Anchor. In `EqtyWithRevenue` mode it remains in the NFT, while Anchor receives a zero-value call and burns treasury EQTY.

The exact-value check also catches a changed quote between preparing and submitting a transaction. The wallet can fetch a fresh quote and ask the holder to confirm that payment.

Add this import to `test/MoodNFT.t.sol`:

```solidity
import {IAnchor} from "../src/IAnchor.sol";
```

Then add these tests inside `MoodNFTTest`:

```solidity
function testHolderPaysEthFee() public {
    nft.mint(alice, 17);
    nft.bind(17, SUBJECT);
    nft.setFees(MoodNFT.FeeMode.Eth, 0);
    uint256 fee = nft.quoteRequest();
    uint256 eqtyBefore = eqty.balanceOf(address(nft));
    vm.deal(alice, 1 ether);
    vm.prank(alice);
    nft.setMood{value: fee}(17, 3);
    assertEq(address(anchor).balance, fee);
    assertEq(address(nft).balance, 0);
    assertEq(eqty.balanceOf(address(nft)), eqtyBefore);
}

function testIncorrectPaymentReverts() public {
    nft.mint(alice, 17);
    nft.bind(17, SUBJECT);
    nft.setFees(MoodNFT.FeeMode.Eth, 0);
    vm.prank(alice);
    vm.expectRevert("Incorrect payment");
    nft.setMood(17, 3);
    assertEq(address(anchor).balance, 0);
    assertEq(eqty.balanceOf(address(nft)), 1000);
}

function testZeroEthQuoteUsesEqty() public {
    nft.mint(alice, 17);
    nft.bind(17, SUBJECT);
    nft.setFees(MoodNFT.FeeMode.Eth, 0);
    vm.mockCall(address(anchor), abi.encodeWithSelector(
        IAnchor.quoteEthCost.selector, uint256(1)
    ), abi.encode(uint256(0)));
    vm.prank(alice);
    nft.setMood(17, 3);
    assertEq(eqty.balanceOf(address(nft)), 900);
}
```

`vm.deal` gives Alice test ETH. The first test verifies that ETH reaches Anchor while the EQTY treasury stays intact. The second supplies an incorrect value and checks that payment is rolled back. The third sets the ETH quote to zero: Anchor's zero-value path selects EQTY, so the treasury pays in that case.

Run `forge test -vv`. Expect sixteen passing tests.

## 7. Collect request revenue

Add this function inside `MoodNFT`:

```solidity
function withdrawRevenue(address payable recipient) external onlyIssuer nonReentrant {
    require(recipient != address(0), "Zero recipient");
    (bool success,) = recipient.call{value: address(this).balance}("");
    require(success, "Withdrawal failed");
}
```

Revenue accumulates in the NFT contract. Only the issuer can withdraw it, to a chosen recipient. The low-level ETH transfer reports success, which the function checks. The reentrancy guard also covers this external call.

Add the revenue tests:

```solidity
function testRequestRevenueStaysInNft() public {
    nft.mint(alice, 17);
    nft.bind(17, SUBJECT);
    nft.setFees(MoodNFT.FeeMode.EqtyWithRevenue, 0.000001 ether);
    uint256 price = nft.quoteRequest();
    vm.deal(alice, 1 ether);
    vm.prank(alice);
    nft.setMood{value: price}(17, 3);
    assertEq(address(nft).balance, price);
    assertEq(address(anchor).balance, 0);
    assertEq(eqty.balanceOf(address(nft)), 900);
}

function testIssuerWithdrawsRevenue() public {
    vm.deal(address(nft), 0.000001 ether);
    nft.withdrawRevenue(payable(bob));
    assertEq(bob.balance, 0.000001 ether);
    assertEq(address(nft).balance, 0);
}

function testHolderCannotWithdrawRevenue() public {
    vm.deal(address(nft), 0.000001 ether);
    vm.prank(alice);
    vm.expectRevert("Only issuer");
    nft.withdrawRevenue(payable(alice));
    assertEq(address(nft).balance, 0.000001 ether);
}
```

Run `forge test -vv`. Expect nineteen passing tests. Then inspect a revenue-paying request:

```bash
forge test --match-test testRequestRevenueStaysInNft -vvvv
```

The trace shows Alice paying the NFT, the NFT approving EQTY, and Anchor burning that EQTY. The assertions verify where both currencies end up.

The contract is ready. Next we will [build the Ownable](ownable.md) that turns these public events into widget state.
