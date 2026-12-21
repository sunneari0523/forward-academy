// Supabase Edge Function "quiz" — 선생님이 채점한 쪽지시험 사진을 보고 학생 리포트 초안 쓰기
// 필요한 비밀값(Secrets): ANTHROPIC_API_KEY  (선택: QUIZ_MODEL)
import { createClient } from "npm:@supabase/supabase-js@2";
const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const out = (x: unknown, s = 200) => new Response(JSON.stringify(x), { status: s, headers: { ...cors, "Content-Type": "application/json" } });

const TOOL = {
  name: "quiz_report",
  description: "쪽지시험 리포트 초안을 기록합니다.",
  input_schema: {
    type: "object",
    properties: {
      score: { type: "string", description: "시험지에 적힌 점수 또는 채점 표시로 센 점수 (예: 8/10). 알 수 없으면 빈 문자열" },
      rep: { type: "string", description: "학생·학부모님이 읽을 리포트 본문" },
      warn: { type: "string", description: "사진이 흐리거나 잘려서 선생님이 확인해야 할 점. 없으면 빈 문자열" },
    },
    required: ["score", "rep", "warn"],
  },
};
type Img = { type?: string; data?: string };
const imgBlock = (x: Img) => ({ type: "image", source: { type: "base64", media_type: /png/.test(String(x.type)) ? "image/png" : "image/jpeg", data: String(x.data || "") } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const b = await req.json();
    const { data: s } = await sb.from("fw_sess").select("role,uid").eq("token", String(b.token || "")).maybeSingle();
    if (!s || s.role === "student" || s.role === "parent") return out({ error: "auth" }, 401);
    const key = Deno.env.get("ANTHROPIC_API_KEY");
    if (!key) return out({ error: "nokey" }, 400);
    const imgs: Img[] = (Array.isArray(b.imgs) ? b.imgs : []).slice(0, 8);
    if (!imgs.length) return out({ error: "사진이 없어요" }, 400);
    const prev = (Array.isArray(b.prev) ? b.prev : []).slice(0, 3).map((x: unknown) => String(x).slice(0, 800));
    const t = (x: unknown, n: number) => String(x || "").slice(0, n);

    const prompt = `포워드 영어학원 선생님이 채점한 학생 쪽지시험 사진입니다.
종류: ${t(b.kind, 40) || "(없음)"}
시험 이름: ${t(b.title, 80) || "(없음)"}
${b.score ? "선생님이 적은 점수: " + t(b.score, 20) : ""}

할 일
1. 선생님의 채점 표시(O/X, 동그라미, 빗금, 고쳐 쓴 답, 점수)를 기준으로 무엇을 맞히고 무엇을 틀렸는지 파악하세요. 채점을 다시 하지 말고 선생님 표시를 따르세요.
2. 틀린 문항이 어떤 문법·독해 포인트인지 묶어서 정리하세요 (예: 5형식 목적격보어, 분사구문, 연결사).
3. 리포트(rep)를 쓰세요.
 - 학생과 학부모님이 함께 읽어요. 해요체, 4~6문장, 짧고 구체적으로.
 - 순서: 이번 결과 한 줄 → 잘한 부분 → 틀린 포인트(문항 번호와 이유) → 다음 수업 전까지 할 것 한 가지.
 - 칭찬만 늘어놓거나 "열심히 하자" 같은 빈말은 빼세요. 이모지, 제목, 머리말, 목록 기호 없이 문장만.
 - 학생 이름은 쓰지 마세요.
4. 사진에서 읽을 수 없는 부분은 지어내지 말고 warn에 적으세요.
${prev.length ? "\n참고: 이 학생의 지난 리포트입니다. 같은 실수가 반복되면 짚어 주고, 나아진 점이 있으면 말해 주세요. 말투도 이 리포트들에 맞추세요.\n" + prev.map((p: string, i: number) => `[${i + 1}] ${p}`).join("\n") : ""}
quiz_report 도구로만 답하세요.`;

    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({
        model: Deno.env.get("QUIZ_MODEL") || "claude-sonnet-5-5",
        max_tokens: 2000,
        tools: [TOOL],
        tool_choice: { type: "tool", name: "quiz_report" },
        messages: [{ role: "user", content: [...imgs.map(imgBlock), { type: "text", text: prompt }] }],
      }),
    });
    const j = await r.json();
    if (!r.ok) { console.log(JSON.stringify({ op: "quiz", err: j?.error })); return out({ error: "AI 오류: " + (j?.error?.message || r.status) }, 502); }
    const u = (j.content || []).find((c: { type: string }) => c.type === "tool_use");
    if (!u) return out({ error: "AI가 리포트를 못 썼어요" }, 502);
    console.log(JSON.stringify({ op: "quiz", by: s.uid, imgs: imgs.length, usage: j.usage }));
    return out({ ok: true, r: u.input });
  } catch (e) { return out({ error: String(e) }, 500); }
});
