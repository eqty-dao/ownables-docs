/** @type {import('@docusaurus/plugin-content-docs').SidebarsConfig} */
const sidebars = {
  mainSidebar: [
    'README',
    'sdk',
    'my-first-ownable',
    'public-events',
    {
      type: 'category',
      label: 'NFT Ownables',
      link: { type: 'doc', id: 'nft-ownables/index' },
      items: [
        'nft-ownables/nft-contract',
        'nft-ownables/public-events',
        'nft-ownables/fees',
        'nft-ownables/ownable',
        'nft-ownables/widget',
        'nft-ownables/deployment',
        'nft-ownables/recovery',
      ],
    },
  ],
};

module.exports = sidebars;
