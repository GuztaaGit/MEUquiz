# Media rights and provenance gate

This module is a conservative intake gate, not a legal determination or a substitute for review.

## Accepted declarations

- `user-owned`: requires an explicit per-asset user attestation and an attestation reference.
- `permission-granted`: requires a reference to asset-specific permission evidence.
- `public-domain`: requires a provenance evidence reference.
- `cc0-1.0`: requires license evidence.
- `cc-by-4.0`: requires license evidence and attribution text.

Unknown, non-commercial, no-derivatives, share-alike, and other license families are held for manual review rather than automatically cleared for a commercial CreatorOS workflow. This allowlist does not assert that an asset is actually owned, public domain, or correctly licensed; evidence must be independently checked.

## Provenance record

`createMediaProvenanceRecord` validates the declaration and the fetched byte metadata, computes SHA-256, and returns an immutable record with owner/asset identifiers, source and fetch URLs, rights basis, evidence reference, attribution, expiry, MIME, length, and receipt time.

URL query strings and fragments are stripped before persistence to avoid recording signed download tokens. The resulting record is always `pending-content-and-rights-review` and `publishEligible: false`. A later trusted review/storage/job integration must verify the evidence, perform deeper media scanning and format decoding, and record a separate human approval before any publish path can use the asset.

The module does not download, store, upload, make legal judgments, or grant publication approval.
