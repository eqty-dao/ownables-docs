---
sidebar_label: An NFT and its holder
---

# An NFT and its holder

Work in `nft-mood-contract`. We will first deploy an empty NFT collection, then add minting and prove that transferring the NFT changes its holder.

## 1. Give the collection a name and issuer

Create `src/MoodNFT.sol` with this small starting contract:

```solidity
// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {ERC721} from "@openzeppelin/contracts/token/ERC721/ERC721.sol";

contract MoodNFT is ERC721 {
    address public immutable issuer;

    constructor() ERC721("Ownable Mood", "MOOD") {
        issuer = msg.sender;
    }
}
```

`ERC721` provides `name`, `symbol`, `ownerOf` and transfer functions. Its constructor names this collection **Ownable Mood**, with the symbol **MOOD**.

`msg.sender` is the account deploying this contract. We store it as `issuer`. `immutable` fixes that address at deployment. We will use it to authorize minting; each token has its own holder, recorded by ERC-721.

The mint function will eventually receive the ID returned by the forged Ownable. For the local tests we use the subject hash of the test Ownable ID `00`. This gives the tests a full-width ID before the Rust contract is introduced.

## 2. Test the deployment

Create `test/MoodNFT.t.sol`:

```solidity
// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Test} from "forge-std/Test.sol";
import {MoodNFT} from "../src/MoodNFT.sol";

contract MoodNFTTest is Test {
    MoodNFT nft;
    address alice;
    address bob;
    uint256 constant TOKEN_ID = uint256(keccak256(hex"00"));

    function setUp() public {
        alice = makeAddr("alice");
        bob = makeAddr("bob");
        nft = new MoodNFT();
    }

    function testDeploymentRecordsIssuer() public view {
        assertEq(nft.issuer(), address(this));
        assertEq(nft.name(), "Ownable Mood");
        assertEq(nft.symbol(), "MOOD");
    }
}
```

Foundry calls `setUp` before each test. `makeAddr` creates stable test addresses for Alice and Bob. The test contract deploys `MoodNFT`, so `address(this)` is its issuer.

Run the first test:

```bash
forge test --match-test testDeploymentRecordsIssuer -vv
```

Expect one passing test. It checks the actual deployed contract's issuer, name and symbol.

## 3. Let the issuer mint a token

Add this modifier and function inside `MoodNFT`, after its constructor:

```solidity
modifier onlyIssuer() {
    require(msg.sender == issuer, "Only issuer");
    _;
}

function mint(address to, uint256 tokenId) external onlyIssuer {
    _safeMint(to, tokenId);
}
```

A modifier runs before the function body. Here it requires the caller to be the deployment issuer. The `_` marks where the function body runs after that check.

`_safeMint(to, tokenId)` creates one token with that ID and assigns it to `to`. For a contract recipient it also checks that the recipient supports receiving ERC-721 tokens. We will mint this test NFT to Alice.

Add these two tests inside `MoodNFTTest`:

```solidity
function testIssuerMintsToAlice() public {
    nft.mint(alice, TOKEN_ID);
    assertEq(nft.ownerOf(TOKEN_ID), alice);
}

function testAliceCannotMint() public {
    vm.prank(alice);
    vm.expectRevert("Only issuer");
    nft.mint(alice, TOKEN_ID);
}
```

In the first test, the issuer calls `mint`. In the second, `vm.prank(alice)` makes Alice the caller of the next contract call, and `vm.expectRevert` checks the rejection reason. Foundry's cheatcodes change the test environment to exercise both roles.

Run all tests:

```bash
forge test -vv
```

Expect three passing tests: deployment, issuer minting and rejected holder minting.

## 4. Transfer the token

Add one more test inside `MoodNFTTest`:

```solidity
function testHolderCanTransfer() public {
    nft.mint(alice, TOKEN_ID);
    vm.prank(alice);
    nft.safeTransferFrom(alice, bob, TOKEN_ID);
    assertEq(nft.ownerOf(TOKEN_ID), bob);
    assertEq(nft.issuer(), address(this));
}
```

Alice signs the transfer as the current holder. `ownerOf(TOKEN_ID)` then returns Bob. The issuer stays the original deployer: issuer and holder serve different roles.

Run `forge test -vv` again. All four tests should pass. Each test starts with fresh state, so the transfer test does not depend on the minting test running first.

At this point the ERC-721 ownership flow works. Next we will let that holder [publish a mood event](public-events.md).
