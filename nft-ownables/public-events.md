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

## 2. Bind token #17 to an Ownable subject

Add this mapping and function inside `MoodNFT`:

```solidity
mapping(uint256 => bytes32) public subjects;

function bind(uint256 tokenId, bytes32 subjectId) external onlyIssuer {
    ownerOf(tokenId);
    require(subjectId != bytes32(0), "Empty subject");
    require(subjects[tokenId] == bytes32(0), "Already bound");
    subjects[tokenId] = subjectId;
}
```

`subjects[17]` stores the event-stream identifier for token #17. Calling `ownerOf` first checks that the token exists. The other checks require a nonempty subject and make the association permanent after the issuer sets it.

For the local tests, add this constant inside `MoodNFTTest`:

```solidity
bytes32 constant SUBJECT = keccak256("test-ownable");
```

It is an arbitrary test identifier. During deployment we will copy the real subject ID from the issued Ownable.

Add the binding tests inside `MoodNFTTest`:

```solidity
function testOnlyIssuerCanBind() public {
    nft.mint(alice, 17);
    vm.prank(alice);
    vm.expectRevert("Only issuer");
    nft.bind(17, SUBJECT);
}

function testBindingIsFixed() public {
    nft.mint(alice, 17);
    nft.bind(17, SUBJECT);
    assertEq(nft.subjects(17), SUBJECT);
    vm.expectRevert("Already bound");
    nft.bind(17, keccak256("different-subject"));
}
```

Run `forge test -vv`. Expect six passing tests. These establish who can bind a token and that the subject cannot be changed afterwards.

## 3. Let the holder publish a mood

Add this function inside `MoodNFT`:

```solidity
function setMood(uint256 tokenId, uint8 mood) external {
    require(ownerOf(tokenId) == msg.sender, "Only NFT holder");
    require(mood <= 4, "Invalid mood");
    bytes32 subjectId = subjects[tokenId];
    require(subjectId != bytes32(0), "Not bound");
    anchor.emitPublicEvent(subjectId, "set_mood", abi.encode(tokenId, mood));
}
```

`ownerOf(tokenId)` checks the holder at transaction time. Moods are numbered 0 to 4, from 😭 to 😄. The subject selects the Ownable stream; the payload contains the token ID and mood.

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
    nft.mint(alice, 17);
    nft.bind(17, SUBJECT);
    vm.expectEmit(true, true, false, true, address(anchor));
    emit PublicEvent(
        SUBJECT, address(nft), "set_mood", abi.encode(uint256(17), uint8(3)),
        uint64(block.timestamp)
    );
    vm.prank(alice);
    nft.setMood(17, 3);
}
```

`expectEmit` checks both indexed fields and the remaining event data, including the emitting contract. The expected emitter is Anchor, while the expected `source` is `MoodNFT`. That distinction is what the Ownable will verify later.

Run this test with a call trace:

```bash
forge test --match-test testHolderPublishesMood -vvvv
```

Read the trace from the `MoodNFT::setMood` call to `MockAnchor::emitPublicEvent`. The mock emits `PublicEvent` with the bound subject, NFT source and encoded mood. This shows the complete contract-to-Anchor call path.

## 5. Exercise the rejected requests and a transfer

Add these tests inside `MoodNFTTest`:

```solidity
function testUnboundTokenCannotPublish() public {
    nft.mint(alice, 17);
    vm.prank(alice);
    vm.expectRevert("Not bound");
    nft.setMood(17, 3);
}
function testOtherAccountCannotSetMood() public {
    nft.mint(alice, 17);
    nft.bind(17, SUBJECT);
    vm.prank(bob);
    vm.expectRevert("Only NFT holder");
    nft.setMood(17, 3);
}

function testMoodMustBeInRange() public {
    nft.mint(alice, 17);
    nft.bind(17, SUBJECT);
    vm.prank(alice);
    vm.expectRevert("Invalid mood");
    nft.setMood(17, 5);
}

function testTransferChangesWhoCanSetMood() public {
    nft.mint(alice, 17);
    nft.bind(17, SUBJECT);
    vm.prank(alice);
    nft.safeTransferFrom(alice, bob, 17);
    vm.prank(alice);
    vm.expectRevert("Only NFT holder");
    nft.setMood(17, 3);
    vm.prank(bob);
    nft.setMood(17, 3);
}
```

The first three rejection cases establish the action's rules: a token needs a subject, the caller must hold it, and the mood must fit the five-value range. The last test transfers the NFT and then calls `setMood` from both accounts. Bob gains control through ERC-721 ownership.

Run `forge test -vv`. Expect eleven passing tests. Next we will [pay the event fee](fees.md) so this call path also works with a fee-charging Anchor.
