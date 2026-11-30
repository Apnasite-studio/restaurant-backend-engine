# Restaurant engine roadmap

Build and validate each milestone in the standalone sample restaurant. Keep each increment independently testable.

| Milestone | Deliverable | Pass condition |
| --- | --- | --- |
| 1. Server API | Authenticate staff requests and expose the existing counter-to-kitchen flow. | Anonymous requests are rejected, assigned roles are enforced, and retries return one receipt. |
| 2. Administration | Persist restaurants, outlets, staff assignments, business settings and session management. | An owner can provision an outlet and grant or revoke scoped staff access. |
| 3. Default screens | Deliver owner, cashier and kitchen screens using the shared API. | Staff can complete the sample flow in the browser. A developer can change the branding without changing business rules. |
| 4. Billing | Implement reviewed merchant profiles, tax calculation, fiscal document numbering and traceable monetary corrections. | Sample invoices and corrections are reviewed against the merchant profile before live issuance is enabled. |
| 5. Standalone release | Document installation, upgrades and supported extension points. Add an optional module toggle. | A fresh sample installation passes the complete flow with the optional module disabled. |

Client integration follows the standalone release. ApnaSite Pay is deferred.
