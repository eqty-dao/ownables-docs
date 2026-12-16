---
sidebar_label: Publish a mood event
---

# Publish a mood event

Work in `nft-mood-contract`, continuing with the four passing tests from the previous page.

A mood click will produce an Anchor `PublicEvent` log. It carries a **subject ID** identifying the Ownable, a **source** identifying the contract that called Anchor, an **event type** and ABI-encoded **data**. The Ownable will use these fields to accept and replay the action.

We will add this behavior in two steps: bind a token to a subject, then publish its mood.

## 1. Connect the NFT to Anchor

Create `src/IAnchor.sol`:

```solidity
// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

interface IAnchor {
    function emitPublicEvent(
        bytes32 subjectId, string calldata eventType, bytes calldata data
    ) external payable;
}
```

An interface describes a function on another contract. `MoodNFT` will call the existing Anchor deployment through this interface. `payable` allows the call to carry ETH; we will implement fee payment on the next page.

In `src/MoodNFT.sol`, add this import below the ERC-721 import:

```solidity
import {IAnchor} from "./IAnchor.sol";
```

Add a field inside `MoodNFT`:

```solidity
IAnchor public immutable anchor;
```

Replace its constructor with:

```solidity
constructor(address anchorAddress) ERC721("Ownable Mood", "MOOD") {
    issuer = msg.sender;
    anchor = IAnchor(anchorAddress);
}
```

The deployer chooses the Anchor address once. Local tests will use a small test double that emits the same event shape. Create `test/MockAnchor.sol`:

```solidity
// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {IAnchor} from "../src/IAnchor.sol";

contract MockAnchor is IAnchor {
    event PublicEvent(
        bytes32 indexed subjectId,
        address indexed source,
        string eventType,
        bytes data,
        uint64 timestamp
    );

    function emitPublicEvent(
        bytes32 subjectId, string calldata eventType, bytes calldata data
    ) external payable {
        emit PublicEvent(subjectId, msg.sender, eventType, data, uint64(block.timestamp));
    }
}
```

This mock records its caller as `source`, just like Anchor. It lets us inspect emitted events in a local test. We will extend it to charge fees on the next page, then use the real Anchor deployment on Base Sepolia.

In `test/MoodNFT.t.sol`, add the mock import:

```solidity
import {MockAnchor} from "./MockAnchor.sol";
```

Add this field inside `MoodNFTTest`:

```solidity
MockAnchor anchor;
```

In `setUp`, replace `nft = new MoodNFT();` with:

```solidity
anchor = new MockAnchor();
nft = new MoodNFT(address(anchor));
```

Run `forge test -vv`. The same four tests should pass using the new constructor.

## 2. Use the NFT ID as the event subject

The Ownable contract receives its own ID while being forged. It hashes the decoded hexadecimal ID with Keccak-256 and converts the resulting 32 bytes into its NFT's `uint256` ID. Its `get_info` response contains that ID together with the NFT contract address and network.

We will forge the Ownable first, read its calculated NFT ID, then mint the NFT with that ID. The contract can be forged while the NFT is still unminted.

For an application event the NFT contract converts its token ID back to `bytes32`. This produces the same Anchor subject:

```solidity
bytes32 subjectId = bytes32(tokenId);
```

This cast preserves all 256 bits. In our tests `TOKEN_ID` comes from `keccak256(hex"00")`, so `bytes32(TOKEN_ID)` is the subject of that test Ownable. Keep using the test constant introduced on the previous page.

## 3. Let the holder publish a mood

Add this function inside `MoodNFT`:

```solidity
function setMood(uint256 tokenId, uint8 mood) external {
    require(ownerOf(tokenId) == msg.sender, "Only NFT holder");
    require(mood <= 4, "Invalid mood");

    bytes32 subjectId = bytes32(tokenId);
    anchor.emitPublicEvent(subjectId, "set_mood", abi.encode(tokenId, mood));
}
```

`ownerOf(tokenId)` checks the holder at transaction time. Moods are numbered 0 to 4, from 😭 to 😄. The subject is derived from the token ID and selects the Ownable stream; the payload contains the token ID and mood.

`abi.encode(tokenId, mood)` produces two ABI words, each 32 bytes. The Rust Ownable will decode the same `(uint256, uint8)` layout. Putting the token ID in the payload lets it check which token the action belongs to.

## 4. Inspect the event in a test

Add this event declaration inside `MoodNFTTest`. It lets the test describe the expected log:

```solidity
event PublicEvent(
    bytes32 indexed subjectId, address indexed source,
    string eventType, bytes data, uint64 timestamp
);
```

Then add the event test:

```solidity
function testHolderPublishesMood() public {
    nft.mint(alice, TOKEN_ID);
        vm.expectEmit(true, true, false, true, address(anchor));
    emit PublicEvent(
        bytes32(TOKEN_ID), address(nft), "set_mood", abi.encode(uint256(TOKEN_ID), uint8(3)),
        uint64(block.timestamp)
    );
    vm.prank(alice);
    nft.setMood(TOKEN_ID, 3);
}
```

`expectEmit` checks both indexed fields and the remaining event data, including the emitting contract. The expected emitter is Anchor, while the expected `source` is `MoodNFT`. That distinction is what the Ownable will verify later.

Run this test with a call trace:

```bash
forge test --match-test testHolderPublishesMood -vvvv
```

Read the trace from the `MoodNFT::setMood` call to `MockAnchor::emitPublicEvent`. The mock emits `PublicEvent` with the derived subject, NFT source and encoded mood. This shows the complete contract-to-Anchor call path.

## 5. Exercise the rejected requests and a transfer

Add these tests inside `MoodNFTTest`:

```solidity
function testUnknownTokenCannotPublish() public {
    vm.prank(alice);
    vm.expectRevert(abi.encodeWithSignature("ERC721NonexistentToken(uint256)", TOKEN_ID));
    nft.setMood(TOKEN_ID, 3);
}
function testOtherAccountCannotSetMood() public {
    nft.mint(alice, TOKEN_ID);
        vm.prank(bob);
    vm.expectRevert("Only NFT holder");
    nft.setMood(TOKEN_ID, 3);
}

function testMoodMustBeInRange() public {
    nft.mint(alice, TOKEN_ID);
        vm.prank(alice);
    vm.expectRevert("Invalid mood");
    nft.setMood(TOKEN_ID, 5);
}

function testTransferChangesWhoCanSetMood() public {
    nft.mint(alice, TOKEN_ID);
        vm.prank(alice);
    nft.safeTransferFrom(alice, bob, TOKEN_ID);
    vm.prank(alice);
    vm.expectRevert("Only NFT holder");
    nft.setMood(TOKEN_ID, 3);
    vm.prank(bob);
    nft.setMood(TOKEN_ID, 3);
}
```

The rejection cases establish the action's rules: the NFT must exist, the caller must hold it, and the mood must fit the five-value range. The last test transfers the NFT and then calls `setMood` from both accounts. Bob gains control through ERC-721 ownership.

Run `forge test -vv`. Expect nine passing tests. Next we will [pay the event fee](fees.md) so this call path also works with a fee-charging Anchor.
