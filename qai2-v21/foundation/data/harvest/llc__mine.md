# Mine QChain in Your Browser (Proof-of-Quantum-Work)
Source: https://13thchamberllc.com/qryptocurrency/mine/

Run the 13th Chamber QChain Proof-of-Quantum-Work in your browser. Enter a QChain payout address (it starts with q ), press Start mining , and your device searches nonces until a 6-qubit circuit amplifies its target outcome at least 12.5× over random. Every block you find is re-checked by the node before it counts.
 Mining is live. The public QChain node at qsam-qchain.fly.dev is online. Blocks you find are submitted to it, re-validated by the node, and added to the chain. You can see every block on the live explorer .
 Open the miner (full screen) → 
 Swap for QSAM 
 Devnet launchpad 
 What miners earn, honestly
 Transaction fees only. QChain has no block reward, and supply is fixed (1,000,000,000 QSAM and 21,000,000 QBTC). A block pays exactly the fees of the transactions inside it. Every transaction pays at least the 0.001 QSAM minimum fee, but most blocks have no transactions yet, so a block usually pays zero right now.
 Fees are QChain balances, not Solana QSAM. There is no bridge between the two yet.
 Mining uses your CPU and battery. There is no promise of profit, rewards, price or listings.
 We never ask for a seed phrase, a wallet connection or a payment to mine.
 How the work is checked
 The node hands your browser a work template. Your browser only sends back {template_id, nonce} . The node re-derives the circuit, header and hash itself and runs full block validation before accepting: signatures, balances, the QBTC lock and the 350,000,000 QSAM reserve lock. The JavaScript miner is bit-identical to the Python node, and that’s verified by tests.
 Risk disclosure: QSAM is a small, early, thinly traded utility token. Prices can move sharply or go to zero, and you may not be able to sell. Nothing here is financial advice, an offer of securities, or a promise of returns, price or exchange listings.
