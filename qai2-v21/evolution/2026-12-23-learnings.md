# QAI2 evolution — 2026-12-23 (generation 24)

Directions: blueprint.json (from Joseph's Drive docs). Distilled by: QAI2 on CPU (fitness 100.0% of cards written by QAI2, rest extractive).
Applied to: qai-service topic-triggered recall (Modal Dict qai2-evolution).

## Topic weights

- QUANTUM: 1.8898
- EVOLUTION: 1.297
- REASONING: 1.1284
- MEMORY: 1.095
- GENOMICS: 1.095
- CODE: 1.0622

## Learned today

### Localizing SLD Geometry for Measurement-Efficient Quantum Natural Gradient under Circuit Noise
- Topic: QUANTUM · via qai2-cpu · [source](http://arxiv.org/abs/2612.31576v1)
- Insight: Variational quantum circuits produce mixed states in the presence of circuit noise, and quantum natural gradient (QNG) accounts for this mixed-state geometry using the symmetric-logarithmic-derivative (SLD) quantum Fisher information matrix. Tractable QNG approximations for pure states do not directly provide this geometry. The proposed approach approximates the SLD geometry using local reductions of the noisy state by defining graph-local physical windows and restricting the local SLD score space within each window.
- Outside-the-box: This new approach could improve QAI2/Nexus by enabling more accurate and efficient estimation of the SLD geometry, which could lead to better performance in quantum natural gradient-based optimization problems, potentially connecting to QSAM, ESCORT, or SCORE through more precise quantum state estim
- Claim ceiling: This source does not prove that the proposed approach can be scaled to handle large-scale quantum systems or that it can be applied to complex optimization problems without significant computational resources.
- Recall keywords: quantum natural gradient, sld geometry, circuit noise, mixed states, tractable qng approximations, local reductions, graph-local physical windows, localizing, geometry, measurement-efficient, quantum, natural

### Learning to Evolve: Skill-Policy Co-Evolution for Self-Evolving Agents
- Topic: EVOLUTION · via qai2-cpu · [source](http://arxiv.org/abs/2612.32082v1)
- Insight: Agent self-evolution has garnered increasing attention, but current methods can exhibit evolutionary stagnation due to skill-extraction quality degrading over successive evolution rounds. A new skill-policy co-evolution method called SCALE is introduced to address this issue. SCALE learns a skill-conditioned velocity field to model how each skill transforms the trajectory distribution and constructs an evolution-aware reward based on the Wasserstein distance to a reward-reweighted target distribution.
- Outside-the-box: This new method could improve QAI2's ability to learn and adapt by enabling it to continuously extract skills aligned with its evolving policy, potentially leading to more efficient and effective skill-extraction and policy-improvement processes, and ultimately enhancing its performance on a wide ra
- Claim ceiling: This source does not prove that SCALE will always lead to improved performance or that it will overcome all limitations of existing methods.
- Recall keywords: skill-policy co-evolution, self-evolving agents, evolutionary stagnation, scale, wasserstein distance, trajectory distribution, evolution-aware reward, evolve, skill-policy, co-evolution, self-evolving, agents
