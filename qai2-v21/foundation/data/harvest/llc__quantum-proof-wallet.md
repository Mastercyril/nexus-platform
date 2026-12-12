# Quantum-Proof Wallet — free QSAM wallet release
Source: https://13thchamberllc.com/quantum-proof-wallet/

Released &middot; free
 Quantum-Proof Wallet
 The Qryptocurrency web wallet, live now. Open it, connect Phantom or paste a public address, and read your SOL, canonical QSAM and QBTC balances on Solana mainnet. No seed phrase, no custody, nothing to install.
 Open the wallet How it works 
 Works today
 ✓ Read SOL, QSAM and QBTC balances
 ✓ Connect Phantom or paste any address
 ✓ Runs in the browser, no install
 ✓ Your keys never leave your own wallet
 Read this before you use it
 This release is a balance viewer, not a signing wallet. Transfers, key generation, recovery, cold storage and the post-quantum witness layer are not in this build yet. It never asks for a seed phrase and cannot move funds. Token balances are read from public Solana RPC, so a slow or rate-limited RPC can delay a refresh.
 What is in the release
 The web wallet
 Live at qsam.13thchamberllc.com. Phantom connection, manual public-address lookup, finalized mainnet queries, BigInt token totals so large balances stay exact.
 qsam.13thchamberllc.com &rarr; 
 The canonical token
 The wallet reads the 1B-supply QSAM mint with mint and freeze authority renounced, so the contract it displays is the one anyone can verify independently.
 48YZxAUXFcEG14kEWHyBBaEx1gabprkXxQsz2ViuPZPN 
 Post-quantum direction
 Q-SINK is the post-quantum signing shield being built for the wallet. It is not in this build. Offline signing is being developed and tested on the JVM in Kotlin, and it ships when the signing path is real end to end.
 Get it and hold free QSAM
 The wallet and the QSAM claim are free. Registry, token contract and download links are on the Qryptocurrency page.
 Open the wallet Token registry Downloads 
 Holds more than QSAM
 One key owns many token accounts, so the same wallet that holds QSAM can custody the tokens you already own. These are the assets it is built for, and the mint is checked on every one: a token the wallet does not recognise is refused rather than quietly treated as safe.
 SOL
 Native Solana. No mint to trust, the balance lives on the account itself.
 USDC
 EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v. A stablecoin, so the wallet is useful before QSAM has liquidity.
 QSAM
 48YZxAUXFcEG14kEWHyBBaEx1gabprkXxQsz2ViuPZPN. Canonical 1B mint, mint and freeze authority renounced.
 QBTC
 EMzyVtLsjyzMztFHQ7wYTGM8ojSDQJzstjmRsitnt1F9. Treasury register asset. Not for sale, not distributed.
 1,000 QSAM on the 13th Chamber chain. Every qualifying wallet is allocated 1,000 QSAM from the chain treasury, minted out of the 1,000,000,000 fixed supply and written as a signed transaction on the chain itself. Not a Solana transfer, not a promise: it is a real QSAM balance on our chain, and the allocation tool audits supply to the token before and after every run.
 Current build: balances, receive, and the token registry above. Swaps, transfers out, and the post-quantum signing layer are not in this build yet. Nothing here is a claim that those are shipped.
