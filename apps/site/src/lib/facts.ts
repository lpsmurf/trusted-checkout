// Every fact here comes from README.md, docs/SUBMISSION.md or the build brief, section 5.
export const STORE = 'https://trusted-checkout-store.vercel.app'
export const DASHBOARD = 'https://trusted-checkout-store.vercel.app/dashboard/'
export const BADGE = 'JyP9Twictrjsu9cE8DdaH'
export const ELIGIBILITY = `${STORE}/?badge=${BADGE}`
export const HACKATHON = 'https://www.encodeclub.com/programmes/concordium-trusted-agents-hackathon'
export const CONCORDIUM = 'https://www.concordium.com'
export const CONTACT = 'info@hfsp.xyz'
export const HFSP = 'https://hfsp.xyz'

// The repository is private at build time. Flip this when the owner makes it public.
export const REPO_PUBLIC = false
export const REPO = 'https://github.com/lpsmurf/trusted-checkout'
export const repoDoc = (path: string) => `${REPO}/blob/main/${path}`

export const DEMO_VIDEO: string | null = 'https://youtu.be/lwkvTVJeomE'

export const explorer = (tx: string) => `https://ccdexplorer.io/testnet/transaction/${tx}`

export interface ProofTx { label: string, proves: string, hash: string }

export const PROOF_TXS: ProofTx[] = [
  { label: 'Agent registration', proves: 'The buyer agent is registered in the Agent Registry (CIS-8004, contract 12802.0) and holds badge JyP9Twictrjsu9cE8DdaH.', hash: '04076fc3a85bc0b1033e1fd716a208d7835caac7fd0f138f0af7c277e0ff215a' },
  { label: 'Agent Card hash pin', proves: 'The hash of the agent’s published Agent Card is pinned on chain, so a changed card is detectable.', hash: '6dabed2821026f4bd603be49bb007c290d2b6bd9ee49bc1110833f02a0d9ff94' },
  { label: 'x402 payment', proves: '8 CCD paid to the Atlas eSIM store account over x402. The store paid the network fee. The agent paid 0.', hash: 'a3a72aa6dc06c751988af6bcaf74cce8b6361cd22eab31c7201fa90a733a7a57' },
  { label: 'Audit anchor', proves: 'A RegisterData transaction holds the run’s audit chain head. It was read back from chain and matched before it was reported.', hash: '2e79abe60571fd1c8884de0c93aef2320341156e02fe10d9c7327bd812f3479a' },
]

export const TESTS = { passed: 497, packages: 14 }

export interface RealSimRow { what: string, status: 'REAL' | 'SIMULATED' | 'MIXED', note: string }

export const REAL_VS_SIM: RealSimRow[] = [
  { what: 'Buyer agent registered in the Agent Registry (CIS-8004 12802.0), badge JyP9Twictrjsu9cE8DdaH', status: 'REAL', note: 'Register transaction and Agent Card hash pin on testnet.' },
  { what: 'Live badge check of the buyer during a run', status: 'MIXED', note: 'REAL when run with network (REGISTRY_MODE=real). Offline runs label it SIMULATED.' },
  { what: 'Concordium ID proof (18+, nationality outside the sanctions set) enforced by the store', status: 'REAL', note: 'Proof verified against testnet. The store keeps a hash and an expiry only.' },
  { what: 'x402 payment to Atlas eSIM (the live store), fee sponsored', status: 'REAL', note: 'With SETTLEMENT_MODE=real. 8 CCD paid, the agent paid no fee.' },
  { what: 'Audit chain anchor (RegisterData)', status: 'REAL', note: 'With ANCHOR_MODE=real. Read back from chain before it is reported.' },
  { what: 'Seller verification for Atlas, DriftMobile and CheapSIM', status: 'REAL', note: 'Hosted Agent Registry badge check for every seller. Atlas and DriftMobile are registered on testnet; CheapSIM has no badge and is refused.' },
  { what: 'eSIM delivery', status: 'SIMULATED', note: 'Offline runs simulate it. With a real payment the store’s receipt is used, and the code is a testnet mock code stored as a hash.' },
  { what: 'Mandated payouts: CCD transfers from the employer account', status: 'MIXED', note: 'REAL with PAYOUT_MODE=real, read back from chain. SIMULATED offline.' },
  { what: 'Payout recipient proofs', status: 'SIMULATED', note: 'Fixtures in the demo. The real verifier checks Concordium ID presentations.' },
]

export const PATH_TO_PRODUCTION = [
  'Move to the mainnet Agent Registry (CIS-8004 10082.0) with a production agent registered and hosted by HFSP Labs.',
  'Price in a regulated mainnet PLT stablecoin. Run a production x402 facilitator that sponsors fees, with a managed signer for the sponsor key.',
  'Replace the mock catalogue with the live HFSP Labs store and real gift card, top-up and eSIM fulfilment partners.',
  'Add a maintained sanctions list, residence checks next to nationality, legal review per market, and a retention policy for the spend log.',
  'Run a hosted database with backups, rate limiting, and alerts on refusals and failed settlements.',
]

export const COMPONENTS_USED = [
  'Concordium ID zero-knowledge proofs, verified against testnet. Only proof hashes are stored.',
  'Agent Registry (CIS-8004 on testnet, contract 12802.0), the Verified by Concordium badge, the hosted check-badge API and the MCP server.',
  'x402 on Concordium (@x402/concordium) with sponsored transactions.',
  'RegisterData transactions that anchor the audit chain head.',
  'Concordium Node SDK (@concordium/web-sdk) and Concordium Wallet for Web.',
]
