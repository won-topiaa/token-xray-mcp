# v20 holdout candidates

Generated 2026-12-17 in the cloud session. Only URLs and structure counts are recorded here: no questions, answers, rubrics, summaries or page text, and no MCP route (`read_adaptive`, `read_relevant`, section selection) was run on any candidate.

## How pages were checked

- Fetched with `curl -sL -A 'Token-X-Ray-MCP/1.0 (+static HTML)'` (the freeze UA). Kept only final status 200 and HTML under 5 MB.
- Structure was counted with jsdom alone (`main`/`article`/body, with script, style, nav, header and footer removed): words, H2 count below the H1 (H3 when there is no H2), list type, and tags.
- Kept: 800–8,000 words, 4 or more top-level sections, at least 3 paragraphs over 80 characters, and an ordered list or table. Bullet-only (`ul`) pages were kept as reserves when a family ran short: 17 reserves sit after the first 5, and 5 are among the 30 the freeze will take (see below).
- One page per host across the whole list. None of the hosts appear in v19, the probe sets, or the repo scripts. The probe hosts named in the prompt are not used.
- `heading-before-h1` means an H2/H3 outside `<nav>` that comes before the H1 in `<body>`, such as a search box or translation banner. This is the v19 pre-title banner pattern.
- Order matters. `selectCandidatePages` takes the first 5 distinct hosts per family, so each family lists its 5 chosen pages first (marked ★), then reserves.

## Counts

| family | candidates | in first 5 (★) |
|---|---|---|
| api-docs | 8 | 5 |
| guides-tutorials | 8 | 5 |
| encyclopedia | 8 | 5 |
| engineering-articles | 9 | 5 |
| public-explainers | 10 | 5 |
| help-centers | 11 | 5 |
| total | 54 | 30 |

Distinct hosts: 54 (one per host).

| tag | all candidates | first 30 |
|---|---|---|
| clean | 10 | 10 |
| no-h1 | 15 | 5 |
| heading-before-h1 | 8 | 5 |
| heading-anchor | 11 | 5 |
| table-in-section | 9 | 7 |
| onpage-toc | 3 | 1 |
| feedback-block | 10 | 5 |
| recirculation | 4 | 1 |
| aside-heading | 4 | 2 |
| h3-only-sections | 2 | 1 |

Clean pages: 10/54 of all candidates (below the 1/3 target) and 10/30 of the first 30 (exactly 1/3). The first 30 were ordered to put every clean page first.

## Candidates

### api-docs

| | URL | status | KB | H1 | top sections | words | list | tags |
|---|---|---|---|---|---|---|---|---|
| ★ | https://www.sqlite.org/lang_createtable.html | 200 | 726 | yes | 10 H2 | 3118 | ol | clean |
| ★ | https://expressjs.com/en/guide/routing/ | 200 | 228 | yes | 7 H2 | 2738 | table | heading-before-h1 |
| ★ | https://pandas.pydata.org/docs/user_guide/merging.html | 200 | 203 | yes | 6 H2 | 5441 | table | heading-anchor |
| ★ | https://docs.pytest.org/en/stable/how-to/fixtures.html | 200 | 180 | yes | 16 H2 | 6610 | ol | heading-anchor |
| ★ | https://numpy.org/doc/stable/user/numpy-for-matlab-users.html | 200 | 98 | yes | 7 H2 | 3360 | table | heading-anchor |
|  | https://fastapi.tiangolo.com/tutorial/dependencies/ | 200 | 135 | yes | 10 H2 | 1711 | ul | heading-anchor |
|  | https://docs.npmjs.com/cli/v10/commands/npm-install/ | 200 | 641 | yes | 6 H2 | 3209 | ul | heading-anchor, onpage-toc |
|  | https://docs.djangoproject.com/en/5.1/topics/http/sessions/ | 200 | 137 | yes | 13 H2 | 4264 | ul | heading-anchor |

### guides-tutorials

| | URL | status | KB | H1 | top sections | words | list | tags |
|---|---|---|---|---|---|---|---|---|
| ★ | https://go.dev/doc/tutorial/getting-started | 200 | 34 | yes | 5 H2 | 916 | ol | clean |
| ★ | https://learn.microsoft.com/en-us/azure/storage/blobs/storage-custom-domain-name | 200 | 75 | yes | 6 H2 | 2745 | ol | table-in-section, feedback-block |
| ★ | https://docs.astro.build/en/install-and-setup/ | 200 | 217 | yes | 5 H2 | 1474 | ol | heading-anchor, aside-heading, heading-before-h1 |
| ★ | https://vite.dev/guide/ | 200 | 84 | yes | 10 H2 | 1214 | table | heading-anchor, table-in-section |
| ★ | https://developer.android.com/guide/components/activities/activity-lifecycle | 200 | 356 | yes | 7 H2 | 4491 | ol | table-in-section |
|  | https://docs.flutter.dev/ui/layout | 200 | 447 | no | 8 H2 | 4107 | ul | no-h1, feedback-block |
|  | https://www.typescriptlang.org/docs/handbook/2/narrowing.html | 200 | 328 | yes | 12 H2 | 3782 | ul | heading-anchor, feedback-block |
|  | https://code.visualstudio.com/docs/agents/agents-tutorial | 200 | 148 | yes | 5 H2 | 1967 | ol | table-in-section |

### encyclopedia

| | URL | status | KB | H1 | top sections | words | list | tags |
|---|---|---|---|---|---|---|---|---|
| ★ | https://www.encyclopedia.com/philosophy-and-religion/eastern-religions/buddhism/pure-land-buddhism | 200 | 85 | yes | 6 H2 | 4880 | ul | clean |
| ★ | https://iep.utm.edu/edward-caird/ | 200 | 34 | yes | 5 H2 | 1624 | ol | onpage-toc |
| ★ | https://dermnetnz.org/topics/urticaria-an-overview | 200 | 124 | yes | 9 H2 | 2392 | table | feedback-block |
| ★ | https://www.wikidoc.org/index.php/Hypertension | 200 | 270 | yes | 14 H2 | 5343 | ol | table-in-section |
| ★ | https://www.georgiaencyclopedia.org/articles/history-archaeology/emancipation/ | 200 | 250 | no | 7 H3 | 1672 | ul | no-h1, h3-only-sections |
|  | https://encyclopedia.ushmm.org/content/en/article/kindertransport-1938-40 | 200 | 1052 | no | 11 H2 | 4096 | ul | no-h1, aside-heading, heading-before-h1 |
|  | https://encyclopediavirginia.org/entries/hunters-iron-works/ | 200 | 117 | no | 4 H2 | 2132 | ul | no-h1 |
|  | https://simple.wikipedia.org/wiki/Volcano | 200 | 197 | no | 7 H2 | 1543 | ol | no-h1, recirculation |

### engineering-articles

| | URL | status | KB | H1 | top sections | words | list | tags |
|---|---|---|---|---|---|---|---|---|
| ★ | https://dropbox.tech/machine-learning/how-aiassisted-development-helped-us-build-the-new-dropbox-experience | 200 | 230 | yes | 4 H2 | 1773 | ul | clean |
| ★ | https://tailscale.com/blog/ai-agents-tailscale-identity-tags-policy | 200 | 182 | yes | 7 H2 | 1901 | ol | clean |
| ★ | https://discord.com/blog/how-discord-stores-trillions-of-messages | 200 | 237 | yes | 6 H2 | 3467 | ol | recirculation |
| ★ | https://engineering.fb.com/2026/12/16/security/a-framework-for-anonymizing-unstructured-data/ | 200 | 144 | no | 5 H2 | 5645 | ol | no-h1, table-in-section |
| ★ | https://www.figma.com/blog/how-figmas-multiplayer-technology-works/ | 200 | 1956 | yes | 7 H2 | 3362 | ol | heading-before-h1 |
|  | https://slack.engineering/how-slack-built-shared-channels/ | 200 | 73 | yes | 8 H2 | 2591 | ul | aside-heading |
|  | https://stripe.com/blog/idempotency | 200 | 392 | no | 5 H2 | 1413 | ul | no-h1 |
|  | https://engineering.atspotify.com/2023/04/spotifys-shift-to-a-fleet-first-mindset-part-1 | 200 | 126 | yes | 5 H2 | 2325 | ul | recirculation |
|  | https://fly.io/blog/holding-the-door-for-agents/ | 200 | 143 | no | 4 H2 | 1725 | ol | no-h1 |

### public-explainers

| | URL | status | KB | H1 | top sections | words | list | tags |
|---|---|---|---|---|---|---|---|---|
| ★ | https://medlineplus.gov/ency/article/000141.htm | 200 | 43 | yes | 15 H2 | 1631 | ul | clean |
| ★ | https://www.ecb.europa.eu/ecb-and-you/explainers/tell-me-more/html/what_is_inflation.en.html | 200 | 117 | yes | 7 H2 | 1805 | ol | clean |
| ★ | https://www.cancer.gov/about-cancer/understanding/what-is-cancer | 200 | 85 | yes | 7 H2 | 2741 | ul | clean |
| ★ | https://www.nidirect.gov.uk/articles/photo-your-driving-licence | 200 | 124 | yes | 8 H2 | 2588 | table | table-in-section, aside-heading, heading-before-h1 |
| ★ | https://www.ncsc.gov.uk/guidance/data-breaches | 200 | 231 | yes | 9 H2 | 1086 | ol | feedback-block, heading-before-h1 |
|  | https://www.who.int/news-room/fact-sheets/detail/malaria | 200 | 222 | yes | 10 H2 | 2031 | ul | heading-before-h1 |
|  | https://www.healthdirect.gov.au/conditions/lung-and-respiratory-diseases/asthma-in-adolescents-and-adults | 200 | 347 | yes | 18 H2 | 3053 | ul | recirculation |
|  | https://www.epa.gov/radon/health-risk-radon | 200 | 75 | yes | 11 H2 | 1997 | table | heading-anchor, table-in-section |
|  | https://www.betterhealth.vic.gov.au/health/conditionsandtreatments/abdominal-pain-in-adults | 200 | 931 | yes | 16 H2 | 1639 | ul | onpage-toc, feedback-block |
|  | https://www.nccih.nih.gov/health/complementary-alternative-or-integrative-health-whats-in-a-name | 200 | 544 | yes | 6 H2 | 1734 | ul | feedback-block |

### help-centers

| | URL | status | KB | H1 | top sections | words | list | tags |
|---|---|---|---|---|---|---|---|---|
| ★ | https://bitwarden.com/help/master-password/ | 200 | 474 | yes | 4 H2 | 915 | ol | clean |
| ★ | https://wordpress.com/support/mcp/ | 200 | 328 | yes | 8 H2 | 2977 | ol | clean |
| ★ | https://mailchimp.com/help/import-contacts-mailchimp/ | 200 | 251 | no | 6 H2 | 2187 | ol | no-h1, feedback-block |
| ★ | https://mullvad.net/en/help/using-mullvad-vpn-app | 200 | 176 | no | 30 H2 | 5092 | ol | no-h1, feedback-block |
| ★ | https://ghost.org/help/rss/ | 200 | 44 | no | 10 H2 | 2939 | ol | no-h1, table-in-section |
|  | https://support.zendesk.com/hc/en-us/articles/4408886828698-Forwarding-incoming-email-from-your-existing-email-address-to-Zendesk-Support | 200 | 72 | no | 5 H2 | 1311 | ol | no-h1 |
|  | https://knowledge.hubspot.com/get-started/manage-your-crm-database | 200 | 354 | yes | 9 H2 | 1144 | ul | feedback-block |
|  | https://proton.me/support/addresses-and-aliases | 200 | 334 | no | 8 H2 | 1195 | ol | no-h1 |
|  | https://help.pythonanywhere.com/pages/Education | 200 | 16 | no | 8 H3 | 1203 | ul | no-h1, heading-anchor, h3-only-sections |
|  | https://wiki.ubuntu.com/UFW | 200 | 75 | no | 5 H2 | 1875 | ul | no-h1 |
|  | https://support.wix.com/en/article/connecting-a-domain-to-wix-using-the-pointing-method | 200 | 251 | yes | 5 H2 | 1233 | ol | heading-before-h1 |

## Notes to check before freezing

- `dermnetnz.org` is a dermatology reference, filed under encyclopedia. It could also count as a public explainer.
- `www.wikidoc.org/index.php/Hypertension` is a medical wiki article (14 H2 sections from Overview to Treatment). Its paragraphs are short, and many lines are tables or links.
- `simple.wikipedia.org/wiki/Volcano` has the same MediaWiki layout as v19's `en.wikipedia.org`, and its topic matches a probe page (en Volcano). It sits last in encyclopedia, so the default 5-per-family run does not use it.
- `wiki.ubuntu.com/UFW` is the redirect target of `help.ubuntu.com/community/UFW`. The final URL is listed. It is bullet-only and a reserve.
- `support.wix.com/...pointing-method` has only 2 paragraphs over 80 characters because the steps are list items. It meets the spec's word, section and list rules, and it is a reserve.
- `engineering.fb.com` and `fly.io` pages are recent engineering posts, not news.
- `kb.wisc.edu/helpdesk/1` (a contact page) and `proton.me/learn/encryption` (a marketing explainer) passed the counts but were removed by hand.

## Discards

Each host that produced no kept page, with the main reason.

| host | family | reason |
|---|---|---|
| blog.cloudflare.com | engineering-articles | no page met words + sections + list rules together |
| blog.janestreet.com | engineering-articles | near-empty HTML (bot or client-rendered) |
| consumer.ftc.gov | public-explainers | HTTP 404×1 |
| doc.rust-lang.org | guides-tutorials | fewer than 4 top-level sections |
| docs.ansible.com | api-docs | HTTP 429×1 |
| docs.deno.com | guides-tutorials | under 800 words (max 628) |
| docs.expo.dev | guides-tutorials | under 800 words (max 527) |
| education.nationalgeographic.org | encyclopedia | fewer than 4 top-level sections |
| encyclopediaofalabama.org | encyclopedia | fewer than 4 top-level sections |
| encyclopediaofarkansas.net | encyclopedia | fewer than 4 top-level sections |
| encyclopediaofmath.org | encyclopedia | HTTP 502×2 |
| flask.palletsprojects.com | guides-tutorials | fewer than 4 top-level sections |
| github.blog | engineering-articles | HTTP 000×1 (000 = blocked or no response) |
| help.duolingo.com | help-centers | HTTP 000×1 (000 = blocked or no response) |
| help.figma.com | help-centers | near-empty HTML (bot or client-rendered) |
| help.gnome.org | help-centers | no page met words + sections + list rules together |
| help.kagi.com | help-centers | under 800 words (max 424) |
| help.libreoffice.org | help-centers | fewer than 4 top-level sections |
| help.medium.com | help-centers | HTTP 403×1 |
| help.notion.com | help-centers | HTTP 000×1 (000 = blocked or no response) |
| help.shopify.com | help-centers | HTTP 403×1 |
| help.trello.com | help-centers | HTTP 000×1 (000 = blocked or no response) |
| help.zapier.com | help-centers | near-empty HTML (bot or client-rendered) |
| kb.wisc.edu | help-centers | no page met words + sections + list rules together |
| mississippiencyclopedia.org | encyclopedia | fewer than 4 top-level sections |
| netflixtechblog.com | engineering-articles | HTTP 403×1 |
| nginx.org | api-docs | fewer than 4 top-level sections |
| plato.stanford.edu | encyclopedia | over 8,000 words (max seen 28190) |
| redis.io | api-docs | over 8,000 words (max seen 53044) |
| requests.readthedocs.io | api-docs | no page met words + sections + list rules together |
| support.atlassian.com | help-centers | fewer than 4 top-level sections |
| support.audacityteam.org | help-centers | no page met words + sections + list rules together |
| support.mozilla.org | help-centers | near-empty HTML (bot or client-rendered) |
| svelte.dev | guides-tutorials | fewer than 4 top-level sections |
| tennesseeencyclopedia.net | encyclopedia | fewer than 4 top-level sections |
| www.canada.ca | public-explainers | HTTP 000×1 (000 = blocked or no response) |
| www.cdc.gov | public-explainers | HTTP 403×1 |
| www.citizendium.org | encyclopedia | HTTP 403×1 |
| www.citizensadvice.org.uk | public-explainers | near-empty HTML (bot or client-rendered) |
| www.digitalocean.com | guides-tutorials | near-empty HTML (bot or client-rendered) |
| www.ebsco.com | encyclopedia | HTTP 404×1 |
| www.fda.gov | public-explainers | fewer than 4 top-level sections |
| www.fdic.gov | public-explainers | HTTP 403×1 |
| www.gov.uk | public-explainers | fewer than 4 top-level sections |
| www.historylink.org | encyclopedia | fewer than 4 top-level sections |
| www.honeycomb.io | engineering-articles | no page met words + sections + list rules together |
| www.investor.gov | public-explainers | near-empty HTML (bot or client-rendered) |
| www.mindat.org | encyclopedia | HTTP 403×1 |
| www.mongodb.com | api-docs | no page met words + sections + list rules together |
| www.ncbi.nlm.nih.gov | encyclopedia | near-empty HTML (bot or client-rendered) |
| www.newadvent.org | encyclopedia | fewer than 4 top-level sections |
| www.newworldencyclopedia.org | encyclopedia | HTTP 520×1 |
| www.nhlbi.nih.gov | public-explainers | fewer than 4 top-level sections |
| www.niddk.nih.gov | public-explainers | under 800 words (max 711) |
| www.nimh.nih.gov | public-explainers | under 800 words (max 767) |
| www.osha.gov | public-explainers | HTTP 403×1 |
| www.postgresql.org | api-docs | no page met words + sections + list rules together |
| www.scencyclopedia.org | encyclopedia | fewer than 4 top-level sections |
| www.scholarpedia.org | encyclopedia | HTTP 000×3 (000 = blocked or no response) |
| www.ssa.gov | public-explainers | HTTP 403×1 |
| www.usa.gov | public-explainers | under 800 words (max 158) |
| www.usgs.gov | public-explainers | fewer than 4 top-level sections |
| www.weather.gov | public-explainers | fewer than 4 top-level sections |
| www.worldhistory.org | encyclopedia | HTTP 403×1 |
| www2.hse.ie | public-explainers | under 800 words (max 785) |

The environment service would not add these hosts to the allowlist, so they were never fetched: support.apple.com, support.google.com, support.microsoft.com, support.discord.com and www.britannica.com.

## Exclude list

`v20-exclude.json` holds 258 URLs: the 30 v19 pages, the probe pages (route checks set 1 and 2, and the four v18 cases), and every valid public URL in the repo's `scripts/`, `src/`, `tests/` and `README.md`. Template URLs that the repo's zod `url()` check rejects were dropped.
