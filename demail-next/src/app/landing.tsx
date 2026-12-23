"use client";
import { useRef, useState } from "react";
import "./landing.css";

const commands = [
  "demail inboxes plan --count 2 --domain northline.example",
  "demail warmup report --last 7d",
  "demail campaign preview agencies",
  "demail replies list --campaign agencies",
];
function pilotMessage(provider: string) {
  return (
    "Hi, I’d like to try a guided Demail pilot. Our team uses " +
    provider +
    ". Could you confirm the pilot fee and available onboarding dates?"
  );
}
export function Landing() {
  const [open, setOpen] = useState(false);
  const [terminal, setTerminal] = useState(false);
  const [stage, setStage] = useState(0);
  const [message, setMessage] = useState(pilotMessage("Google Workspace"));
  const [notice, setNotice] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  function requestPilot() {
    setOpen(false);
    setNotice("");
    dialog.current?.showModal();
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(message);
      setNotice("Copied. Paste it into your email reply.");
    } catch {
      textarea.current?.select();
      setNotice("Use your device’s Copy command, then paste into your reply.");
    }
  }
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
            <nav aria-label="Main">
              <a className="brand" href="#top">
                <svg aria-hidden="true">
                  <use href="#logo" />
                </svg>
                Demail
              </a>
              <div className={open ? "links open" : "links"} id="links">
                <a href="#demo" onClick={() => setOpen(false)}>
                  Product demo
                </a>
                <a href="#roadmap" onClick={() => setOpen(false)}>
                  Roadmap
                </a>
                <a href="#pricing" onClick={() => setOpen(false)}>
                  Pricing
                </a>
                <a href="#compare" onClick={() => setOpen(false)}>
                  Compare
                </a>
                <a href="#faq" onClick={() => setOpen(false)}>
                  FAQ
                </a>
              </div>
              <div className="actions">
                <a className="textlink" href="/login">
                  Sign in
                </a>
                <button className="btn request" onClick={requestPilot}>
                  Request a pilot{" "}
                  <svg aria-hidden="true">
                    <use href="#arrow" />
                  </svg>
                </button>
                <button
                  className="menu"
                  aria-label="Toggle navigation"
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
                Cold outreach,<span>set up by AI.</span>
              </h1>
              <p>
                Ask your agent to warm up your mailboxes, check where test emails land and prepare your
                campaign for approval.
              </p>
              <div className="row">
                <a className="btn" href="#demo">
                  Try the demo{" "}
                  <svg aria-hidden="true">
                    <use href="#arrow" />
                  </svg>
                </a>
                <a className="btn secondary" href="#pricing">
                  See pricing
                </a>
              </div>
            </div>
          </div>
        </div>
        <section id="demo" className="wrap">
          <div className="center">
            <div className="label">Interactive product preview</div>
            <h2>Start in Claude or the CLI</h2>
            <p className="intro">
              See how an agent could take you from mailbox setup to your first reply. Both previews use sample
              data and send nothing.
            </p>
            <div className="switch" role="group" aria-label="Preview interface">
              <button aria-pressed={!terminal} onClick={() => setTerminal(false)}>
                Claude app
              </button>
              <button aria-pressed={terminal} onClick={() => setTerminal(true)}>
                Terminal / CLI
              </button>
            </div>
          </div>
          <div className="demo">
            <div>
              <button className="step" aria-pressed={stage === 0} onClick={() => setStage(0)}>
                <strong>01 &nbsp; Set up your inboxes</strong>
                <span>
                  Describe your audience and goal. Your agent checks your sending domain and flags any missing
                  permissions.
                </span>
              </button>
              <button className="step" aria-pressed={stage === 1} onClick={() => setStage(1)}>
                <strong>02 &nbsp; Warm up and test</strong>
                <span>
                  Build up volume gradually. Check the inbox and spam folders of test accounts before
                  increasing your daily limit.
                </span>
              </button>
              <button className="step" aria-pressed={stage === 2} onClick={() => setStage(2)}>
                <strong>03 &nbsp; Approve your campaign</strong>
                <span>
                  Review the audience, sending pace and personalized follow-up. You decide when to launch.
                </span>
              </button>
              <button className="step" aria-pressed={stage === 3} onClick={() => setStage(3)}>
                <strong>04 &nbsp; Handle replies</strong>
                <span>Read replies in one inbox and stop the sequence when a prospect answers.</span>
              </button>
            </div>
            <div ref={panel} tabIndex={-1} className="panel" aria-live="polite">
              {stage === 0 && (
                <>
                  <header>
                    Mailbox setup <span className="tag">{terminal ? "Illustrative CLI" : "Preview"}</span>
                  </header>
                  {terminal ? (
                    <pre>$ {commands[stage]}</pre>
                  ) : (
                    <p>
                      “Set up two premium inboxes for Northline. Warm them up, then draft a campaign for the
                      agencies in my CSV. Ask me before buying or sending anything.”
                    </p>
                  )}
                  <p>
                    I found your domain. Review the mailbox order and approve access with your provider. I’ll
                    check the connection and email authentication next.
                  </p>
                  <div className="meta">
                    <span>Premium inboxes</span>
                    <b>2 requested</b>
                  </div>
                  <div className="meta">
                    <span>Purchase</span>
                    <b>Awaiting approval</b>
                  </div>
                  <button onClick={advance} className="btn next">
                    Simulate setup →
                  </button>
                </>
              )}
              {stage === 1 && (
                <>
                  <header>
                    Warmup report <span className="tag">{terminal ? "Illustrative CLI" : "Sample week"}</span>
                  </header>
                  {terminal ? (
                    <pre>$ {commands[stage]}</pre>
                  ) : (
                    <p>“How did our warmup emails do this week? Can we increase volume?”</p>
                  )}
                  <div className="meta">
                    <span>Inbox</span>
                    <b>18 messages</b>
                  </div>
                  <div className="meta">
                    <span>Spam</span>
                    <b>2 messages</b>
                  </div>
                  <div className="meta">
                    <span>Daily warmup target</span>
                    <b>Hold steady</b>
                  </div>
                  <p>
                    Two messages landed in spam. Keep the current pace and test again before increasing
                    volume. You can prepare a draft in the meantime.
                  </p>
                  <button onClick={advance} className="btn next">
                    Review draft →
                  </button>
                </>
              )}
              {stage === 2 && (
                <>
                  <header>
                    Campaign review{" "}
                    <span className="tag">{terminal ? "Illustrative CLI" : "Sample draft"}</span>
                  </header>
                  {terminal ? (
                    <pre>$ {commands[stage]}</pre>
                  ) : (
                    <p>“Offer each agency a homepage review. Follow up once after three days.”</p>
                  )}
                  <p>
                    <b>Subject · A homepage review for Fieldwork</b>
                  </p>
                  <p>
                    Hi Maya, would a short video showing where visitors might get stuck on Fieldwork’s
                    homepage be useful? I can send it over this week.
                  </p>
                  <div className="meta">
                    <span>From your CSV</span>
                    <b>23 eligible</b>
                  </div>
                  <div className="meta">
                    <span>Unsubscribed</span>
                    <b>1 excluded</b>
                  </div>
                  <div className="meta">
                    <span>Stop on reply</span>
                    <b>On</b>
                  </div>
                  <button onClick={advance} className="btn next">
                    Simulate launch →
                  </button>
                </>
              )}
              {stage === 3 && (
                <>
                  <header>
                    Unibox <span className="tag">{terminal ? "Illustrative CLI" : "Sample reply"}</span>
                  </header>
                  {terminal ? (
                    <pre>$ {commands[stage]}</pre>
                  ) : (
                    <p>“Show me who replied and which follow-ups stopped.”</p>
                  )}
                  <p>
                    <b>Maya Chen · Fieldwork</b>
                  </p>
                  <p>
                    Yes, please send the video. We’re redesigning the homepage next month, so the timing is
                    good.
                  </p>
                  <div className="meta">
                    <span>Follow-up for Maya</span>
                    <b>Canceled</b>
                  </div>
                  <p>
                    Maya replied, so the scheduled follow-up won’t go out. You can pick up the conversation in
                    Unibox.
                  </p>
                  <button onClick={advance} className="btn next secondary">
                    Restart preview
                  </button>
                </>
              )}
            </div>
          </div>
        </section>

        <section id="roadmap" className="wrap">
          <div className="label">Product roadmap</div>
          <h2>What you can try and what’s next</h2>
          <div className="path">
            <article>
              <div className="label">Guided pilot</div>
              <h3>Campaigns and replies</h3>
              <p>
                Bring your mailbox and a CSV. Prepare a sequence with an MCP-compatible agent, set sending
                limits and track replies and bounces in Demail.
              </p>
            </article>
            <article>
              <div className="label">Planned</div>
              <h3>Premium inboxes</h3>
              <p>
                Order managed mailboxes, start warmup and check inbox placement from Claude or the command
                line. Approve purchases and launches in the same workflow.
              </p>
            </article>
            <article>
              <div className="label">Later</div>
              <h3>Built-in lead database</h3>
              <p>
                Describe the companies and roles you want to reach. Review matching leads and add them to a
                sequence without importing a CSV.
              </p>
            </article>
          </div>
        </section>
        <section id="pricing" className="pilot">
          <div className="wrap split">
            <div>
              <div className="label">Pricing · Guided pilot</div>
              <h2>One mailbox, one campaign.</h2>
              <div className="price">
                $99 <span>for 30 days</span>
              </div>
              <div className="terms">Proposed one-time fee in USD. No automatic renewal.</div>
              <p>
                We’ll help your team test one campaign in your own inboxes before you reach out to prospects.
              </p>
              <button className="btn request" onClick={requestPilot}>
                Request a pilot{" "}
                <svg aria-hidden="true">
                  <use href="#arrow" />
                </svg>
              </button>
            </div>
            <ul className="offer">
              <li>Connect your mailbox and check delivery</li>
              <li>Preview an email and one follow-up</li>
              <li>Test what happens after a reply or unsubscribe</li>
              <li>Review sends, replies and bounces together</li>
            </ul>
          </div>
          <p className="terms wrap">
            Bring your own mailbox and contact list. You pay your provider for email hosting and your domain.
            Premium inboxes and lead data are outside the pilot.
          </p>
        </section>
        <section className="wrap comparison" id="compare">
          <div className="label">Compare plans</div>
          <h2>What does each plan include?</h2>
          <p>
            Choose a guided first campaign or compare the monthly sending limits of three outreach
            subscriptions.
          </p>
          <table aria-label="Guided pilot and monthly outreach subscriptions">
            <thead>
              <tr>
                <th>Plan</th>
                <th>Price</th>
                <th>Sending scope</th>
                <th>Included features</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <th scope="row">Demail · Pilot</th>
                <td data-label="Price">$99 once (proposed)</td>
                <td data-label="Sending scope">One 30-day campaign with an agreed daily cap</td>
                <td data-label="Includes">
                  Guided setup with your mailbox, a test send and a results review
                </td>
              </tr>
              <tr>
                <th scope="row">
                  <a href="https://instantly.ai/pricing">Instantly · Growth ↗</a>
                </th>
                <td data-label="Price">$47 / month</td>
                <td data-label="Sending scope">5,000 emails / month</td>
                <td data-label="Includes">1,000 uploaded contacts, unlimited email accounts and warmup</td>
              </tr>
              <tr>
                <th scope="row">
                  <a href="https://www.smartlead.ai/pricing">Smartlead · Base ↗</a>
                </th>
                <td data-label="Price">$39 / month</td>
                <td data-label="Sending scope">6,000 emails / month</td>
                <td data-label="Includes">Storage for 2,000 contacts and the Foundation warmup pool</td>
              </tr>
              <tr>
                <th scope="row">
                  <a href="https://www.lemlist.com/pricing">lemlist · Email ↗</a>
                </th>
                <td data-label="Price">€69 / month</td>
                <td data-label="Sending scope">50,000 emails / month</td>
                <td data-label="Includes">Unlimited users and senders, email warmup, MCP and CLI access</td>
              </tr>
            </tbody>
          </table>
          <div className="terms">
            Monthly billing checked December 23, 2026. Prices use the currencies shown by each provider and
            exclude promotions and optional add-ons. Follow each plan link for current regional rates.
          </div>
        </section>
        <section id="faq" className="wrap split">
          <div>
            <div className="label">FAQ</div>
            <h2>Before you start</h2>
          </div>
          <div className="faq">
            <details>
              <summary>Can I use Claude or the CLI today?</summary>
              <p>
                The Claude app and Demail CLI examples are previews. The guided pilot uses an MCP-compatible
                client for setup and the Demail dashboard for launch approval.
              </p>
            </details>
            <details>
              <summary>How does warmup work?</summary>
              <p>
                At least two connected mailboxes in your workspace exchange messages at a gradually increasing
                pace. Demail tracks where they land and can hold the pace after spam placements. The
                single-mailbox pilot starts with an established sender.
              </p>
            </details>
            <details>
              <summary>Will every email land in the inbox?</summary>
              <p>
                No. A placement test shows where messages landed in the test accounts. Results can differ for
                each recipient. Use those signals and bounce reports to decide when to pause or adjust volume.
              </p>
            </details>
            <details>
              <summary>Which mailboxes can I use?</summary>
              <p>
                Demail supports Google, Microsoft and SMTP with IMAP. We’ll confirm your provider and sending
                limits before the pilot.
              </p>
            </details>
            <details>
              <summary>How does my agent connect?</summary>
              <p>
                Use an AI client that supports Model Context Protocol (MCP) with custom authorization headers.
                A workspace admin can give the agent access to the permissions it needs to prepare your
                campaign.
              </p>
            </details>
            <details>
              <summary>Who approves the campaign?</summary>
              <p>
                An authorized team member reviews the sender, recipients and email sequence in Demail before
                launch. You can pause the campaign at any time.
              </p>
            </details>
            <details>
              <summary>Do I need my own contact list?</summary>
              <p>
                Yes. Bring a small CSV with email addresses and any fields you want to use, such as first
                name. You can export your contacts from Demail.
              </p>
            </details>
            <details>
              <summary>How much does the pilot cost?</summary>
              <p>
                The proposed fee is $99 for 30 days. We confirm the final price and sending limits with you
                before signup. The pilot includes guided onboarding and a review of your campaign results.
              </p>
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
        <a href="/login">Sign in →</a>
      </footer>
      <dialog ref={dialog} aria-labelledby="dialogtitle">
        <button className="close" onClick={() => dialog.current?.close()} aria-label="Close">
          ×
        </button>
        <h2 id="dialogtitle">Request a pilot</h2>
        <p>
          Choose your provider, then copy this message into a reply to the person who shared Demail with you.
        </p>
        <label htmlFor="provider">Mailbox provider</label>
        <select
          id="provider"
          onChange={(event) => {
            setMessage(pilotMessage(event.target.value));
            setNotice("");
          }}
        >
          <option>Google Workspace</option>
          <option>Microsoft 365</option>
          <option>SMTP and IMAP</option>
          <option>another provider</option>
        </select>
        <textarea
          ref={textarea}
          value={message}
          onChange={(event) => {
            setMessage(event.target.value);
            setNotice("");
          }}
          aria-label="Pilot request message"
        ></textarea>
        <button className="btn copy" onClick={copy} disabled={!message.trim()}>
          Copy request
        </button>
        <p role="status">{notice}</p>
      </dialog>
    </div>
  );
}
