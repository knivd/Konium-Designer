# Konium world parts library (Cloudflare Worker)

(The commands are written for Windows, where `npx.cmd` is needed in PowerShell; elsewhere it is `npx`.)

**In service from 26.210**, the release that switched the parts library on in the program (Tools ›
Parts: looking a part up, signing in, publishing, reviewing). Where this Worker is not deployed the
program says that the library isn't there. The sign-in mail goes by Cloudflare's Email Service, and
the program's list of connections says so.

Parts made in Konium Designer (a symbol, a footprint and what is known of the part) can be
published to one library for everyone and fetched by anyone who types the same part number. The
library is a public Git repository at GitHub; this Worker stands between it and the program at
`https://konium.app/api/library`.

- **Fetching needs no sign-in.** A part is found by its key (its part number in upper case, letters
  and digits only) and its files are passed on from the repository as they are, at the commit the
  library's own index names.
- **Publishing needs a sign-in**: a link mailed to an address, confirmed on the page the link opens
  by typing the four digits that the program shows to whoever asked, and a press (so a mail scanner
  that follows links signs nobody in, and neither does a mail that reached the wrong person: the
  digits are on the asker's screen alone, made from the sign-in's id and the secret and kept
  nowhere; five wrong tries and the link is no longer good). The address is kept in this
  Worker's own store and is never published: a part carries a contributor number made from the
  address with the Worker's secret (`k-` and eight characters), and the name the contributor chose
  to show, if any.
- **Everything published is given to the public domain** (CC0 1.0). The program asks for that
  agreement with every part, and the Worker refuses a part sent without it.
- A part is four files in one commit: `parts/<first two of the key>/<key>/part.json`,
  `library.json`, `symbol.SchLib` and `footprint.PcbLib`. A part already in the library can be
  published again only by whoever published it, and only while nobody has confirmed it.
- **The example part is refused** (a record whose maker is given as an example: every copy of the
  program has the same made-up part to try its shelf with, and it is no part that exists).
- **Part numbers that begin with KONIUM are the program's own**: the footprints of its starter
  library, one part each (`KONIUM-` and the footprint's name), published by Konium Designer. They
  come to the repository with a release of the program, not through this Worker, which finds them
  there as it finds any part and takes what people say of them. A part sent under such a number
  is refused.

## What a sender cannot do

| Guard | How |
|---|---|
| Choose where a file goes, or write any other file | Paths are made here from the part's key alone; the key's form is checked |
| Carry anything in beside a library file | The two libraries come as GitHub's own blob request and are passed on only if they are that request to the letter (its opening, its closing, nothing between but base64); each gets a pass signed for that sender, that kind and that blob |
| Write a commit message of their own | The message and its author line are made here; a part's own words go into them on one line, without `@` or `#` as GitHub reads them |
| Put live text into the record | The record is checked as text against its form and rewritten field by field, each on one line and within its length |
| Send without end | Every body is read no further than it may be long, whatever it says of its length |
| Fill someone's inbox, or the mail allowance | Three links an hour to one address (and three more for whoever asks from where that address last signed in, so strangers cannot keep a contributor out); 60 an hour and 400 a day for the whole service |

Per user (a salted stand-in for the IP address; an IPv6 address by its /64): `FETCH_PER_DAY` 500,
`SIGNIN_PER_HOUR` 5, `PUBLISH_PER_DAY` 20; per contributor, `CHECK_PER_DAY` 40 (`wrangler.toml`).

## Approval (26.203)

`POST /api/library/check` (signed in) takes a contributor's word about one revision of a part:
`{ key, revision, verdict, note? }`, the verdict one of `confirm` (compared with the datasheet and
found right), `built` (a board made with it works) and `problem` (something is wrong, said in a
line of 10 to 200 characters). The word goes into the part's `library.json` (`checked`, `built`,
`problems`: who, the name they show, when, the line) as a commit of that one file, and the part's
standing follows from the lists:

| Standing | When |
|---|---|
| Unverified | As published; or two contributors have found something wrong with it, whatever it was before |
| Confirmed | Two contributors other than its author have found it right |
| Proven | Confirmed, and somebody (its author too) has built a board with it that works |

A part's author can neither confirm it nor report a problem with it: a fault is put right by
publishing the next revision, which is possible while the part is Unverified and starts the lists
again. One word of each kind from each contributor; whoever finds a part right no longer finds it
wrong, and the other way round. A word about a revision the library has moved on from is refused
with the note as it is now.

What this does not stop: one person with three addresses confirming their own part. An address
costs little, so Confirmed means "three sign-ins agree", no more; the repository's history shows
who said what, and a part can be put right or taken out there by its keeper.

## Company libraries (26.204)

A company's own parts, its members' only. They are kept by this Worker (a Durable Object for each
company, named by its domain) and are in no repository. Every route is under `/api/library/org`,
needs a sign-in, and names the company's domain.

| What | How |
|---|---|
| Which companies may have one | `ORG_DOMAINS` in `wrangler.toml`: empty for none (as shipped), a list of domains, or `*` for any. A company's library is opened by the service's owner; nothing here takes payment |
| Opening one | Somebody signed in with an address at the domain asks for the record (`GET /org?domain=`): a TXT record named `_konium.<domain>` with the text `konium-library=<code>`. With it in the domain's DNS, `POST /org/claim` makes them its administrator. The record is looked for through a public resolver (cloudflare-dns.com) |
| Taking one back | The code is the same for the domain whoever asks, so whoever holds the DNS can pass the check again and become an administrator: a library can't be lost with the person who opened it |
| Members | Let in and put out by an administrator, by address (`POST /org/member`); an address outside the domain may be let in (a contractor). Somebody put out has nothing from that moment. A library keeps one administrator at least |
| A mailbox that is closed | A company's library takes a sign-in no older than `ORG_SESSION_DAYS` (30): a new one needs the link mailed to the address |
| Parts | `POST /org/publish` (the record and the two libraries, as base64 in one request), `GET /org/parts`, `GET /org/part/<key>` and its three files, `POST /org/drop` (its publisher, or an administrator). `ORG_PARTS` (200) is how many a library holds |
| The log | Who opened or took over the library, who was let in and put out, who published and who fetched what: the latest 2,000, read by administrators (`GET /org/audit`) |

Stated limit: a part fetched and placed in a design stays in that design. Putting a member out
ends what they can fetch, not what they have fetched.

To somebody who is neither a member nor at the domain, a library that exists answers as one that
does not.

## Public pages (26.206)

Beside the service, the Worker answers at the site's own `/parts` (the second route in
`wrangler.toml`, which takes everything that begins with it, so that an address with a query is answered too): a page for each part of the world library, for people and for search engines.

| Address | What |
|---|---|
| `/parts/<key>` | A part's page, made on request from the library's note (the index; the repository when the index does not know the part) and the part's record at the commit that holds it: what it is, its pins, where it stands and who has said what of it, who published it, the CC0 note, a button that opens Konium Designer with the number typed (`/app/?part=`), and a link to its files |
| `/parts` | How many parts there are, the latest 60, and up to 40 numbers asked for that are not here |
| `/parts/sitemap.xml` | The pages' addresses (20,000 at most: past that it has to become several sitemaps) |
| `/parts/<a number as typed>` | Led to the part's key (301), on this site only |

- **Everything on a page is somebody else's words, written as text.** Each value is escaped; a
  datasheet is a link only where it is a web address; there is no script on a page and its policy
  lets none run; a page sits in no frame. A record is shown only if the library would still take
  it; otherwise the page says what the note says.
- **What people look for and don't find is counted** (from 26.273), so that the parts most wanted
  are made first. Of a look-up that finds nothing the store keeps the part's key (letters and
  digits), how often it was asked for (once a day for each asker), the first and the last day, and
  which of 48 boxes each asker fell into: enough to tell one person asking often from several, not
  enough to tell who. A number is named in public (on `/parts` and at `/api/library/wanted`) only
  when `WANTED_ASKERS` (3) different askers at least have wanted it: one that a single place asks
  for may be its own. It is forgotten when the part is published, or half a year after it was
  last asked for; 20,000 are kept at most.
- **A company's own part has no page**, is in no list and in no sitemap.
- **What it costs.** `PAGE_PER_DAY` (2,000) pages are made for one visitor in a day. A page asked
  for again within five minutes is answered from Cloudflare's cache (kept by its path alone). A
  part the index does not know is looked for in the repository 300 times an hour at most, for
  everyone together.
- The site's robots.txt names the parts' sitemap (`Sitemap: https://konium.app/parts/sitemap.xml`,
  from 26.210).

## Set-up (once)

1. **The repository.** A public repository at GitHub with a first commit holding a README and the
   CC0 1.0 text as its licence (the Worker adds to a branch that exists; it does not make one).
   Put its name in `LIBRARY_REPO` in `wrangler.toml` (`owner/name`).
2. **A token for that repository alone.** GitHub › Settings › Developer settings › Fine-grained
   tokens: only that repository, **Contents: Read and write**, nothing else.
3. **The mail.** Cloudflare's Email Service (Workers Paid): the site's domain set up for sending in
   the Cloudflare dashboard, and the `[[send_email]]` binding in `wrangler.toml`, which may send
   from `library@konium.app` alone. (Without the binding the Worker sends by Resend instead, with
   a sending-only key as the secret `RESEND_KEY`.) Forward `library@` to a mailbox in Email
   Routing, so that a reply to a sign-in mail reaches somebody.
4. **Deploy.** `install-konium.cmd -Steps library` from the build's folder does it: it deploys the
   Worker, asks for the token (typed into a hidden prompt), and makes the library's secret once
   and never again. By hand, from this folder (`cloudflare/library`):
   ```
   npx.cmd wrangler deploy
   npx.cmd wrangler secret put GITHUB_TOKEN
   npx.cmd wrangler secret put LIBRARY_SECRET
   ```
   `LIBRARY_SECRET`: any long random text (in PowerShell: `-join ((1..64) | % { '{0:x}' -f (Get-Random -Max 16) })`).
   It signs the sessions and the passes and makes the contributor numbers.
5. **Check:** `https://konium.app/api/library/config` answers `"ready": true` and, once the mail is
   set up, `"signIn": true`.

## Add-ons (from 26.246)

Scripts, component libraries and colour themes published from Konium Designer (Tools › Add-ons) are kept in the same
repository, beside the parts, by the same token and the same sign-in: no new secret, repository or
setting. `src/addons.ts` has the requests.

- `addons/index.json`: every add-on's entry, written in the same commit as the add-on it lists.
- `addons/script/<key>/` and `addons/theme/<key>/`: an add-on's entry (`addon.json`) and its own
  file (`script.js`, `theme.json`).
- `addons/library/<key>/`: a component library's entry with its `library.SchLib`, its `library.PcbLib`
  or both, 4 MB each at most, sent before the entry as a part's files are (`POST /blob`).

The key is made from the name. An add-on is published again only by whoever published it. The
service checks a script as plain text and never runs it; a theme is read and written again colour
by colour. Each contributor may publish as many add-ons a day as parts (`PUBLISH_PER_DAY`).

Whoever published an add-on can take it out from the program. To take one out by hand: delete its folder and its entry in `addons/index.json` in one commit. It is
gone from the program's list within a minute; copies already installed stay where they are.

`https://konium.app/api/library/config` answers `"addons": true` once this version is deployed. A
program newer than the service says that the library takes no add-ons yet.

## Changing the secret

Every session ends and every contributor gets a new number, so nobody could publish their own
parts again. Don't.

## What is kept

In the Worker's store (a Durable Object's SQLite): the day's and the hour's counts, the sign-ins
under way (a quarter of an hour each), each contributor's address, shown name and the stand-in for
where they last signed in, and the index of the parts (key, status, contributor number, commit).
Nothing of anyone's design. The addresses are used for the sign-in link and nothing else.

For each company that has a library (a Durable Object of its own): its members' addresses and
their parts in it, its parts (the record and the two libraries), and its log (addresses, what was
done, to which part or member, when).
