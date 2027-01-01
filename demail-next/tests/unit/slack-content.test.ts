import { expect, test } from "vitest";
import { translator } from "@/lib/i18n";
import { checkSlackUrl, SLACK_EVENTS } from "@/lib/slack/events";
import { escapeSlack, slackMessage, testMessage } from "@/lib/slack/message";

const base="https://app.example.org";
const t=translator("en");
test("allows only canonical Slack hooks without embedded credentials or query parameters",()=>{
  const url="https://hooks.slack.com/services/Test/Example/Fake";
  expect(checkSlackUrl(url)).toBe(url);
  for(const candidate of [url+"?q=1",url+"#section","http://hooks.slack.com","https://example.org",
    "https://user@hooks.slack.com","https://user:pass@hooks.slack.com","https://hooks.slack.com/other","invalid"])
    expect(checkSlackUrl(candidate)).toBeNull();
});

test("disables previews and neutralizes user-supplied mentions, links and markup",()=>{
  expect(escapeSlack("<!here> & *demo* _a_")).toBe("&lt;!here&gt; &amp; ∗demo∗ ˍaˍ");
  for(const event of [...SLACK_EVENTS,"unsupported"]){
    const params={name:"<!here>",subject:"<@user>",form:"<@user>",email:"a@example.org",value:5,currency:"USD",starts_at:123};
    const msg=slackMessage(t,"en",base,{event,params,link:"/app"});
    expect(msg).toMatchObject({unfurl_media:false,unfurl_links:false});
    expect(JSON.stringify(msg)).not.toMatch(/<!here>|<@user>/);
    expect(JSON.stringify(msg)).toContain(base+"/app|");
    if(event==="meeting") expect(JSON.stringify(msg)).toContain("<!date^123");
  }
  expect(JSON.stringify(testMessage(t,base))).toContain("/app/settings/slack");
});

test("handles localized dates, currency fallbacks and different mailbox warnings",()=>{
  const render=(event:string,params:Record<string,string|number>|null)=>JSON.stringify(
    slackMessage(translator("hu"),"hu",base,{event,params,link:"/app"}));
  expect(render("meeting",null)).toContain("UTC");
  expect(render("deal",{value:200})).not.toEqual(render("deal",null));
  expect(new Set(["blocklist","health","paused","other"].map(kind=>render("mailbox",{kind,domain:"example.org"}))).size).toBe(4);
});
