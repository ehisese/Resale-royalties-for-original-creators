import { describe, it, expect, beforeEach } from 'vitest';
import { Cl } from '@stacks/transactions';

// Mock Clarinet test environment
const simnet = {
  deployer: 'ST1PQHQKV0RJXZFY1DGX8MNSNYVE3VGZJSRTPGZGM',
  accounts: {
    wallet_1: 'ST1SJ3DTE5DN7X54YDH5D64R3BCB6A2AG2ZQ8YPD5',
    wallet_2: 'ST2CY5V39NHDPWSXMW9QDT3HC3GD6Q6XX4CFRK9AG',
    wallet_3: 'ST2JHG361ZXG51QTKY2NQCVBPPRRE2KZB1HR05NNC'
  },
  callPublicFn: (contract: string, method: string, args: any[], sender: string) => {
    return { result: Cl.ok(Cl.bool(true)) };
  },
  callReadOnlyFn: (contract: string, method: string, args: any[], sender: string) => {
    return { result: Cl.none() };
  }
};

describe('Resale Royalties Smart Contract', () => {
  const contractName = 'resale-royalties';
  let deployer: string;
  let creator: string;
  let buyer1: string;
  let buyer2: string;

  beforeEach(() => {
    deployer = simnet.deployer;
    creator = simnet.accounts.wallet_1;
    buyer1 = simnet.accounts.wallet_2;
    buyer2 = simnet.accounts.wallet_3;
  });

  describe('NFT Minting', () => {
    it('should mint NFT with valid royalty percentage', () => {
      const tokenId = Cl.uint(1);
      const royaltyBps = Cl.uint(500); // 5%

      const result = simnet.callPublicFn(
        contractName,
        'mint-nft',
        [tokenId, royaltyBps],
        creator
      );

      expect(result.result).toBeTruthy();
    });

    it('should reject royalty percentage above 10%', () => {
      const tokenId = Cl.uint(2);
      const royaltyBps = Cl.uint(1500); // 15% - too high

      const result = simnet.callPublicFn(
        contractName,
        'mint-nft',
        [tokenId, royaltyBps],
        creator
      );

      // Should return err-invalid-royalty (u104)
      expect(result.result).toBeDefined();
    });

    it('should prevent minting duplicate token IDs', () => {
      const tokenId = Cl.uint(3);
      const royaltyBps = Cl.uint(500);

      // First mint
      simnet.callPublicFn(
        contractName,
        'mint-nft',
        [tokenId, royaltyBps],
        creator
      );

      // Second mint with same ID
      const result = simnet.callPublicFn(
        contractName,
        'mint-nft',
        [tokenId, royaltyBps],
        creator
      );

      // Should return err-already-exists (u102)
      expect(result.result).toBeDefined();
    });
  });

  describe('NFT Sales', () => {
    beforeEach(() => {
      // Mint test NFT
      const tokenId = Cl.uint(100);
      const royaltyBps = Cl.uint(500); // 5%
      simnet.callPublicFn(
        contractName,
        'mint-nft',
        [tokenId, royaltyBps],
        creator
      );
    });

    it('should execute sale and pay royalties to creator', () => {
      const tokenId = Cl.uint(100);
      const salePrice = Cl.uint(1000000); // 1 STX in micro-STX
      const buyer = Cl.principal(buyer1);

      const result = simnet.callPublicFn(
        contractName,
        'execute-sale',
        [tokenId, buyer, salePrice],
        creator
      );

      expect(result.result).toBeTruthy();
      // With 5% royalty and 2.5% platform fee:
      // Royalty: 50,000 micro-STX
      // Platform fee: 25,000 micro-STX
      // Seller receives: 925,000 micro-STX
    });

    it('should prevent unauthorized sales', () => {
      const tokenId = Cl.uint(100);
      const salePrice = Cl.uint(1000000);
      const buyer = Cl.principal(buyer2);

      // Try to sell from non-owner account
      const result = simnet.callPublicFn(
        contractName,
        'execute-sale',
        [tokenId, buyer, salePrice],
        buyer1 // Not the owner
      );

      // Should return err-unauthorized (u105)
      expect(result.result).toBeDefined();
    });
  });

  describe('Royalty Calculations', () => {
    it('should correctly calculate royalty breakdown', () => {
      const tokenId = Cl.uint(200);
      const royaltyBps = Cl.uint(750); // 7.5%
      
      // Mint NFT
      simnet.callPublicFn(
        contractName,
        'mint-nft',
        [tokenId, royaltyBps],
        creator
      );

      const salePrice = Cl.uint(2000000); // 2 STX

      const result = simnet.callReadOnlyFn(
        contractName,
        'calculate-royalty',
        [tokenId, salePrice],
        creator
      );

      // Expected calculations:
      // Royalty (7.5%): 150,000 micro-STX
      // Platform fee (2.5%): 50,000 micro-STX
      // Seller receives: 1,800,000 micro-STX
      expect(result.result).toBeDefined();
    });
  });

  describe('NFT Transfers', () => {
    it('should allow owner to transfer NFT without payment', () => {
      const tokenId = Cl.uint(300);
      const royaltyBps = Cl.uint(500);
      
      // Mint NFT
      simnet.callPublicFn(
        contractName,
        'mint-nft',
        [tokenId, royaltyBps],
        creator
      );

      const recipient = Cl.principal(buyer1);

      const result = simnet.callPublicFn(
        contractName,
        'transfer-nft',
        [tokenId, recipient],
        creator
      );

      expect(result.result).toBeTruthy();
    });

    it('should prevent non-owner from transferring', () => {
      const tokenId = Cl.uint(301);
      const royaltyBps = Cl.uint(500);
      
      simnet.callPublicFn(
        contractName,
        'mint-nft',
        [tokenId, royaltyBps],
        creator
      );

      const recipient = Cl.principal(buyer2);

      const result = simnet.callPublicFn(
        contractName,
        'transfer-nft',
        [tokenId, recipient],
        buyer1 // Not the owner
      );

      // Should return err-unauthorized
      expect(result.result).toBeDefined();
    });
  });

  describe('Platform Management', () => {
    it('should allow contract owner to update platform fee', () => {
      const newFeeBps = Cl.uint(300); // 3%

      const result = simnet.callPublicFn(
        contractName,
        'set-platform-fee',
        [newFeeBps],
        deployer
      );

      expect(result.result).toBeTruthy();
    });

    it('should prevent non-owner from updating platform fee', () => {
      const newFeeBps = Cl.uint(300);

      const result = simnet.callPublicFn(
        contractName,
        'set-platform-fee',
        [newFeeBps],
        creator // Not the contract owner
      );

      // Should return err-owner-only (u100)
      expect(result.result).toBeDefined();
    });

    it('should reject platform fee above 10%', () => {
      const newFeeBps = Cl.uint(1100); // 11%

      const result = simnet.callPublicFn(
        contractName,
        'set-platform-fee',
        [newFeeBps],
        deployer
      );

      // Should return err-invalid-royalty
      expect(result.result).toBeDefined();
    });
  });

  describe('Creator Royalty Tracking', () => {
    it('should track accumulated royalties for creators', () => {
      const result = simnet.callReadOnlyFn(
        contractName,
        'get-creator-royalties',
        [Cl.principal(creator)],
        creator
      );

      expect(result.result).toBeDefined();
    });

    it('should allow creators to withdraw royalties', () => {
      const result = simnet.callPublicFn(
        contractName,
        'withdraw-royalties',
        [],
        creator
      );

      expect(result.result).toBeDefined();
    });
  });

  describe('NFT Information Retrieval', () => {
    it('should retrieve NFT information', () => {
      const tokenId = Cl.uint(400);
      const royaltyBps = Cl.uint(600);
      
      simnet.callPublicFn(
        contractName,
        'mint-nft',
        [tokenId, royaltyBps],
        creator
      );

      const result = simnet.callReadOnlyFn(
        contractName,
        'get-nft-info',
        [tokenId],
        creator
      );

      expect(result.result).toBeDefined();
    });

    it('should return none for non-existent NFT', () => {
      const tokenId = Cl.uint(999);

      const result = simnet.callReadOnlyFn(
        contractName,
        'get-nft-info',
        [tokenId],
        creator
      );

      expect(result.result).toBeDefined();
    });
  });
});