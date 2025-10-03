;; Resale Royalties Smart Contract
;; Enables original creators to receive royalties on secondary sales

;; Constants
(define-constant contract-owner tx-sender)
(define-constant err-owner-only (err u100))
(define-constant err-not-found (err u101))
(define-constant err-already-exists (err u102))
(define-constant err-insufficient-payment (err u103))
(define-constant err-invalid-royalty (err u104))
(define-constant err-unauthorized (err u105))
(define-constant err-transfer-failed (err u106))

;; Maximum royalty percentage (10% = 1000 basis points)
(define-constant max-royalty-bps u1000)

;; Data Variables
(define-data-var platform-fee-bps uint u250) ;; 2.5% platform fee

;; Data Maps
;; Store NFT metadata with creator and royalty info
(define-map nfts
  { token-id: uint }
  {
    creator: principal,
    current-owner: principal,
    royalty-bps: uint, ;; basis points (100 bps = 1%)
    last-sale-price: uint,
    total-sales: uint
  }
)

;; Track sales history
(define-map sales-history
  { token-id: uint, sale-id: uint }
  {
    seller: principal,
    buyer: principal,
    price: uint,
    royalty-paid: uint,
    timestamp: uint
  }
)

;; Counter for sale IDs per token
(define-map sale-counters
  { token-id: uint }
  { count: uint }
)

;; Track accumulated royalties for creators
(define-map creator-royalties
  { creator: principal }
  { total-earned: uint, withdrawable: uint }
)

;; Read-only functions

(define-read-only (get-nft-info (token-id uint))
  (map-get? nfts { token-id: token-id })
)

(define-read-only (get-sale-history (token-id uint) (sale-id uint))
  (map-get? sales-history { token-id: token-id, sale-id: sale-id })
)

(define-read-only (get-creator-royalties (creator principal))
  (default-to 
    { total-earned: u0, withdrawable: u0 }
    (map-get? creator-royalties { creator: creator })
  )
)

(define-read-only (calculate-royalty (token-id uint) (sale-price uint))
  (match (map-get? nfts { token-id: token-id })
    nft-data
      (let
        (
          (royalty-amount (/ (* sale-price (get royalty-bps nft-data)) u10000))
          (platform-fee (/ (* sale-price (var-get platform-fee-bps)) u10000))
          (seller-receives (- (- sale-price royalty-amount) platform-fee))
        )
        (ok {
          royalty-amount: royalty-amount,
          platform-fee: platform-fee,
          seller-receives: seller-receives
        })
      )
    (err err-not-found)
  )
)

(define-read-only (get-platform-fee)
  (var-get platform-fee-bps)
)

;; Public functions

;; Mint new NFT with royalty settings
(define-public (mint-nft (token-id uint) (royalty-bps uint))
  (begin
    (asserts! (<= royalty-bps max-royalty-bps) err-invalid-royalty)
    (asserts! (is-none (map-get? nfts { token-id: token-id })) err-already-exists)
    
    (map-set nfts
      { token-id: token-id }
      {
        creator: tx-sender,
        current-owner: tx-sender,
        royalty-bps: royalty-bps,
        last-sale-price: u0,
        total-sales: u0
      }
    )
    
    (map-set sale-counters
      { token-id: token-id }
      { count: u0 }
    )
    
    (ok true)
  )
)

;; Execute a resale with automatic royalty payment
(define-public (execute-sale (token-id uint) (buyer principal) (sale-price uint))
  (let
    (
      (nft-data (unwrap! (map-get? nfts { token-id: token-id }) err-not-found))
      (seller tx-sender)
      (creator (get creator nft-data))
      (royalty-bps (get royalty-bps nft-data))
      (royalty-amount (/ (* sale-price royalty-bps) u10000))
      (platform-fee (/ (* sale-price (var-get platform-fee-bps)) u10000))
      (seller-amount (- (- sale-price royalty-amount) platform-fee))
      (sale-counter (default-to { count: u0 } (map-get? sale-counters { token-id: token-id })))
      (new-sale-id (+ (get count sale-counter) u1))
    )
    
    ;; Verify seller owns the NFT
    (asserts! (is-eq seller (get current-owner nft-data)) err-unauthorized)
    
    ;; Transfer payment from buyer to seller
    (unwrap! (stx-transfer? seller-amount buyer seller) err-transfer-failed)
    
    ;; Transfer royalty to creator (if not the seller)
    (if (not (is-eq creator seller))
      (begin
        (unwrap! (stx-transfer? royalty-amount buyer creator) err-transfer-failed)
        
        ;; Update creator royalties tracking
        (let
          (
            (current-royalties (get-creator-royalties creator))
          )
          (map-set creator-royalties
            { creator: creator }
            {
              total-earned: (+ (get total-earned current-royalties) royalty-amount),
              withdrawable: (+ (get withdrawable current-royalties) royalty-amount)
            }
          )
        )
      )
      true
    )
    
    ;; Transfer platform fee to contract owner
    (unwrap! (stx-transfer? platform-fee buyer contract-owner) err-transfer-failed)
    
    ;; Update NFT ownership
    (map-set nfts
      { token-id: token-id }
      (merge nft-data {
        current-owner: buyer,
        last-sale-price: sale-price,
        total-sales: (+ (get total-sales nft-data) u1)
      })
    )
    
    ;; Record sale history
    (map-set sales-history
      { token-id: token-id, sale-id: new-sale-id }
      {
        seller: seller,
        buyer: buyer,
        price: sale-price,
        royalty-paid: royalty-amount,
        timestamp: stacks-block-height
      }
    )
    
    ;; Update sale counter
    (map-set sale-counters
      { token-id: token-id }
      { count: new-sale-id }
    )
    
    (ok {
      sale-id: new-sale-id,
      royalty-paid: royalty-amount,
      platform-fee: platform-fee,
      seller-received: seller-amount
    })
  )
)

;; Transfer NFT without sale (gift/transfer)
(define-public (transfer-nft (token-id uint) (recipient principal))
  (let
    (
      (nft-data (unwrap! (map-get? nfts { token-id: token-id }) err-not-found))
    )
    (asserts! (is-eq tx-sender (get current-owner nft-data)) err-unauthorized)
    
    (map-set nfts
      { token-id: token-id }
      (merge nft-data { current-owner: recipient })
    )
    
    (ok true)
  )
)

;; Update platform fee (contract owner only)
(define-public (set-platform-fee (new-fee-bps uint))
  (begin
    (asserts! (is-eq tx-sender contract-owner) err-owner-only)
    (asserts! (<= new-fee-bps u1000) err-invalid-royalty)
    (var-set platform-fee-bps new-fee-bps)
    (ok true)
  )
)

;; Withdraw accumulated royalties (for creators)
(define-public (withdraw-royalties)
  (let
    (
      (creator-data (get-creator-royalties tx-sender))
      (withdrawable (get withdrawable creator-data))
    )
    (asserts! (> withdrawable u0) err-insufficient-payment)
    
    ;; Update royalties before transfer
    (map-set creator-royalties
      { creator: tx-sender }
      {
        total-earned: (get total-earned creator-data),
        withdrawable: u0
      }
    )
    
    ;; Note: In production, you'd transfer STX here from a contract balance
    ;; This is a simplified version
    (ok withdrawable)
  )
)