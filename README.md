# ApnaSite Restaurant Engine

Standalone engine for a sample restaurant. This first increment is an executable server-side library with a local demo.

## Run

Use Node.js 24 or later. No external packages are required.

```sh
npm test
npm run demo
```

The demo runs in memory. Pass a SQLite path to `openEngine` to persist data. Money uses integer paise.

## Roles and ownership

| Role | Current responsibilities |
| --- | --- |
| Owner | Configure outlet menus and use all implemented workflows within their restaurant |
| Outlet manager | Operate ordering and kitchen workflows and record receipt corrections for assigned outlets |
| Cashier | Take orders, record counter tender, issue demo receipts and reprint them for assigned outlets |
| Kitchen staff | View tickets and advance preparation for assigned outlets |
| Customer | Future ordering and tracking through enabled channels |

A server adapter must construct the actor from a verified session and stored role assignments. The library accepts that trusted actor directly. Keep it and the database on the server. The engine owns pricing, order transitions, receipt snapshots and audit events. Owners configure the business within those rules. Developers can theme or replace the eventual default screens through a supported server interface.

## First increment

The sample flow moves from menu setup through counter order, kitchen preparation, tender and demo receipt. SQLite transactions serialize checkout writes. Order retries reuse the original pricing snapshot and checkout retries return the same receipt. A correction records a reason against the original demo receipt. Card and UPI tender entries record the cashier's selection.

## Remaining before client integration

Add production session management, outlet and staff administration, and the default owner, cashier and kitchen screens. Add merchant billing profiles and reviewed GST calculations, document numbering and correction workflows. Current demo receipts carry no tax treatment and correction records carry no monetary adjustments. Verify one fresh sample installation, branding configuration and optional module switching before connecting a client project. ApnaSite Pay is deferred.

## Local server API

The [roadmap](ROADMAP.md) sets the order for the standalone build. The initial HTTP API uses staff bearer credentials for local development. Generate a separate random 32-byte hex token for each staff member, store its SHA-256 hex hash in a private JSON file, and send the original token in the Authorization header. The file contains an array of objects with `tokenHash`, `id`, `restaurant`, `role`, and `outlets`. Owners can act across their restaurant, and other roles need explicit outlet assignments. Restart the local server after changing the file.

Run `RESTAURANT_STAFF_FILE=/path/to/staff.json npm start`. The server binds to loopback. Set `RESTAURANT_DB` to override the SQLite path and `PORT` to override port 3000. Production identity and staff administration are a later milestone.

All routes below are relative to `/outlets/{outlet}`.

| Method and path | JSON body |
| --- | --- |
| PUT `/menu/{id}` | `name`, `price` in paise, optional `available` |
| POST `/orders` | `key`, `items` with `id` and `quantity` |
| GET `/kitchen` | None |
| POST `/orders/{id}/kitchen` | `status` of `preparing` or `ready` |
| POST `/orders/{id}/checkout` | `tender` of `cash`, `card`, or `upi` |
| POST `/orders/{id}/reprint` | None |
| POST `/orders/{id}/correction` | `reason` |
