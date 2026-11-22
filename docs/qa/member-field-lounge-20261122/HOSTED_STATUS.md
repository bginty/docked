## Hosted release and account-check incident, 22 November 2026

The eight migrations in candidate.json committed at 09:31:53 UTC. The encrypted backup and isolated restore verified 582 protected tables. The migration operator compared sixteen protected table fingerprints before and after installation. The initial release check found zero enabled scored rounds.

At 20:38 Sydney time the previous live deployment returned SQLSTATE 53300 while serving account and collection routes. A fresh TLS read through the application's actual database connection reproduced the failure. Production used session pooling on port 5432 and the docked_app role had ten idle connections against a limit of ten.

The founder approved a bounded change to sixteen. At 09:44:34 UTC the operator checked capacity, changed only the role's connection limit and wrote a Production audit entry in the same transaction. At commit the server allowed sixty connections, had twenty-three other processes and three reserved slots. The conservative calculation left twenty-one slots beyond the full application budget. The operator compared every other exposed role attribute in the transaction and terminated zero sessions. A new connection using the application role then succeeded in 1,076 ms. Barry subsequently confirmed his dashboard opened.

The failed address-bar test reached the previous live build. A document request with only the staging query returned 404 for the Lounge API. The deployment header reached the candidate and required authentication on both feature APIs. The standalone member read prints status, response shape and Vercel request IDs only. It makes no posts, purchases or team saves.

The candidate still needs hosted cross-member card delivery and private draft save/reload evidence before promotion. Verify the deployment ID on the actual requests. Retain the isolated tests as distinct evidence.

A signed-in member subsequently received HTTP 200 and a valid response shape from both pinned member APIs. The Lounge request was syd1::syd1::csn2n-1795341169764-a295cb4ec81d and the Play Field request was syd1::syd1::rmgxl-1795341170119-2cc06de0787b. The membership table then contained one admitted member. No card share, guidelines acknowledgement or saved team existed at that check.

Vercel independently associated both member read IDs with dpl_ELnvGUgg573qBEr7zMf9ckyd99Cb. Each was HTTP 200 on its expected path. The later receipt-summary and receipt-detail change is source fa705ae94f2c8d6b0d2493417e4a490506e7124b. It leaves the server contracts untouched. Browser tests at 390 and 1440 pixels, TypeScript and scoped ESLint passed. The replacement protected build is dpl_4xA183x5TeKCATZteehTA3g5fXuG. The public alias still requires a separate promotion after hosted acceptance.

The corrected protected build reached READY. A deployment-pinned, signed-in collection session offered Share to Locker Room. The member posted one Jai Murray card in the AFL channel. The database recorded one post and the original owner retained the card. A separate member used the ordinary Docked domain on his phone and confirmed the card viewer opened. A distinct authorised reader acknowledgement matched that message. The Play Field save and subsequent reload both returned HTTP 200. The member confirmed the selected AFL card returned, and Production contained one private draft with zero enabled rounds.

Phone access used Vercel's included rolling-release slot with a manually advanced 0% first stage. The existing production deployment received ordinary traffic. The opt-in URL selected the candidate without changing Docked authentication or MFA. A clean client verified the ordinary and opt-in routing independently.

Read-only reconciliation identified one unrelated Owner-awarded AFL Premium one-card pack after the backup. It had zero price and empty funding, an existing immutable award, matching recipient and custody, and one Ultra Rare serial. Reconstructing the pre-award counts and row hashes with SELECT matched all sixteen protected tables, including journals and historical supply. All eight registered migration texts matched their reviewed Git bytes.
