import type { Locale } from "@/lib/i18n";

export type TemplateEmail = { subject: string; body: string; waitDays: number };
export type CampaignTemplate = { id: "meeting" | "intro" | "followup" | "blank"; emails: TemplateEmail[] };

// Starter sequences for the guided first campaign; waitDays is the pause before each email (0 for the first).
const EN: CampaignTemplate[] = [
  {
    id: "meeting",
    emails: [
      { waitDays: 0, subject: "Quick question, {{first_name}}", body: "Hi {{first_name}},\n\nI work with teams like {{company}} on [what you do]. We usually help with [the main result].\n\nWould a 15 minute call next week be worth it to see if this fits?\n\nThanks,\n[Your name]" },
      { waitDays: 3, subject: "Re: Quick question, {{first_name}}", body: "Hi {{first_name}},\n\nJust bringing this back to the top of your inbox. Is [the problem you solve] something {{company}} is looking at this quarter?\n\n[Your name]" },
      { waitDays: 4, subject: "Should I close the loop?", body: "Hi {{first_name}},\n\nI have not heard back, so I will assume the timing is not right. If that changes, just reply to this email.\n\nAll the best,\n[Your name]" },
    ],
  },
  {
    id: "intro",
    emails: [
      { waitDays: 0, subject: "An idea for {{company}}", body: "Hi {{first_name}},\n\nI noticed [something specific about their business]. We built [your product] to help companies like {{company}} [benefit].\n\nCan I send you a short overview?\n\n[Your name]" },
      { waitDays: 4, subject: "Re: An idea for {{company}}", body: "Hi {{first_name}},\n\nOne example: [a customer] used [your product] to [result]. Happy to share how it could work for {{company}}.\n\n[Your name]" },
    ],
  },
  {
    id: "followup",
    emails: [
      { waitDays: 0, subject: "Following up, {{first_name}}", body: "Hi {{first_name}},\n\nThanks again for your interest in [topic]. I wanted to check if you had any questions I can answer.\n\n[Your name]" },
      { waitDays: 5, subject: "Re: Following up, {{first_name}}", body: "Hi {{first_name}},\n\nIf it helps, I can put together a short proposal for {{company}}. Just let me know.\n\n[Your name]" },
    ],
  },
  { id: "blank", emails: [{ waitDays: 0, subject: "", body: "Hi {{first_name}},\n\n\n\n[Your name]" }] },
];

const HU: CampaignTemplate[] = [
  {
    id: "meeting",
    emails: [
      { waitDays: 0, subject: "Egy gyors kérdés, {{first_name}}", body: "Kedves {{first_name}}!\n\nOlyan cégekkel dolgozom, mint a(z) {{company}}, [amivel foglalkozik]. Leginkább [a fő eredmény] terén segítünk.\n\nMegérne egy 15 perces beszélgetést jövő héten, hogy kiderüljön, illik-e Önökhöz?\n\nKöszönöm,\n[Az Ön neve]" },
      { waitDays: 3, subject: "Re: Egy gyors kérdés, {{first_name}}", body: "Kedves {{first_name}}!\n\nCsak visszahoznám az előző levelemet. Foglalkozik a(z) {{company}} ebben a negyedévben [a megoldott probléma] kérdésével?\n\n[Az Ön neve]" },
      { waitDays: 4, subject: "Lezárjam a témát?", body: "Kedves {{first_name}}!\n\nMivel nem kaptam választ, feltételezem, hogy most nem aktuális. Ha ez változik, elég válaszolnia erre a levélre.\n\nMinden jót,\n[Az Ön neve]" },
    ],
  },
  {
    id: "intro",
    emails: [
      { waitDays: 0, subject: "Egy ötlet a(z) {{company}} számára", body: "Kedves {{first_name}}!\n\nFeltűnt, hogy [valami konkrét a cégükről]. A [termékünket] azért készítettük, hogy a(z) {{company}}-hoz hasonló cégek [előny].\n\nKüldhetek egy rövid összefoglalót?\n\n[Az Ön neve]" },
      { waitDays: 4, subject: "Re: Egy ötlet a(z) {{company}} számára", body: "Kedves {{first_name}}!\n\nEgy példa: [egy ügyfél] a [termékünkkel] [eredményt] ért el. Szívesen megmutatom, hogyan működhetne a(z) {{company}} esetében.\n\n[Az Ön neve]" },
    ],
  },
  {
    id: "followup",
    emails: [
      { waitDays: 0, subject: "Utánkövetés, {{first_name}}", body: "Kedves {{first_name}}!\n\nKöszönöm még egyszer az érdeklődését a(z) [téma] iránt. Szerettem volna megkérdezni, van-e kérdése, amiben segíthetek.\n\n[Az Ön neve]" },
      { waitDays: 5, subject: "Re: Utánkövetés, {{first_name}}", body: "Kedves {{first_name}}!\n\nHa segít, összeállítok egy rövid ajánlatot a(z) {{company}} számára. Csak jelezze.\n\n[Az Ön neve]" },
    ],
  },
  { id: "blank", emails: [{ waitDays: 0, subject: "", body: "Kedves {{first_name}}!\n\n\n\n[Az Ön neve]" }] },
];

export function campaignTemplates(locale: Locale): CampaignTemplate[] {
  return locale === "hu" ? HU : EN;
}
