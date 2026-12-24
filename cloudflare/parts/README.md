# Konium parts service (Cloudflare Worker)

(The commands are written for Windows, where `npx.cmd` is needed in PowerShell; elsewhere it is `npx`.)

A BOM document's searches at **Digi-Key** and **Mouser** go to `https://konium.app/api/parts`. This
Worker makes them with the author's own API keys (Worker secrets) and answers with the parts found
in one form (`src/model/suppliers.ts`): the distributor's part number, the manufacturer and its part
number, the description, stock, price breaks and currency, lifecycle status, packaging, minimum order
and the product page. Only what is searched for is sent: a part number or a few words, nothing of the
design. JLCPCB's parts are looked up by the app itself (jlcsearch.tscircuit.com), not here.

What keeps within the distributors' limits:

| Guard | Setting | Default |
|---|---|---|
| An answer kept and given again (not counted, not asked again) | `CACHE_HOURS` | 24 |
| New searches a day for each user (salted hash of the IP address; an IPv6 address by its /64) | `LOOKUPS_PER_USER` | 100 |
| Digi-Key calls a day / a minute (Digi-Key allows 1,000 / 120) | `DIGIKEY_PER_DAY` / `DIGIKEY_PER_MINUTE` | 950 / 100 |
| Mouser calls a day / a minute (Mouser allows 1,000 / 30) | `MOUSER_PER_DAY` / `MOUSER_PER_MINUTE` | 950 / 28 |

## Currencies (26.266)

- **Digi-Key** prices parts in the currency a search names (`currency`), from the site of its that has it
  (`DIGIKEY_SITES` in `src/model/currency.ts`). A currency it does not price in is asked for in dollars.
  A search that names none (Konium before 26.266) gets the UK site in pounds (`DIGIKEY_SITE`,
  `DIGIKEY_CURRENCY`). The currency on each part is the one Digi-Key's answer says it used. An answer is
  kept for each currency on its own.
- **Mouser** has no currency in its search: its prices are in the currency of the account the key belongs to.
- **`GET /rates`** gives the European Central Bank's euro foreign exchange reference rates of the day, read
  from its public file at most every six hours, for the app to convert the rest by. The ESCB's statistics
  may be reused free of charge when the source is quoted and they are not changed; the app and its guide
  name the source.

## A user's own keys (26.267)

A search that comes with `keys` is made with them and not with this service's: at Digi-Key and Mouser
for who wants it, and at Farnell, Newark and element14, TME, Arrow and LCSC, which are searched no
other way. `src/own.ts` asks each supplier; `src/model/suppliers.ts` says what each key is made of
and reads the answers. The key and the answer are neither kept nor logged, and the same search is
asked again: element14's terms allow no storing of its data, Arrow's no passing on through a public
service. A sign-in (Digi-Key, TME) goes back to the app, which sends it with the next search until
it runs out. The relay goes to these six suppliers only.

| Guard | Setting | Default |
|---|---|---|
| Searches a day for each user with keys of their own | `OWN_PER_USER` | 2000 |

LCSC documents its requests and the signature's parts, not how the signature is put together nor the
answer's fields [est: as the programs that use it do it; confirm on the first live search]. An answer
in a form this does not read is said to be that, never taken for nothing found. The currency of each
element14 store is Konium's own table (`FARNELL_STORES`): the answer does not name it.

## Set-up (once)

1. **Keys.** Digi-Key: a production app with **Product Information V4** (developer.digikey.com) gives
   a Client ID and a Client Secret. Mouser: My Mouser › APIs › **Search API** key.
2. **Deploy**, from this folder (`cloudflare/parts`):
   ```
   npx.cmd wrangler deploy
   npx.cmd wrangler secret put DIGIKEY_CLIENT_ID
   npx.cmd wrangler secret put DIGIKEY_CLIENT_SECRET
   npx.cmd wrangler secret put MOUSER_KEY
   npx.cmd wrangler secret put SALT
   ```
   `SALT`: any long random text (in PowerShell: `-join ((1..64) | % { '{0:x}' -f (Get-Random -Max 16) })`); it makes the stand-in for a
   user's IP address impossible to reverse. A distributor whose secrets aren't set is shown as not set
   up in the app; the other still works.
3. **Check:** `https://konium.app/api/parts/config` lists both distributors with `"ready": true`, and
   `https://konium.app/api/parts/rates` gives a date and the rates.

The keys never reach the app or the browser. To stop a distributor, delete its secret
(`npx.cmd wrangler secret delete MOUSER_KEY`).
