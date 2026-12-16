// Built-in starter templates, ported from Warmbly's web/src/app/app/templates/presets.ts with Demail merge fields and fallbacks.
import type { Locale } from "@/lib/i18n";

export type TemplatePreset = { id: string; category: string; name: string; description: string; subject: string; body: string };

const EN: TemplatePreset[] = [
  { id: "cold-intro", category: "Sales", name: "Cold intro", description: "First touch, no prior context", subject: "Quick question",
    body: "Hi {{first_name|there}},\n\nI was reading up on what {{company|your team}} is doing and figured this was worth a quick note. We help teams like yours with [the problem you solve], usually without adding more tools.\n\nWorth a 15 minute call next week to see if it fits?\n\nThanks,\n[Your name]" },
  { id: "follow-up", category: "Sales", name: "Follow-up after 3 days", description: "A short bump after silence", subject: "Re: Quick question",
    body: "Hi {{first_name|there}},\n\nJust bumping this up in case it got buried. No worries if the timing is off.\n\nStill happy to walk you through it if you can spare 15 minutes.\n\nThanks,\n[Your name]" },
  { id: "soft-close", category: "Sales", name: "Soft close", description: "Last email in a sequence, no pressure", subject: "Should I close this out?",
    body: "Hi {{first_name|there}},\n\nI haven't heard back, so I'll stop following up. Timing matters more than the pitch.\n\nIf something changes, just reply to this email.\n\nAll the best,\n[Your name]" },
  { id: "meeting", category: "Sales", name: "Meeting request", description: "Ask for a short call with two time options", subject: "15 minutes next week?",
    body: "Hi {{first_name|there}},\n\nWould you be open to a 15 minute call about [topic]? I could do [day and time] or [day and time], or send me a time that suits you.\n\nThanks,\n[Your name]" },
  { id: "referral", category: "Sales", name: "Referral ask", description: "Find the right person", subject: "Right person at {{company|your company}}?",
    body: "Hi {{first_name|there}},\n\nI'm trying to reach whoever handles [area] at {{company|your company}}. Is that you, or could you point me to the right person?\n\nThanks a lot,\n[Your name]" },
  { id: "re-engage", category: "Nurture", name: "Re-engagement", description: "Reach out after a long quiet stretch", subject: "Still on your radar?",
    body: "Hi {{first_name|there}},\n\nIt's been a while since we spoke about [topic]. A few things have changed on our side, including [one concrete update].\n\nIs this worth revisiting now, or should I check back later in the year?\n\n[Your name]" },
  { id: "after-call", category: "Nurture", name: "Thanks after a call", description: "Recap and next step", subject: "Thanks for today",
    body: "Hi {{first_name|there}},\n\nThanks for the time today. As promised, here is a short recap:\n\n- [point one]\n- [point two]\n\nNext step: [what happens next and when].\n\n[Your name]" },
  { id: "event", category: "Events", name: "Event invite", description: "Invite to a webinar or meetup", subject: "Invite: [event name]",
    body: "Hi {{first_name|there}},\n\nWe're hosting [event name] on [date]. It's [length] on [topic], with time for questions.\n\nWould you like me to save you a seat?\n\n[Your name]" },
];

const HU: TemplatePreset[] = [
  { id: "cold-intro", category: "Értékesítés", name: "Első megkeresés", description: "Első levél, előzmény nélkül", subject: "Egy gyors kérdés",
    body: "Kedves {{first_name|Hölgyem/Uram}}!\n\nMegnéztem, mivel foglalkoznak, és úgy gondoltam, érdemes írnom. Az Önökéhez hasonló csapatoknak segítünk [a megoldott probléma] terén, általában új eszközök bevezetése nélkül.\n\nMegérne egy 15 perces beszélgetést jövő héten?\n\nKöszönöm,\n[Az Ön neve]" },
  { id: "follow-up", category: "Értékesítés", name: "Utánkövetés 3 nap után", description: "Rövid emlékeztető", subject: "Re: Egy gyors kérdés",
    body: "Kedves {{first_name|Hölgyem/Uram}}!\n\nCsak visszahoznám a levelemet, hátha elsikkadt. Ha most nem alkalmas, semmi gond.\n\nSzívesen bemutatom 15 percben, ha belefér.\n\nKöszönöm,\n[Az Ön neve]" },
  { id: "soft-close", category: "Értékesítés", name: "Lezárás", description: "Utolsó levél, nyomás nélkül", subject: "Lezárjam a témát?",
    body: "Kedves {{first_name|Hölgyem/Uram}}!\n\nMivel nem kaptam választ, nem keresem tovább. Az időzítés fontosabb, mint az ajánlat.\n\nHa változik a helyzet, elég válaszolnia erre a levélre.\n\nMinden jót,\n[Az Ön neve]" },
  { id: "meeting", category: "Értékesítés", name: "Időpontkérés", description: "Rövid hívás két időponttal", subject: "15 perc jövő héten?",
    body: "Kedves {{first_name|Hölgyem/Uram}}!\n\nNyitott lenne egy 15 perces hívásra [téma] kapcsán? Nekem [nap és időpont] vagy [nap és időpont] megfelelne, de küldhet másik időpontot is.\n\nKöszönöm,\n[Az Ön neve]" },
  { id: "referral", category: "Értékesítés", name: "Ajánlás kérése", description: "A megfelelő kapcsolattartó megtalálása", subject: "Kihez fordulhatok?",
    body: "Kedves {{first_name|Hölgyem/Uram}}!\n\nAzt a kollégát keresem, aki Önöknél a(z) [terület] területért felel. Ön az, vagy megírná, kihez fordulhatok?\n\nKöszönöm,\n[Az Ön neve]" },
  { id: "re-engage", category: "Kapcsolattartás", name: "Újrakapcsolódás", description: "Hosszabb csend után", subject: "Aktuális még?",
    body: "Kedves {{first_name|Hölgyem/Uram}}!\n\nRégen beszéltünk a(z) [téma] kapcsán. Azóta nálunk is változott néhány dolog, például [egy konkrét újdonság].\n\nÉrdemes most újra elővenni, vagy keressem az év későbbi részében?\n\n[Az Ön neve]" },
  { id: "after-call", category: "Kapcsolattartás", name: "Köszönet hívás után", description: "Összefoglaló és következő lépés", subject: "Köszönöm a mai beszélgetést",
    body: "Kedves {{first_name|Hölgyem/Uram}}!\n\nKöszönöm a mai időt. Ahogy ígértem, röviden összefoglalom:\n\n- [első pont]\n- [második pont]\n\nKövetkező lépés: [mi történik és mikor].\n\n[Az Ön neve]" },
  { id: "event", category: "Események", name: "Meghívó eseményre", description: "Webinárium vagy találkozó", subject: "Meghívó: [esemény neve]",
    body: "Kedves {{first_name|Hölgyem/Uram}}!\n\n[Dátum]-án tartjuk a(z) [esemény neve] eseményt. [Időtartam] a(z) [téma] témáról, kérdésekre is lesz idő.\n\nFoglaljak Önnek helyet?\n\n[Az Ön neve]" },
];

export function templatePresets(locale: Locale): TemplatePreset[] {
  return locale === "hu" ? HU : EN;
}
