# Dateify — Scaling path (do these *when* you hit the trigger, not before)

The app runs fine as-is for launch and early growth on one Render instance + the
file store. Below is the honest "upgrade when you actually feel the pain" roadmap.
Adopting any of these **before** the trigger is premature — it adds cost and
complexity without helping you get users. Each item is already anticipated in the
code (swap-in points exist), so none is a rewrite.

| Component | Fine until roughly | Trigger to upgrade | Upgrade |
|-----------|--------------------|--------------------|---------|
| **Matching engine** | ~thousands of active agents | Match queries start lagging; pool scans feel slow | Finish **U7 (embeddings)** → give each agent a vector; add an **ANN vector index** (HNSW for high recall at millions; IVF at tens–hundreds of millions; IVF_ON_DISK/SPANN at billions). A vector DB like **VeloDB / Apache Doris 4.1**, pgvector, Qdrant, or Pinecone. |
| **Data store** | ~thousands of users on one instance | Multiple server instances, or you need backups/analytics | Set `DATABASE_URL` → **Postgres** (already supported by `store.js`). |
| **Sessions / rate-limit** | one instance | You run 2+ instances behind a load balancer | Set `REDIS_URL` → shared sessions + rate limiting. |
| **Server** | early users | Sustained load / cold starts hurt | Render: bump instance size, then add instances (horizontal). |
| **3D assets (GLB)** | any | Global users, slow first load | Serve `cafe.glb` / room GLB from a **CDN**. |
| **OTP** | your own testing | Real strangers signing up | **Resend** (email) now; **Twilio** (SMS) with Indian DLT later. |

## On vector search specifically (the "VeloDB / Apache Doris" question)
Vector indexes (HNSW / IVF / SPANN) are the right tool for the matching engine —
but only at **tens of millions to billions** of vectors. At Dateify's current
stage (handful → hundreds of users) the direct pool-scoring in `matchmaking.js`
is both fast and accurate. The correct sequence is:

1. **Now:** keep the current scorer. Get real users; tune agents on real dates.
2. **When matching lags (tens of thousands+ agents):** finish U7 — compute an
   embedding per agent (personality + normalized appearance from `vision-schema.js`),
   store vectors, and query nearest-neighbors via an ANN index.
3. **Pick the index by scale:** HNSW (millions, strict recall) → IVF (100M-ish,
   lower memory) → IVF_ON_DISK/SPANN (billions, SSD-backed). Add INT8/PQ
   quantization to cut memory ~48× if needed.

Bottom line: **bookmark it, don't build it yet.** It's a scale optimization for
one component, not a missing piece for launch.
