// Supabase Edge Function "notify" — 포워드 알림 보내기
import webpush from "npm:web-push@3.6.7";
import { createClient } from "npm:@supabase/supabase-js@2";
const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const out = (x: unknown, s = 200) => new Response(JSON.stringify(x), { status: s, headers: { ...cors, "Content-Type": "application/json" } });
async function keys() {
  let { data } = await sb.from("fw_conf").select("v").eq("k", "vapid").maybeSingle();
  if (!data) {
    await sb.from("fw_conf").insert({ k: "vapid", v: webpush.generateVAPIDKeys() });
    ({ data } = await sb.from("fw_conf").select("v").eq("k", "vapid").single());
  }
  return data!.v as { publicKey: string; privateKey: string };
}
async function who(token: string) {
  const { data } = await sb.from("fw_sess").select("role,uid").eq("token", token).maybeSingle();
  return data;
}
async function staffIds(ownerOnly = false) {
  const { data } = await sb.from("fw_rec").select("id,data").eq("col", "T").not("data", "is", null);
  return (data || []).filter((r) => !ownerOnly || r.data?.role === "owner").map((r) => r.id as string);
}
// 안 낸 숙제 알림 — 하루 세 번(오후 5시·7시·9시, 서버 예약 작업이 부름). 제출할 때까지 매일 반복돼요
// 5시: 밀린 것 + 오늘·내일 마감 / 7시·9시: 밀린 것 + 오늘 마감
const kst = (n = 0) => new Date(Date.now() + 9 * 3600e3 + n * 86400e3).toISOString().slice(0, 10);
const HW_SLOTS = ["", "19", "21"];
async function remind(slot = "") {
  if (!HW_SLOTS.includes(slot)) return { sent: 0, skip: "bad slot" };
  const d0 = kst(0), d1 = kst(1), old = kst(-14);
  const { error: dup } = await sb.from("fw_conf").insert({ k: "remind:" + d0 + (slot ? ":" + slot : ""), v: { at: new Date().toISOString() } });
  if (dup) return { sent: 0, skip: "already sent today" };
  const by: Record<string, { late: string[]; today: string[]; tmr: string[] }> = {};
  for (let from = 0; ; from += 1000) {
    const { data: rows, error } = await sb.from("fw_rec").select("data").eq("col", "tasks").not("data", "is", null)
      .in("data->>status", ["todo", "redo"]).gte("data->>date", old).lte("data->>date", slot ? d0 : d1)
      .order("id").range(from, from + 999);
    if (error) throw error;
    for (const r of rows || []) {
      const t = r.data as { sid?: string; date?: string; title?: string; status?: string; cr?: unknown; xm?: unknown };
      if (!t?.sid || !t.date) continue;
      const late = t.date < d0;
      if (late && (t.cr || (t.xm && t.status !== "redo"))) continue; // 지난 누적 복습·이벤트 숙제는 빼요
      const g = (by[t.sid] ||= { late: [], today: [], tmr: [] });
      (late ? g.late : t.date === d0 ? g.today : g.tmr).push(String(t.title || "숙제"));
    }
    if ((rows || []).length < 1000) break;
  }
  const { data: grads } = await sb.from("fw_rec").select("id").eq("col", "S").in("id", Object.keys(by)).not("data->>grad", "is", null);
  for (const g of grads || []) delete by[g.id as string];
  const sids = Object.keys(by);
  if (!sids.length) return { sent: 0, students: 0 };
  const v = await keys();
  webpush.setVapidDetails("https://forwardeng.co.kr", v.publicKey, v.privateKey);
  const { data: subs } = await sb.from("fw_push_subs").select("endpoint,uid,sub").in("uid", sids);
  const list = (a: string[]) => a.slice(0, 2).join(", ") + (a.length > 2 ? ` 외 ${a.length - 2}개` : "");
  let sent = 0;
  await Promise.all((subs || []).map(async (r) => {
    const g = by[r.uid];
    const title = g.late.length ? `🚨 아직 안 낸 숙제가 ${g.late.length + g.today.length}개 있어요!` : g.today.length ? "⏰ 오늘 마감 숙제가 있어요!" : "⏰ 내일 마감 숙제가 있어요";
    const body = [g.late.length ? "밀린 숙제: " + list(g.late) : "", g.today.length ? "오늘까지: " + list(g.today) : "", g.tmr.length ? "내일까지: " + list(g.tmr) : ""]
      .filter(Boolean).join(" · ") + " — 콩떡이가 기다려요 냥 🐾";
    try { await webpush.sendNotification(r.sub, JSON.stringify({ title, body: body.slice(0, 160), url: "/app/index.html", tag: "hw-remind" + slot })); sent++; }
    catch (e) { const c = (e as { statusCode?: number }).statusCode; if (c === 404 || c === 410) await sb.from("fw_push_subs").delete().eq("endpoint", r.endpoint); }
  }));
  console.log(JSON.stringify({ op: "remind", slot, day: d0, students: sids.length, devices: (subs || []).length, sent }));
  return { sent, students: sids.length };
}
// 단어 알림 — 하루 두 번(오후 4시·밤 8시). 오늘 해야 할 단어 숙제가 남은 학생 + 누적 복습을 켠 학생에게
async function vocaRemind(slot: string) {
  const d0 = kst(0), dd = d0.replace(/-/g, "");
  const { error: dup } = await sb.from("fw_conf").insert({ k: "voca:" + d0 + ":" + slot, v: { at: new Date().toISOString() } });
  if (dup) return { sent: 0, skip: "already sent" };
  const { data: rows } = await sb.from("fw_rec").select("id,data").eq("col", "tasks").not("data", "is", null)
    .eq("data->>kind", "voca").in("data->>status", ["todo", "redo"]).gte("data->>date", d0);
  const by: Record<string, string[]> = {};
  for (const r of rows || []) {
    const t = r.data as { sid?: string; date?: string; from?: string; title?: string };
    if (!t?.sid || (t.from || t.date || "") > d0) continue;
    (by[t.sid] ||= []).push(String(t.title || "단어 숙제"));
  }
  const { data: crs } = await sb.from("fw_rec").select("id,data").eq("col", "S").not("data", "is", null).eq("data->cr->>on", "true");
  for (const r of crs || []) {
    const s = r.data as { grad?: unknown; cr?: { b?: string[] } };
    if (s?.grad) continue;
    const ids = (s?.cr?.b || []).map((b) => "CR" + r.id + "_" + dd + "_" + b);
    if (!ids.length) continue;
    const { data: done } = await sb.from("fw_rec").select("id").eq("col", "tasks").in("id", ids).eq("data->>status", "ok");
    if ((done || []).length < ids.length && !(by[r.id] || []).some((x) => x.includes("누적 복습"))) (by[r.id] ||= []).push("🔁 누적 복습");
  }
  const { data: grads } = await sb.from("fw_rec").select("id").eq("col", "S").in("id", Object.keys(by)).not("data->>grad", "is", null);
  for (const g of grads || []) delete by[g.id as string];
  const sids = Object.keys(by);
  if (!sids.length) return { sent: 0, students: 0 };
  const v = await keys();
  webpush.setVapidDetails("https://forwardeng.co.kr", v.publicKey, v.privateKey);
  const { data: subs } = await sb.from("fw_push_subs").select("endpoint,uid,sub").in("uid", sids);
  let sent = 0;
  await Promise.all((subs || []).map(async (r) => {
    const a = by[r.uid] || [];
    const title = slot === "pm" ? "🌙 오늘 단어 아직 안 끝났어요!" : "📖 오늘 단어 외울 시간이에요!";
    const body = (a.slice(0, 2).join(", ") + (a.length > 2 ? ` 외 ${a.length - 2}개` : "")) + (slot === "pm" ? " — 자기 전에 꼭 끝내자 냥 🐾" : " — 다른 것보다 단어 먼저! 냥 🐾");
    try { await webpush.sendNotification(r.sub, JSON.stringify({ title, body: body.slice(0, 160), url: "/app/index.html", tag: "voca-remind" })); sent++; }
    catch (e) { const c = (e as { statusCode?: number }).statusCode; if (c === 404 || c === 410) await sb.from("fw_push_subs").delete().eq("endpoint", r.endpoint); }
  }));
  console.log(JSON.stringify({ op: "voca", slot, day: d0, students: sids.length, devices: (subs || []).length, sent }));
  return { sent, students: sids.length };
}
// 기상 알람 — 방학 플래너 학생이 정한 시각(기본 7:30)부터 10분마다, 오늘 기상 체크를 할 때까지 (6:00~7:50)
// 시각은 서버 시계로만 정하고 10분 칸마다 한 번만 보내서, 밖에서 여러 번 불러도 더 울리지 않아요
async function wakeAlarm() {
  const now = new Date(Date.now() + 9 * 3600e3).toISOString(), d0 = now.slice(0, 10), slot = now.slice(11, 15) + "0";
  if (slot < "06:00" || slot > "07:50") return { sent: 0, skip: "not alarm time" };
  const { error: dup } = await sb.from("fw_conf").insert({ k: "wake:" + d0 + ":" + slot, v: { at: new Date().toISOString() } });
  if (dup) return { sent: 0, skip: "already sent" };
  const { data: ss, error } = await sb.from("fw_rec").select("id,data").eq("col", "S").not("data", "is", null).eq("data->vp->>on", "1");
  if (error) throw error;
  const on = (ss || []).filter((r) => !r.data.grad && r.data.vp.f <= d0 && d0 <= r.data.vp.t).map((r) => r.id as string);
  if (!on.length) return { sent: 0, students: 0 };
  const { data: rs, error: e2 } = await sb.from("fw_rec").select("id,data").eq("col", "SD").not("data", "is", null)
    .in("id", on.flatMap((x) => ["vpset" + x, "vp" + x + "_" + d0]));
  if (e2) throw e2;
  const m = new Map((rs || []).map((r) => [r.id as string, r.data]));
  const sids = on.filter((x) => !m.get("vp" + x + "_" + d0)?.wake && String(m.get("vpset" + x)?.al || "07:30") <= slot);
  if (!sids.length) return { sent: 0, students: 0 };
  const v = await keys();
  webpush.setVapidDetails("https://forwardeng.co.kr", v.publicKey, v.privateKey);
  const { data: subs } = await sb.from("fw_push_subs").select("endpoint,uid,sub").in("uid", sids);
  const last = slot === "07:50", title = last ? "🚨 10분 남았어요! 8시까지 기상 체크" : "⏰ 일어날 시간이에요!";
  const body = last ? "지금 바로 일어나서 책상 사진을 올려요" : "일어나서 책상 사진을 찍으면 알람이 멈춰요 냥 🐾";
  let sent = 0;
  await Promise.all((subs || []).map(async (r) => {
    try { await webpush.sendNotification(r.sub, JSON.stringify({ title, body, wake: 1, tag: 'go|{"st":"vp"}|w' + slot }), { TTL: 540, urgency: "high" }); sent++; }
    catch (e) { const c = (e as { statusCode?: number }).statusCode; if (c === 404 || c === 410) await sb.from("fw_push_subs").delete().eq("endpoint", r.endpoint); }
  }));
  console.log(JSON.stringify({ op: "wake", slot, day: d0, students: sids.length, devices: (subs || []).length, sent }));
  return { sent, students: sids.length };
}
// 인강 제출 알림 — 30분마다(9:00~23:30). 인강 타이머를 1시간 넘게 켜둔 학생 + 인강을 보고 30분이 지나도 사진을 안 낸 학생에게 (밤 10시에 한 번 더)
async function lecRemind() {
  const t = Date.now(), now = new Date(t + 9 * 3600e3).toISOString(), d0 = now.slice(0, 10), slot = now.slice(11, 14) + (now.slice(14, 16) < "30" ? "00" : "30");
  if (slot < "09:00") return { sent: 0, skip: "not time" };
  const { error: dup } = await sb.from("fw_conf").insert({ k: "lec:" + d0 + ":" + slot, v: { at: new Date().toISOString() } });
  if (dup) return { sent: 0, skip: "already sent" };
  const { data: ss, error } = await sb.from("fw_rec").select("id,data").eq("col", "S").not("data", "is", null).eq("data->vp->>on", "1");
  if (error) throw error;
  const on = (ss || []).filter((r) => !r.data.grad).map((r) => r.id as string);
  if (!on.length) return { sent: 0, students: 0 };
  const { data: ls, error: e2 } = await sb.from("fw_rec").select("id,data").eq("col", "SD").not("data", "is", null).in("sid", on).eq("data->>lec", "1").eq("data->>date", d0);
  if (e2) throw e2;
  if (!(ls || []).length) return { sent: 0, students: 0 };
  const { data: ds, error: e3 } = await sb.from("fw_rec").select("id,data").eq("col", "SD").not("data", "is", null).in("id", on.map((x) => "vp" + x + "_" + d0));
  if (e3) throw e3;
  const done = new Set((ds || []).flatMap((r) => (r.data.plan || []).filter((p: { lec?: string; dn?: number }) => p.lec && p.dn).map((p: { lec?: string }) => p.lec)));
  const msg: Record<string, [string, string]> = {};
  for (const r of ls || []) {
    const x = r.data;
    if (x.del || done.has(r.id)) continue;
    if (x.end) { const m = (t - x.end) / 60e3; if ((m >= 30 && m < 60) || slot === "22:00") msg[x.sid] ||= ["📸 인강 본 것 아직 제출 안 했어요!", `${x.lt || "인강"} — 사진을 올려야 플랜이 완료돼요`]; }
    else if (!x.pz) { const m = (t - x.start - (x.pms || 0)) / 60e3; if (m >= 60 && m < 210 && m % 60 < 30) msg[x.sid] = ["🎧 인강 다 봤나요?", `${x.lt || "인강"} — 다 봤으면 타이머를 멈추고 사진을 제출해요`]; }
  }
  const sids = Object.keys(msg);
  if (!sids.length) return { sent: 0, students: 0 };
  const v = await keys();
  webpush.setVapidDetails("https://forwardeng.co.kr", v.publicKey, v.privateKey);
  const { data: subs } = await sb.from("fw_push_subs").select("endpoint,uid,sub").in("uid", sids);
  let sent = 0;
  await Promise.all((subs || []).map(async (r) => {
    try { await webpush.sendNotification(r.sub, JSON.stringify({ title: msg[r.uid][0], body: msg[r.uid][1].slice(0, 160), tag: 'go|{"st":"vp"}|l' + slot })); sent++; }
    catch (e) { const c = (e as { statusCode?: number }).statusCode; if (c === 404 || c === 410) await sb.from("fw_push_subs").delete().eq("endpoint", r.endpoint); }
  }));
  console.log(JSON.stringify({ op: "lec", slot, day: d0, students: sids.length, sent }));
  return { sent, students: sids.length };
}
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const b = await req.json();
    const v = await keys();
    if (b.op === "key") return out({ key: v.publicKey });
    let to: string[] = [];
    let title = String(b.title || "포워드 영어학원").slice(0, 60), body = String(b.body || "").slice(0, 160);
    if (b.op === "remind") return out(await remind(String(b.slot || "")));
    if (b.op === "wake") return out(await wakeAlarm());
    if (b.op === "lec") return out(await lecRemind());
    if (b.op === "voca") return out(await vocaRemind(String(b.slot || "am")));
    if (b.op === "inquiry") {
      const since = new Date(Date.now() - 3 * 60 * 1000).toISOString();
      const { count } = await sb.from("fw_rec").select("id", { count: "exact", head: true }).eq("col", "I").gt("updated_at", since);
      if (!count) return out({ sent: 0 });
      to = await staffIds(); title = "📥 새 상담 신청";
    } else {
      const s = await who(String(b.token || ""));
      if (!s) return out({ error: "auth" }, 401);
      if (b.op === "sub") {
        const sub = b.sub;
        if (!sub?.endpoint) return out({ error: "bad" }, 400);
        await sb.from("fw_push_subs").upsert({ endpoint: sub.endpoint, uid: s.uid, role: s.role, sub, at: new Date().toISOString() });
        return out({ ok: true });
      }
      if (b.op === "unsub") { await sb.from("fw_push_subs").delete().eq("endpoint", String(b.endpoint || "")); return out({ ok: true }); }
      if (b.op === "who") { if (s.role === "student" || s.role === "parent") return out({ uids: [] }); const { data } = await sb.from("fw_push_subs").select("uid"); return out({ uids: [...new Set((data || []).map((r) => r.uid))] }); }
      const want: string[] = (Array.isArray(b.to) ? b.to : []).map(String).slice(0, 200);
      if (s.role === "student" || s.role === "parent") { const st = await staffIds(); to = want.filter((x) => st.includes(x)); }
      else to = want;
    }
    to = to.filter(Boolean);
    if (!to.length) return out({ sent: 0 });
    webpush.setVapidDetails("https://forwardeng.co.kr", v.publicKey, v.privateKey);
    const { data: subs } = await sb.from("fw_push_subs").select("endpoint,sub").in("uid", to);
    let sent = 0; const fails: string[] = [];
    await Promise.all((subs || []).map(async (r) => {
      try { await webpush.sendNotification(r.sub, JSON.stringify({ title, body, url: "/app/index.html", tag: b.tag })); sent++; }
      catch (e) { const c = (e as { statusCode?: number }).statusCode; fails.push(String(c || (e as Error).message).slice(0, 60)); if (c === 404 || c === 410) await sb.from("fw_push_subs").delete().eq("endpoint", r.endpoint); }
    }));
    console.log(JSON.stringify({ op: b.op || "send", title, to: to.length, devices: (subs || []).length, sent, fails }));
    return out({ sent });
  } catch (e) { return out({ error: String(e) }, 500); }
});
