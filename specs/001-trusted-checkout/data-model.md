# Data Model: Trusted Checkout

All tables live in the store API database. No personal identity attributes are stored (Principle II).

## products
| field | type | notes |
|---|---|---|
| id | text PK | e.g. `esim-eu-5gb` |
| category | text | `gift_card` \| `topup` \| `esim` |
| name | text | |
| price | text | decimal string in asset units |
| asset | text | PLT token id on testnet |
| stock | integer | checked before issuing 402 |

## agents (cache of resolved badges)
| field | type | notes |
|---|---|---|
| badge | text PK | Base58Check short form |
| contract | text | `<index,subindex>` of CIS-8004 |
| token_id | text | |
| owner_account | text | CAIP-10 |
| status | text | Active required |
| card_uri | text | |
| card_hash | text | SHA-256 hex, must equal on-chain metadata_hash |
| checked_at | integer | unix ms; cache TTL 5 min |

## eligibility_grants
| field | type | notes |
|---|---|---|
| id | text PK | uuid |
| badge | text FK agents | |
| statement | text | e.g. `age>=18;nationality∉SANCTIONS_V1` |
| presentation_hash | text | SHA-256 of the presentation JSON |
| challenge | text | server nonce used in the request |
| created_at, expires_at | integer | 24 h validity |

## orders
| field | type | notes |
|---|---|---|
| id | text PK | uuid |
| badge | text | |
| product_id | text | |
| amount, asset | text | |
| status | text | `refused` \| `awaiting_payment` \| `paid` \| `fulfilled` |
| tx_hash | text unique null | replay protection |
| tx_hash | text | settlement transaction hash (links the order to CCDExplorer) |
| fulfilment_code | text | mock, prefixed `TESTNET-` |

## spend_log (append-only)
| field | type | notes |
|---|---|---|
| id | integer PK | |
| badge | text | |
| order_id | text null | |
| decision | text | `allowed` \| `refused` |
| reason | text null | reason code on refusal |
| amount, asset | text null | |
| tx_hash | text null | |
| proof_hash | text null | grant presentation_hash |
| ts | integer | unix ms |

## Reason codes
`badge_missing`, `untrusted_registry`, `agent_inactive`, `card_hash_mismatch`,
`eligibility_missing`, `eligibility_expired`, `spend_cap_exceeded`, `out_of_stock`,
`payment_invalid`, `payment_replay`, `payment_unavailable`.
