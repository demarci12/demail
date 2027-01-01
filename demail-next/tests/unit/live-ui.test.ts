// @vitest-environment jsdom
import { act, createElement as h, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { LeadMap } from "@/app/app/leads/lead-map";
import { LiveNotifications, NotificationBell } from "@/components/live-notifications";
import { UnreadThreads } from "@/components/unread-threads";
import { workflowDb } from "./workflow-db";

const api = vi.hoisted(()=>({refresh:vi.fn(),openNotification:vi.fn(),close:vi.fn()}));
vi.mock("next/navigation",()=>({useRouter:()=>api}));
vi.mock("next/link",()=>({default:"a"}));
vi.mock("@/app/app/notifications/actions",()=>api);
vi.mock("@/lib/supabase/client",()=>({createClient:()=>db.client}));
type Listener=(payload:{new:object})=>void;
const events=new Map<string,Listener>();
vi.mock("@/lib/supabase/realtime",()=>({
  openLiveChannel:(name:string,bind:(c:unknown)=>void,reconnect:()=>void)=>{
    const channel={on(_:string, config:{event:string;filter:string},fn:Listener){
      events.set(config.event+":"+config.filter,fn);
      return channel;
    }};
    bind(channel);
    events.set(name,reconnect);
    return api.close;
  },
}));
let db:ReturnType<typeof workflowDb>;
let root:Root;
const render=(element:ReactElement|null)=>act(async()=>root.render(element));
const tick=(ms:number)=>act(async()=>{await vi.advanceTimersByTimeAsync(ms);});
const emit=(event:string,row:object={})=>act(async()=>{events.get(event)!({new:row});});
const status=()=>document.querySelector('[role="status"]')?.textContent;
beforeEach(()=>{
  vi.resetAllMocks();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT",true);
  db=workflowDb();
  events.clear();
  const host=document.createElement("main");
  document.body.append(host);
  root=createRoot(host);
});
afterEach(async()=>{
  await act(async()=>root.unmount());
  document.body.replaceChildren();
  document.head.querySelectorAll('[src*="leaflet"],[href*="leaflet"]').forEach(el=>el.remove());
  delete window.L;
  history.replaceState(null,"","/");
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const row={id:"one",organization_id:"org",category:"reply",params:{name:"Ada",subject:"Hello"},count:1,link:"/app/unibox"};
const insert="INSERT:user_id=eq.user";
const update="UPDATE:user_id=eq.user";
const bells=(organizationId="org",unread=0,toasts=true)=>h(LiveNotifications,{
  userId:"user",organizationId,unread,toasts,children:h("header",null,h(NotificationBell),h(NotificationBell)),
});
test("both bells share a subscription and recount only this workspace's unread events",async()=>{
  vi.useFakeTimers();
  await render(bells());
  await emit(insert,{...row,organization_id:"other"});
  await tick(310);
  expect(db.calls).toEqual([]);
  expect(status()).toBe("");
  db.rows["HEAD:notifications"]=Array(101).fill({});
  await emit(insert,row);
  await emit(update,{...row,count:2});
  expect(status()).toContain("Hello");
  await tick(300);
  expect(db.calls).toHaveLength(1);
  expect(Object.fromEntries(db.calls[0].query)).toMatchObject({organization_id:"eq.org",user_id:"eq.user",read_at:"is.null"});
  expect([...document.querySelectorAll("header a")].map(a=>a.textContent)).toEqual([expect.stringContaining("99+"),expect.stringContaining("99+")]);
  await emit(update,{...row,id:"other",read_at:"now"});
  expect(status()).toContain("Hello");
  await emit(update,{...row,read_at:"now"});
  expect(status()).toBe("");
  await render(bells("other",4));
  expect(api.close).toHaveBeenCalledOnce();
  expect(document.querySelector("header")?.textContent).toContain("4");
  await tick(500);
  expect(db.calls).toHaveLength(1);
});

test("toasts open, dismiss and expire without marking dismissed items as read",async()=>{
  vi.useFakeTimers();
  await render(bells());
  await emit(insert,row);
  await act(async()=>document.querySelector("button")!.click());
  expect(api.openNotification).toHaveBeenCalledExactlyOnceWith("one");
  await emit(insert,{...row,params:{}});
  await act(async()=>document.querySelector<HTMLButtonElement>("button[title]")!.click());
  expect(status()).toBe("");
  await emit(insert,row);
  await tick(8000);
  expect(status()).toBe("");
  expect(api.openNotification).toHaveBeenCalledOnce();
  await render(bells("org",1,false));
  await emit(insert,row);
  expect(status()).toBe("");
});

test("avoids duplicate notifications on the current page and retains the count on reconnect failure",async()=>{
  vi.useFakeTimers();
  await render(bells("org",5));
  history.replaceState(null,"",row.link);
  await emit(insert,row);
  history.replaceState(null,"","/app/notifications");
  await emit(insert,row);
  expect(api.refresh).toHaveBeenCalledOnce();
  expect(status()).toBe("");
  db.failures.add("HEAD:notifications");
  await emit("notifications:user:org");
  await tick(300);
  expect(document.querySelector("header")?.textContent).toContain("5");
});

test("thread recount coalesces bursts, ignores failed reads and cancels pending work on switch",async()=>{
  vi.useFakeTimers();
  const threads=(organizationId:string,unread:number)=>h(UnreadThreads,{organizationId,unread});
  await render(threads("org",0));
  const key="*:organization_id=eq.org";
  db.rows["HEAD:threads"]=[{},{}];
  await emit(key);
  await emit(key);
  await tick(1000);
  expect(document.body.textContent).toBe("2");
  expect(db.calls).toHaveLength(1);
  expect(Object.fromEntries(db.calls[0].query)).toMatchObject({organization_id:"eq.org",status:"eq.open",is_unread:"eq.true"});
  db.failures.add("HEAD:threads");
  await emit(key);
  await tick(1000);
  expect(document.body.textContent).toBe("2");
  await emit(key);
  await render(threads("new",7));
  await tick(1000);
  expect(document.body.textContent).toBe("7");
  expect(db.calls).toHaveLength(2);
});

function leaflet(){
  const center={lat:47.123456,lng:19.123456};
  const map={setView:vi.fn(),fitBounds:vi.fn(),remove:vi.fn(),addLayer:vi.fn(),getCenter:()=>({...center,wrap:()=>center})};
  const marker={bindPopup:vi.fn(),remove:vi.fn(),addTo:vi.fn()};
  const circle={getBounds:()=>"bounds",addTo:vi.fn(),remove:vi.fn()};
  const L={map:vi.fn(()=>map),tileLayer:vi.fn(()=>({addTo:vi.fn()})),circle:vi.fn(()=>circle),circleMarker:vi.fn(()=>marker)};
  window.L=L;
  return {map,marker,circle,L};
}
const pins=[10,40,70].map(score=>({score,id:"a "+score,name:"<b>Company</b>",lat:1,lng:2}));
const view=()=>h(LeadMap,{center:[1,2],pins});
test("map updates score colors without moving the view and treats lead names as plain text",async()=>{
  const {map,L,marker}=leaflet();
  await render(view());
  expect(map.setView).toHaveBeenCalledWith([1,2],5);
  expect(vi.mocked(window.L!.circleMarker).mock.calls.map(([,options])=>options)).toMatchObject([
    {color:"#64748b"},{color:"#d97706"},{color:"#059669"},
  ]);
  const popup=marker.bindPopup.mock.calls[0][0] as HTMLElement;
  expect(popup.querySelector("b")).toBeNull();
  expect(popup.querySelector("strong")?.textContent).toBe("<b>Company</b>");
  expect(popup.querySelector("a")?.hash).toBe("#lead-a%2010");
  await render(h(LeadMap,{center:[1,2],pins:[]}));
  expect(L.map).toHaveBeenCalledOnce();
  expect(marker.remove).toHaveBeenCalledTimes(3);
  await render(null);
  expect(map.remove).toHaveBeenCalledOnce();
});

test("map selection uses wrapped coordinates, validates the radius and detaches listeners",async()=>{
  const {L,map}=leaflet();
  document.body.insertAdjacentHTML("beforeend",'<form id="search"><input name="place" value="Saved"><input name="radius_km" type="number" value="2"></form>');
  await render(h(LeadMap,{center:[1,2],pins:[],radiusM:500,searchFormId:"search",savedPlace:"Saved"}));
  const radius=document.querySelector<HTMLInputElement>('[name="radius_km"]')!;
  const place=document.querySelector<HTMLInputElement>('[name="place"]')!;
  radius.dispatchEvent(new Event("change"));
  expect(L.circle).toHaveBeenLastCalledWith([1,2],expect.objectContaining({radius:2000}));
  await act(async()=>document.querySelector("button")!.click());
  expect(place.value).toBe("47.12346, 19.12346");
  expect(map.fitBounds).toHaveBeenCalledTimes(3);
  for(const value of ["0","9999"]){
    radius.value=value;
    radius.dispatchEvent(new Event("change"));
  }
  await render(null);
  radius.value="1";
  place.dispatchEvent(new Event("change"));
  expect(L.circle).toHaveBeenCalledTimes(3);
});

test.each(["load","error","late","cancel-error","success"])("handles Leaflet resource lifecycle %s",async mode=>{
  await render(view());
  const script=document.querySelector<HTMLScriptElement>('script[src*="leaflet"]')!;
  expect(script.integrity).toMatch(/^sha256-/);
  const loading=status();
  if(mode==="late"||mode==="cancel-error") await render(null);
  const lib=mode==="late"||mode==="success"?leaflet():null;
  await act(async()=>{script.dispatchEvent(new Event(mode==="error"?"error":"load"));});
  if(mode==="cancel-error") expect(status()).toBeUndefined();
  else if(lib) expect(lib.L.map).toHaveBeenCalledTimes(mode==="late"?0:1);
  else expect(status()).not.toBe(loading);
});
