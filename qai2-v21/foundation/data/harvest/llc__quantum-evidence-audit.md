# Quantum Evidence Audit
Source: https://13thchamberllc.com/quantum-evidence-audit/

Every IBM Quantum experiment record that could be recovered from personal storage has been audited. Thirty-one job entries across six backends, register widths from two to forty bits, shot counts from 1,024 to 4,096.
 The result is a boundary, not a brag. Eight entries survive as original Qiskit Runtime exports. Nineteen exist only as transcribed counts. Four could not be retrieved at all. The paper separates what the files establish from what the transcripts assert, and it says plainly where the boundary sits.
 What the audit found
 The Bell-state run reporting 86.9 percent fidelity and the GHZ-4 run reporting 80 percent visibility are internally consistent with the stated hardware and shot counts, but they remain reported values : the original exports were not recovered.
 The widely cited CHSH value S = 2.78 cannot be reconstructed . The recovered files hold computational-basis populations only, with no rotated-basis correlation data and no retained circuit definitions.
 Four internal inconsistencies are documented, including shot totals summing to 1,025 rather than 1,024, and a stated entropy incompatible with the stated peak.
 Hosted job identifiers expire. One March 2025 job now returns RuntimeJobNotFound on both instances, which is why an identifier alone is not a citation.
 Updated, version 1.1 (release v1.6.0). A second recovery pass searched Notion for the first time and widened the Drive sweep: 293 quantum and IBM related objects indexed, 188 job-identifier mentions in a 105 KB session-context file resolving to 25 distinct identifiers, and one job missing from the first inventory now added, an aspirin and COX chemistry run on ibm_torino. The inventory stands at 31 entries: eight with original exports, nineteen reported-only, four unrecoverable. Three identifiers that circulate in session notes were confirmed to belong to IBM’s own documentation tutorial and are excluded. Conclusions are unchanged, which is what a re-audit should be able to say.
 Download the paper
 Download the paper (PDF) 
 LaTeX source (arXiv-ready) 
 Job inventory (CSV, 31 rows) 
 Abstract
 We audit every IBM Quantum experiment record recoverable from a year of personal storage: thirty-one job entries spanning December 2025 to July 2026 across six backends, with register widths from two to forty bits and shot counts from 1,024 to 4,096. Eight job entries survive as original Qiskit Runtime exports; nineteen exist only as transcribed counts in session reports; four could not be retrieved at all. The audit separates what the files establish from what the transcripts assert. Transcribed highlights, including an 86.9 percent Bell-state fidelity and an 80 percent GHZ-4 visibility, remain unverified because the underlying exports were not recovered. The frequently cited CHSH value S = 2.78 cannot be reconstructed: the recovered exports contain computational-basis populations only, with no rotated-basis correlation data and no recovered circuit definitions. The audit also documents four internal inconsistencies in the transcribed record, including shot totals that sum to 1,025 rather than 1,024 and a stated entropy that is incompatible with the stated peak. We argue the package is useful as a worked example of record decay, and we publish the inventory, the discrepancy log and a retention checklist so that future experiments are verifiable by default rather than reconstructable only in principle.
 Where it is published
 Source repository, releases and version history 
 arXiv preprint: the LaTeX source above is submission-ready; the identifier appears here once the submission clears moderation.
 This page is the permanent home. Both download buttons point at versioned release files, so the links keep working.
 Citation: Dougherty IV, J. C. (2026). Recovering and Auditing a Year of IBM Quantum Experiment Records: Thirty-one jobs, what verifies, and what does not. 13th Chamber LLC. Version 1.6.0.
