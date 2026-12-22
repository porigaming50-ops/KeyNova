# Security Specification — AquaKey Firestore Rules

## 1. Data Invariants
1. **Admin Identity**: Only the verified Google account (`porigaming50@gmail.com` with `email_verified == true`) can mutate `/settings/public`, mutate `/plans/{planId}`, read draft plans, or read/list/revoke/delete `/keys/{keyId}`.
2. **Public Settings Isolation**: `/settings/public` stores zero secrets or API keys. External Key API keys and encryption secrets remain exclusively on the Express backend.
3. **Published Plan Visibility**: Public `list` and `get` queries on `/plans` only expose documents with `isPublished == true`.
4. **Key Audit Integrity**: `/keys/{keyId}` records require an existing referenced plan (`exists(/databases/$(database)/documents/plans/$(planId))`), `status == 'active'` at creation, server timestamp (`request.time`), strict field allowlisting, and immutable `createdAt`/`keyValue`/`sessionId`/`planId` on admin updates.
5. **No Key Scraping**: Visitors can never `get`, `list`, `update`, or `delete` documents in `/keys`.

## 2. Dirty Dozen Test Payloads (Must All Return PERMISSION_DENIED)
1. Unauthenticated `update` on `/settings/public` changing `siteName`.
2. Spoofed admin (`email: 'porigaming50@gmail.com'`, `email_verified: false`) writing `/plans/plan-1`.
3. Non-admin verified Google user creating `/plans/evil-plan`.
4. Shadow field injection on `/settings/public`: adding `apiKey: 'secret'`.
5. Oversized ID poisoning on `/plans/<200-char-id>`.
6. Invalid `colorVariant: 'rainbow'` on `/plans/plan-1`.
7. Client timestamp spoofing (`createdAt: new Date(0)`) on `/keys/key-1`.
8. Creating `/keys/key-2` with `status: 'revoked'` or unknown `planId`.
9. Unauthenticated `list` on `/keys` to scrape issued keys.
10. Non-admin `update` on `/keys/key-1` to flip status.
11. Unauthenticated `get` on an unpublished `/plans/draft-plan`.
12. Value poisoning on `/settings/public`: setting `adsterraBannerCode` to a 20KB string.
