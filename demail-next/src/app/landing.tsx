"use client";
import { useLocale, useT } from "@/lib/i18n/client";
import { setLocale } from "@/lib/i18n/actions";
import { offer, planPrice } from "@/lib/outreach-plan";
import Link from "next/link";
import { useRef, useState } from "react";
import "./landing.css";

const commands = [
  "demail inboxes check --domain northline.example",
  "demail warmup report --last 7d",
  "demail campaign preview agencies",
  "demail replies list --campaign agencies",
];
export function Landing({ contact }: { contact: string | null }) {
  const locale = useLocale();
  const t = useT();
  const other = locale === "hu" ? "en" : "hu";
  const [open, setOpen] = useState(false);
  const [terminal, setTerminal] = useState(false);
  const [stage, setStage] = useState(0);
  const panel = useRef<HTMLDivElement>(null);
  function advance() {
    setStage((stage + 1) % commands.length);
    requestAnimationFrame(() => {
      panel.current?.focus({ preventScroll: true });
      panel.current?.scrollIntoView({ block: "nearest" });
    });
  }
  return (
    <div
      className="demail-landing"
      onKeyDown={(e) => {
        if (e.key === "Escape") setOpen(false);
      }}
    >
      <svg width="0" height="0" style={{ position: "absolute" }} aria-hidden="true">
        <defs>
          <symbol id="logo" viewBox="0 0 36 36">
            <path d="M1 14 35 1 22 35 16 21 29 7 13 19Z" fill="#115dec" />
          </symbol>
          <symbol id="arrow" viewBox="0 0 24 24">
            <path
              d="M3 12h17m-7-7 7 7-7 7"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </symbol>
        </defs>
      </svg>
      <main>
        <div className="hero" id="top">
          <div className="scene" aria-hidden="true" />

          <svg className="flight" viewBox="0 0 800 520" aria-hidden="true">
            <defs>
              <linearGradient id="topwing" x2=".8" y2="1">
                <stop stopColor="#fff" />
                <stop offset="1" stopColor="#d1e7ff" />
              </linearGradient>
              <linearGradient id="fold" x2=".8" y2=".6">
                <stop stopColor="#1459b9" />
                <stop offset="1" stopColor="#88bffa" />
              </linearGradient>
              <linearGradient id="bottomwing" x2=".45" y2="1">
                <stop stopColor="#fff" />
                <stop offset=".62" stopColor="#f8fcff" />
                <stop offset="1" stopColor="#a3cdf8" />
              </linearGradient>
              <filter id="shadow" x="-35%" y="-30%" width="180%" height="200%">
                <feDropShadow dx="3" dy="22" stdDeviation="17" floodColor="#286eb2" floodOpacity=".22" />
              </filter>
            </defs>
            <path
              d="M-25 473C99 491 282 386 242 325C207 271 129 352 199 391C277 434 391 347 441 259"
              stroke="#286bbd"
              strokeWidth="3.5"
              strokeDasharray="10 13"
              strokeLinecap="round"
              fill="none"
            />
            <g filter="url(#shadow)" strokeLinejoin="round">
              <path d="M233 161 691 50 411 223Z" fill="url(#topwing)" stroke="white" strokeWidth="2" />
              <path d="M410 222 691 50 440 321Z" fill="url(#fold)" />
              <path d="M440 321 457 239 691 50Z" fill="#174b92" />
              <path d="M440 321 531 271 457 239Z" fill="#5f9fe6" />
              <path d="M457 239 691 50 607 327Z" fill="url(#bottomwing)" stroke="white" strokeWidth="1.5" />
              <path d="M233 161 411 223 691 50 410 219Z" fill="white" opacity=".8" />
            </g>
          </svg>
          <div className="wrap">
            <nav aria-label={t("lp.main")}>
              <a className="brand" href="#top">
                <svg aria-hidden="true">
                  <use href="#logo" />
                </svg>
                Demail
              </a>
              <div className={open ? "links open" : "links"} id="links">
                <Link className="mobile-login" href="/login">
                  {t("lp.login")}
                </Link>
                <a href="#demo" onClick={() => setOpen(false)}>
                  {t("lp.demo")}
                </a>
                <a href="#features" onClick={() => setOpen(false)}>
                  {t("lp.features")}
                </a>
                <a href="#pricing" onClick={() => setOpen(false)}>
                  {t("lp.pricing")}
                </a>
                <a href="#compare" onClick={() => setOpen(false)}>
                  {t("lp.compare")}
                </a>
                <a href="#faq" onClick={() => setOpen(false)}>
                  {t("lp.faq")}
                </a>
              </div>
              <div className="actions">
                <form action={setLocale}>
                  <button
                    type="submit"
                    className="language"
                    name="locale"
                    value={other}
                    lang={other}
                    aria-label={other === "hu" ? "Magyar" : "English"}
                  >
                    {other.toUpperCase()}
                  </button>
                </form>
                <a className="textlink" href="/login">
                  {t("lp.login")}
                </a>
                <Link className="btn" href="/signup">
                  {t("lp.start")}{" "}
                  <svg aria-hidden="true">
                    <use href="#arrow" />
                  </svg>
                </Link>
                <button
                  className="menu"
                  aria-label={t("lp.menu")}
                  onClick={() => setOpen(!open)}
                  aria-expanded={open}
                  aria-controls="links"
                >
                  <svg width="22" height="20" aria-hidden="true">
                    <path stroke="currentColor" strokeWidth="2" d="M0 5H22M0 14H22" />
                  </svg>
                </button>
              </div>
            </nav>
            <div className="lead">
              <h1>
                {t("lp.title")}
                <span>{t("lp.accent")}</span>
              </h1>
              <p>{t("lp.intro")}</p>
              <div className="row">
                <Link className="btn" href="/signup">
                  {t("lp.start")}{" "}
                  <svg aria-hidden="true">
                    <use href="#arrow" />
                  </svg>
                </Link>
                <a className="btn secondary" href="#demo">
                  {t("lp.how")}
                </a>
              </div>
            </div>
          </div>
        </div>
        <section id="demo" className="wrap">
          <div className="center">
            <div className="label">{t("lp.interactive")}</div>
            <h2>{t("lp.workflow")}</h2>
            <p className="intro">{t("lp.sample")}</p>
            <div className="switch" role="group" aria-label={t("lp.view")}>
              <button aria-pressed={!terminal} onClick={() => setTerminal(false)}>
                {t("lp.claude")}
              </button>
              <button aria-pressed={terminal} onClick={() => setTerminal(true)}>
                {t("lp.cli")}
              </button>
            </div>
          </div>
          <div className="demo">
            <div>
              <button className="step" aria-pressed={stage === 0} onClick={() => setStage(0)}>
                <strong>{t("lp.setup")}</strong>
                <span>{t("lp.setupText")}</span>
              </button>
              <button className="step" aria-pressed={stage === 1} onClick={() => setStage(1)}>
                <strong>{t("lp.warm")}</strong>
                <span>{t("lp.warmText")}</span>
              </button>
              <button className="step" aria-pressed={stage === 2} onClick={() => setStage(2)}>
                <strong>{t("lp.approve")}</strong>
                <span>{t("lp.approveText")}</span>
              </button>
              <button className="step" aria-pressed={stage === 3} onClick={() => setStage(3)}>
                <strong>{t("lp.answer")}</strong>
                <span>{t("lp.answerText")}</span>
              </button>
            </div>
            <div ref={panel} tabIndex={-1} className="panel" aria-live="polite">
              {stage === 0 && (
                <>
                  <header>
                    {t("lp.mailbox")}
                    <span className="tag">{terminal ? t("lp.example") : t("lp.sampleTag")}</span>
                  </header>
                  {terminal ? <pre>$ {commands[stage]}</pre> : <p>{t("lp.brief")}</p>}
                  <p>{t("lp.result")}</p>
                  <div className="meta">
                    <span>{t("lp.senders")}</span>
                    <b>{t("lp.connected")}</b>
                  </div>
                  <div className="meta">
                    <span>{t("lp.dns")}</span>
                    <b>{t("lp.passed")}</b>
                  </div>
                  <button onClick={advance} className="btn next">
                    {t("lp.check")}
                  </button>
                </>
              )}
              {stage === 1 && (
                <>
                  <header>
                    {t("lp.report")}
                    <span className="tag">{terminal ? t("lp.example") : t("lp.week")}</span>
                  </header>
                  {terminal ? <pre>$ {commands[stage]}</pre> : <p>{t("lp.question")}</p>}
                  <div className="meta">
                    <span>{t("lp.inbox")}</span>
                    <b>{t("lp.received")}</b>
                  </div>
                  <div className="meta">
                    <span>{t("lp.spam")}</span>
                    <b>{t("lp.spamCount")}</b>
                  </div>
                  <div className="meta">
                    <span>{t("lp.goal")}</span>
                    <b>{t("lp.steady")}</b>
                  </div>
                  <p>{t("lp.warning")}</p>
                  <button onClick={advance} className="btn next">
                    {t("lp.draft")}
                  </button>
                </>
              )}
              {stage === 2 && (
                <>
                  <header>
                    {t("lp.review")}{" "}
                    <span className="tag">{terminal ? t("lp.example") : t("lp.draftTag")}</span>
                  </header>
                  {terminal ? <pre>$ {commands[stage]}</pre> : <p>{t("lp.task")}</p>}
                  <p>
                    <b>{t("lp.subject")}</b>
                  </p>
                  <p>{t("lp.email")}</p>
                  <div className="meta">
                    <span>{t("lp.csv")}</span>
                    <b>{t("lp.eligible")}</b>
                  </div>
                  <div className="meta">
                    <span>{t("lp.unsub")}</span>
                    <b>{t("lp.excluded")}</b>
                  </div>
                  <div className="meta">
                    <span>{t("lp.stop")}</span>
                    <b>{t("lp.on")}</b>
                  </div>
                  <button onClick={advance} className="btn next">
                    {t("lp.simulate")}
                  </button>
                </>
              )}
              {stage === 3 && (
                <>
                  <header>
                    Unibox <span className="tag">{terminal ? t("lp.example") : t("lp.replyTag")}</span>
                  </header>
                  {terminal ? <pre>$ {commands[stage]}</pre> : <p>{t("lp.replies")}</p>}
                  <p>
                    <b>Maya Chen · Fieldwork</b>
                  </p>
                  <p>{t("lp.reply")}</p>
                  <div className="meta">
                    <span>{t("lp.follow")}</span>
                    <b>{t("lp.canceled")}</b>
                  </div>
                  <p>{t("lp.stopped")}</p>
                  <button onClick={advance} className="btn next secondary">
                    {t("lp.restart")}
                  </button>
                </>
              )}
            </div>
          </div>
        </section>

        <section id="features" className="wrap">
          <div className="label">{t("lp.features")}</div>
          <h2>{t("lp.control")}</h2>
          <div className="path">
            <article>
              <div className="label">{t("lp.delivery")}</div>
              <h3>{t("lp.placement")}</h3>
              <p>{t("lp.placementText")}</p>
            </article>
            <article>
              <div className="label">{t("lp.campaigns")}</div>
              <h3>{t("lp.preview")}</h3>
              <p>{t("lp.previewText")}</p>
            </article>
            <article>
              <div className="label">{t("lp.unified")}</div>
              <h3>{t("lp.converse")}</h3>
              <p>{t("lp.converseText")}</p>
            </article>
          </div>
        </section>
        <section id="pricing" className="pricing">
          <div className="wrap split">
            <div>
              <div className="label">{t("lp.pricing")}</div>
              <h2>Demail Outreach</h2>
              <div className="price">
                {locale === "hu" ? offer.usd + " USD" : "$" + offer.usd}{" "}
                <span>{locale === "hu" ? offer.days + " napra" : "for " + offer.days + " days"}</span>
              </div>
              <p>{t("lp.plan")}</p>
              <div className="terms">{t("lp.invoice")}</div>
              <Link className="btn" href="/signup">
                {t("lp.account")}{" "}
                <svg aria-hidden="true">
                  <use href="#arrow" />
                </svg>
              </Link>
            </div>
            <ul className="offer">
              <li>{t("lp.ai")}</li>
              <li>{t("lp.tests")}</li>
              <li>{t("lp.limits")}</li>
              <li>{t("lp.reports")}</li>
            </ul>
          </div>
          <p className="terms wrap">{t("lp.extra")}</p>
        </section>
        <section className="wrap comparison" id="compare">
          <div className="label">{t("lp.plans")}</div>
          <h2>{t("lp.compareTitle")}</h2>
          <p>{t("lp.compareBody")}</p>
          <table aria-label={t("lp.table")}>
            <thead>
              <tr>
                <th>{t("lp.planLabel")}</th>
                <th>{t("lp.price")}</th>
                <th>{t("lp.scope")}</th>
                <th>{t("lp.included")}</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <th scope="row">Demail · Outreach</th>
                <td data-label={t("lp.price")}>{planPrice(locale)}</td>
                <td data-label={t("lp.scope")}>{t("lp.daily")}</td>
                <td data-label={t("lp.included")}>{t("lp.tools")}</td>
              </tr>
              <tr>
                <th scope="row">
                  <a href="https://instantly.ai/pricing">Instantly · Growth ↗</a>
                </th>
                <td data-label={t("lp.price")}>{t("lp.growthPrice")}</td>
                <td data-label={t("lp.scope")}>{t("lp.growthCap")}</td>
                <td data-label={t("lp.included")}>{t("lp.growthTools")}</td>
              </tr>
              <tr>
                <th scope="row">
                  <a href="https://www.smartlead.ai/pricing">Smartlead · Base ↗</a>
                </th>
                <td data-label={t("lp.price")}>{t("lp.basePrice")}</td>
                <td data-label={t("lp.scope")}>{t("lp.baseCap")}</td>
                <td data-label={t("lp.included")}>{t("lp.baseTools")}</td>
              </tr>
              <tr>
                <th scope="row">
                  <a href="https://www.lemlist.com/pricing">lemlist · Email ↗</a>
                </th>
                <td data-label={t("lp.price")}>{t("lp.emailPrice")}</td>
                <td data-label={t("lp.scope")}>{t("lp.emailCap")}</td>
                <td data-label={t("lp.included")}>{t("lp.emailTools")}</td>
              </tr>
            </tbody>
          </table>
          <div className="terms">{t("lp.date")}</div>
        </section>
        <section id="faq" className="wrap split">
          <div>
            <div className="label">{t("lp.faq")}</div>
            <h2>{t("lp.before")}</h2>
          </div>
          <div className="faq">
            <details>
              <summary>{t("lp.available")}</summary>
              <p>{t("lp.availableText")}</p>
            </details>
            <details>
              <summary>{t("lp.warmQuestion")}</summary>
              <p>{t("lp.warmAnswer")}</p>
            </details>
            <details>
              <summary>{t("lp.guarantee")}</summary>
              <p>{t("lp.guaranteeText")}</p>
            </details>
            <details>
              <summary>{t("lp.providers")}</summary>
              <p>{t("lp.providersText")}</p>
            </details>
            <details>
              <summary>{t("lp.agent")}</summary>
              <p>{t("lp.agentText")}</p>
            </details>
            <details>
              <summary>{t("lp.authority")}</summary>
              <p>{t("lp.authorityText")}</p>
            </details>
            <details>
              <summary>{t("lp.contacts")}</summary>
              <p>{t("lp.contactsText")}</p>
            </details>
            <details>
              <summary>{t("lp.hosting")}</summary>
              <p>{t("lp.hostingText")}</p>
            </details>
          </div>
        </section>
      </main>
      <footer className="wrap">
        <a className="brand" href="#top">
          <svg aria-hidden="true">
            <use href="#logo" />
          </svg>
          Demail
        </a>
        {contact && <a href={contact}>{t("nav.support")}</a>}
        <Link href="/signup">{t("lp.go")}</Link>
      </footer>
    </div>
  );
}
