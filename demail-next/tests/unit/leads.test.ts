import { describe, expect, test } from "vitest";
import { buildOverpassQuery, parseOverpass } from "@/lib/leads/overpass";
import { categoryFilters, parseGoogle } from "@/lib/leads/places";
import { contactLinks, decodeCfEmail, extractEmails, extractOwners, extractPhones, extractSocials } from "@/lib/leads/extract";
import { isForeignEmail, rankEmails } from "@/lib/leads/pick";
import { commonEnding, guessDomains, pageBelongsTo } from "@/lib/leads/guess";
import { reachability, scoreLead } from "@/lib/leads/score";
import { parseRobots, robotsAllows } from "@/lib/leads/robots";
import { assertPublicSite, otherAddress, readSite } from "@/lib/leads/site";
import { leadsToCsv } from "@/lib/leads/csv";

describe("overpass query", () => {
  test("builds a radius query for a preset", () => {
    const q = buildOverpassQuery({ latitude: 46.25, longitude: 20.15, radiusM: 2000, category: "restaurants" });
    expect(q).toContain('nwr["amenity"="restaurant"]["name"](around:2000,46.25000,20.15000);');
    expect(q).toContain("out center tags 300;");
  });
  test("accepts one custom tag and refuses anything else", () => {
    expect(categoryFilters("shop=bakery")).toEqual(["shop=bakery"]);
    expect(categoryFilters('shop"];out;//')).toBeNull();
    expect(() => buildOverpassQuery({ latitude: 0, longitude: 0, radiusM: 2000, category: "a b" })).toThrow();
    expect(() => buildOverpassQuery({ latitude: 91, longitude: 0, radiusM: 2000, category: "shops" })).toThrow();
    expect(() => buildOverpassQuery({ latitude: 0, longitude: 0, radiusM: 99999, category: "shops" })).toThrow();
  });
  test("parses elements and keeps only named places", () => {
    const places = parseOverpass(
      { elements: [{ type: "node", id: 7, lat: 1, lon: 2, tags: { name: "Bakery", shop: "bakery", website: "bakery.example.hu", phone: "+36 1 234 5678; 2", email: "Hello@Bakery.example.hu" } }, { type: "node", id: 8, tags: {} }] },
      "shops",
    );
    expect(places).toHaveLength(1);
    expect(places[0]).toMatchObject({ sourceId: "n7", website: "http://bakery.example.hu/", phone: "+36 1 234 5678", email: "hello@bakery.example.hu", category: "bakery" });
  });
  test("parses Google places", () => {
    const [p] = parseGoogle({ places: [{ id: "abc", displayName: { text: "Cafe" }, websiteUri: "https://cafe.example", location: { latitude: 1, longitude: 2 } }, { id: "x" }] });
    expect(p).toMatchObject({ sourceId: "g:abc", name: "Cafe", latitude: 1 });
  });
});

describe("extraction", () => {
  test("finds plain, mailto, entity and obfuscated emails and skips junk", () => {
    const html = `<a href="mailto:Info@Shop.example.com?subject=x">mail</a> <p>sales [at] shop [dot] example [dot] com</p>
      <p>boss(at)shop.example.com</p><p>&#99;ontact@shop.example.com</p><img src="logo@2x.png"> noreply@shop.example.com`;
    const emails = extractEmails(html);
    expect(emails).toEqual(expect.arrayContaining(["info@shop.example.com", "sales@shop.example.com", "boss@shop.example.com", "contact@shop.example.com"]));
    expect(emails.some((e) => e.includes("noreply") || e.endsWith(".png"))).toBe(false);
  });
  test("decodes Cloudflare protected emails", () => {
    const key = 0x2a;
    const hex = [key, ..."a@b.hu".split("").map((c) => c.charCodeAt(0) ^ key)].map((n) => n.toString(16).padStart(2, "0")).join("");
    expect(decodeCfEmail(hex)).toBe("a@b.hu");
    expect(extractEmails(`<a class="__cf_email__" data-cfemail="${hex}">[email protected]</a>`)).toContain("a@b.hu");
  });
  test("finds phones from tel links and international text, not prices or dates", () => {
    const phones = extractPhones(`<a href="tel:+36301234567">call</a> Phone: +36 1 234 5678. Price 12990 Ft, since 2019-05-01, id 1234567890`);
    expect(phones).toContain("+36301234567");
    expect(phones).toContain("+36 1 234 5678");
    expect(phones).toHaveLength(2);
  });
  test("finds profile links and skips share links", () => {
    const s = extractSocials(`<a href="https://www.linkedin.com/company/acme/">x</a><a href="https://facebook.com/sharer/sharer.php?u=1">s</a><a href="https://www.instagram.com/acme.hu/">i</a><a href="https://twitter.com/intent/tweet">t</a>`);
    expect(s).toEqual({ linkedin: "https://www.linkedin.com/company/acme", instagram: "https://www.instagram.com/acme.hu" });
  });
  test("finds owner names from JSON-LD and from a role in the text", () => {
    expect(extractOwners(`<script type="application/ld+json">{"@type":"Organization","founder":{"@type":"Person","name":"Anna Kovacs"}}</script>`)).toEqual(["Anna Kovacs"]);
    expect(extractOwners("<p>Owner: Peter Nagy welcomes you</p>")[0]).toContain("Peter Nagy");
    expect(extractOwners("<p>Our Team page</p>")).toEqual([]);
  });
  test("picks same-host contact and about links", () => {
    const html = `<a href="/about-us">a</a><a href="/kapcsolat">k</a><a href="https://other.example/contact">x</a><a href="/blog">b</a><a href="/about-us">dup</a>`;
    expect(contactLinks(html, "https://shop.example/")).toEqual(["https://shop.example/kapcsolat", "https://shop.example/about-us"]);
    const many = `<a href="/rolunk/">1</a><a href="/rolunk">1</a><a href="/rolunk/csapat">2</a><a href="/about">3</a><a href="/el%C3%A9rhet%C5%91s%C3%A9g">e</a>`;
    expect(contactLinks(many, "https://shop.example/")).toEqual(["https://shop.example/el%C3%A9rhet%C5%91s%C3%A9g", "https://shop.example/rolunk/", "https://shop.example/rolunk/csapat"]);
  });
});

describe("choosing an address", () => {
  const site = "https://www.kovacsbolt.hu/";
  test("prefers the business's own domain over a web agency's and a privacy desk", () => {
    expect(rankEmails(["hello@webugynokseg.hu", "gdpr@kovacsbolt.hu", "kovacs@gmail.com", "Info@kovacsbolt.hu", "anna@kovacsbolt.hu"], site))
      .toEqual(["info@kovacsbolt.hu", "anna@kovacsbolt.hu", "gdpr@kovacsbolt.hu", "kovacs@gmail.com", "hello@webugynokseg.hu"]);
  });
  test("knows which addresses belong to somebody else", () => {
    expect(isForeignEmail("hello@webugynokseg.hu", site)).toBe(true);
    expect(isForeignEmail("bolt@t-online.hu", site)).toBe(false);
    expect(isForeignEmail("info@mail.kovacsbolt.hu", site)).toBe(false);
  });
});

describe("finding a missing website", () => {
  test("builds local domains from the name without the company form", () => {
    expect(guessDomains("Kovács Pékség Kft.", "Szeged", "hu").slice(0, 4)).toEqual(["kovacspekseg.hu", "kovacs-pekseg.hu", "kovacspeksegszeged.hu", "kovacs-pekseg-szeged.hu"]);
    expect(guessDomains("ABC", null, "hu")).toEqual([]);
    expect(commonEnding(["https://a.hu/", "https://b.hu/", "https://c.com/", "https://d.de/"])).toBe("hu");
  });
  test("accepts a page only with the phone number, or the name and the place", () => {
    const lead = { name: "Kovács Pékség", phone: "+36 62 123 456", address: "Fő utca 3, 6720, Szeged", town: "Szeged" };
    expect(pageBelongsTo("<p>Hívjon: 06 (62) 123-456</p>", lead)).toBe(true);
    expect(pageBelongsTo("<h1>Kovács Pékség</h1><p>6720 Szeged</p>", lead)).toBe(true);
    expect(pageBelongsTo("<h1>Kovács Pékség</h1><p>Budapest</p>", lead)).toBe(false);
    expect(pageBelongsTo("<h1>This domain is for sale</h1>", lead)).toBe(false);
  });
  test("does not take a common word, or the name repeated in the address, as proof", () => {
    const shop = { name: "Vegyesbolt", phone: null, address: "Vegyesbolt, Budapest, Visegrádi utca 12, 1132, Hungary", town: "Budapest" };
    expect(pageBelongsTo("<h1>Vegyesbolt</h1><p>Budapest</p>", shop)).toBe(false);
    expect(pageBelongsTo("<h1>Vegyesbolt</h1><p>Visegrádi utca 12</p>", shop)).toBe(true);
  });
});

describe("scoring", () => {
  const base = { email: null, emailStatus: null, phone: null, siteStatus: "none", categoryMatch: false } as const;
  test("adds up the five signals", () => {
    expect(scoreLead(base)).toBe(0);
    expect(scoreLead({ email: "a@b.hu", emailStatus: "valid", phone: "+36 1 2345678", siteStatus: "ok", categoryMatch: true })).toBe(100);
    expect(scoreLead({ ...base, email: "a@b.hu", emailStatus: "risky" })).toBe(43);
  });
  test("an invalid address earns nothing and reach falls back to phone", () => {
    const l = { ...base, email: "a@b.hu", emailStatus: "invalid" as const, phone: "+36 1 2345678" };
    expect(scoreLead(l)).toBe(15);
    expect(reachability(l)).toBe("phone");
    expect(reachability({ email: "a@b.hu", emailStatus: "valid", phone: null })).toBe("verified_email");
  });
});

describe("robots.txt", () => {
  const txt = `User-agent: *\nDisallow: /private\nAllow: /private/open\nDisallow: /*.pdf$\n\nUser-agent: DemailBot\nDisallow: /nobots\n`;
  test("a group naming the bot wins over the wildcard group", () => {
    const r = parseRobots(txt, "demailbot");
    expect(robotsAllows(r, "/nobots/x")).toBe(false);
    expect(robotsAllows(r, "/private")).toBe(true);
  });
  test("longest rule wins, allow wins ties, wildcards and end anchors work", () => {
    const r = parseRobots(txt, "otherbot");
    expect(robotsAllows(r, "/private/secret")).toBe(false);
    expect(robotsAllows(r, "/private/open/page")).toBe(true);
    expect(robotsAllows(r, "/files/a.pdf")).toBe(false);
    expect(robotsAllows(r, "/files/a.pdf.html")).toBe(true);
    expect(robotsAllows(parseRobots("User-agent: *\nDisallow:\n", "x"), "/anything")).toBe(true);
    expect(robotsAllows(parseRobots("User-agent: *\nDisallow: /\n", "x"), "/")).toBe(false);
  });
});

describe("site reader safety", () => {
  const pub = async () => ["93.184.216.34"];
  test("refuses private and non-web targets", async () => {
    for (const u of ["http://127.0.0.1/", "http://10.0.0.5/", "http://169.254.169.254/latest", "http://[::1]/", "http://localhost/", "http://printer.local/", "ftp://example.com/", "http://user:pw@example.com/", "http://example.com:8080/"]) {
      await expect(assertPublicSite(u, pub)).rejects.toThrow();
    }
  });
  test("refuses a name that resolves to a private address, accepts a public one", async () => {
    await expect(assertPublicSite("https://sneaky.example/", async () => ["93.184.216.34", "192.168.1.9"])).rejects.toThrow();
    await expect(assertPublicSite("https://shop.example/", pub)).resolves.toBeInstanceOf(URL);
  });
  test("reads at most four pages, honours robots.txt and re-checks redirects", async () => {
    const seen: string[] = [];
    const html = (body: string) => new Response(body, { headers: { "content-type": "text/html" } });
    const f = async (url: string) => {
      seen.push(new URL(url).pathname);
      if (url.endsWith("/robots.txt")) return new Response("User-agent: *\nDisallow: /contact", { headers: { "content-type": "text/plain" } });
      if (url.endsWith("/")) return html(`<a href="/contact">c</a><a href="/about">a</a><a href="/team">t</a><a href="/kapcsolat">k</a><a href="/impressum">i</a> info@shop.example`);
      return html("<p>hello</p>");
    };
    const r = await readSite("https://shop.example/", f, pub);
    expect(r.status).toBe("ok");
    expect(r.data.emails).toEqual(["info@shop.example"]);
    expect(r.pages).toBeLessThanOrEqual(4);
    expect(seen).not.toContain("/contact");
    const hop = async (url: string) => (url.includes("shop.example") ? new Response(null, { status: 302, headers: { location: "http://10.0.0.1/admin" } }) : html("x"));
    expect((await readSite("https://shop.example/", hop, pub)).status).toBe("unreachable");
  });
  test("a site that robots.txt closes is blocked", async () => {
    const f = async () => new Response("User-agent: *\nDisallow: /", { headers: { "content-type": "text/plain" } });
    expect((await readSite("https://shop.example/", f, pub)).status).toBe("blocked");
  });
});

test("CSV export quotes formula cells", () => {
  const csv = leadsToCsv([{ name: "=HYPERLINK(1)", email: "a@b.hu", socials: { linkedin: "https://linkedin.com/company/x" }, score: 50 }]);
  expect(csv).toContain("'=HYPERLINK(1)");
  expect(csv).toContain("https://linkedin.com/company/x");
});

describe("a listed address that no longer works", () => {
  const publicHost = async () => ["93.184.216.34"];
  const html = (body: string) => new Response(body, { headers: { "content-type": "text/html" } });
  const site = (pages: Record<string, () => Response>) => {
    const asked: string[] = [];
    return { asked, f: async (url: string) => { asked.push(url); const page = pages[url]; if (!page) throw new TypeError("fetch failed"); return page(); } };
  };

  test("falls back to the front page when the page is gone", async () => {
    const { f } = site({ "https://a.example/robots.txt": () => new Response("", { status: 404 }), "https://a.example/old.html": () => new Response("", { status: 404 }), "https://a.example/": () => html("info@a.example") });
    expect(await readSite("https://a.example/old.html", f, publicHost)).toEqual({ status: "ok", data: expect.objectContaining({ emails: ["info@a.example"] }), pages: 1 });
  });

  test("tries the name with or without www once, and still honours that host's robots.txt", async () => {
    const open = site({ "https://a.example/": () => html("info@a.example") });
    expect((await readSite("https://www.a.example/", open.f, publicHost)).data.emails).toEqual(["info@a.example"]);
    const closed = site({ "https://a.example/robots.txt": () => new Response("User-agent: *\nDisallow: /", { headers: { "content-type": "text/plain" } }), "https://a.example/": () => html("info@a.example") });
    expect((await readSite("https://www.a.example/", closed.f, publicHost)).status).toBe("blocked");
    expect(closed.asked).not.toContain("https://a.example/");
  });

  test("leaves a site alone that refuses or is too slow", async () => {
    const refused = site({ "https://a.example/x": () => new Response("", { status: 403 }), "https://a.example/": () => html("info@a.example") });
    expect((await readSite("https://a.example/x", refused.f, publicHost)).status).toBe("unreachable");
    expect(refused.asked).not.toContain("https://a.example/");
    const slow: string[] = [];
    await readSite("https://a.example/", async (url) => { slow.push(url); throw new DOMException("slow", "TimeoutError"); }, publicHost);
    expect(slow).toEqual(["https://a.example/robots.txt", "https://a.example/"]);
    expect(otherAddress("http://93.184.216.34/", "failed")).toBeNull();
    expect(otherAddress("https://a.example/", "gone")).toBeNull();
  });
});
