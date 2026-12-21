// Supabase Edge Function "quiz" — 쪽지시험 사진을 AI(Claude)로 읽어서 채점·분석
// 필요한 비밀값(Secrets): ANTHROPIC_API_KEY  (선택: QUIZ_MODEL)
import { createClient } from "npm:@supabase/supabase-js@2";
const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const out = (x: unknown, s = 200) => new Response(JSON.stringify(x), { status: s, headers: { ...cors, "Content-Type": "application/json" } });

const BOOK: Record<string, string> = {
  FORM: "F:ORM — 구문·어법·서술형 수업. 영역 예: 품사, 1형식~5형식, 자동사/타동사, 시제, 수 일치, 준동사(to부정사·동명사·분사), 분사구문, 관계사, 접속사, 해석, 영작(배열·조건 영작), 어법 고르기.",
  FLOW: "F:LOW — 독해 수업. 영역 예: 문장 해석, 긴 문장 짧게 줄이기, 문장 합치기, 패러프레이징, 연결사(순접: 예시·환언·인과·첨가 / 역접: 대조·대체), 주제·요지, 제목, 빈칸, 순서, 삽입, 요약문, 어휘 의미.",
};

const TOOL = {
  name: "quiz_report",
  description: "쪽지시험 채점 결과와 분석을 기록합니다.",
  input_schema: {
    type: "object",
    properties: {
      teacher_marked: { type: "boolean", description: "시험지에 선생님 채점 표시(O/X, 동그라미, 빗금, 점수)가 있으면 true" },
      items: {
        type: "array",
        description: "문항 번호 순서대로 모든 문항",
        items: {
          type: "object",
          properties: {
            n: { type: "string", description: "문항 번호 (예: 1, 2, 서1)" },
            area: { type: "string", description: "문법/독해 영역 — 2~8글자 짧게 (예: 3형식, 분사구문, 연결사)" },
            ans: { type: "string", description: "학생이 쓴 답 그대로. 못 읽으면 '(판독 불가)', 안 썼으면 '(무응답)'" },
            key: { type: "string", description: "정답 (정답지 또는 선생님 표시 기준, 모르면 빈 문자열)" },
            ok: { type: "string", enum: ["O", "△", "X"], description: "O 정답, △ 부분 정답, X 오답" },
            note: { type: "string", description: "틀린 이유 한 줄 (맞았으면 빈 문자열). 확실하지 않으면 '확인 필요'로 시작" },
          },
          required: ["n", "area", "ans", "key", "ok", "note"],
        },
      },
      good: { type: "string", description: "잘한 점 1~2문장, 해요체" },
      fix: { type: "string", description: "보완할 점 1~2문장, 해요체, 구체적인 문법·독해 포인트" },
      warn: { type: "string", description: "사진이 흐리거나 잘린 부분 등 선생님이 확인해야 할 점 (없으면 빈 문자열)" },
    },
    required: ["teacher_marked", "items", "good", "fix", "warn"],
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
    const imgs: Img[] = (Array.isArray(b.imgs) ? b.imgs : []).slice(0, 6);
    const keyImgs: Img[] = (Array.isArray(b.keyImgs) ? b.keyImgs : []).slice(0, 4);
    if (!imgs.length) return out({ error: "사진이 없어요" }, 400);
    const book = BOOK[String(b.book)] ? String(b.book) : "FORM";
    const keyText = String(b.key || "").slice(0, 4000);

    const content: unknown[] = [{ type: "text", text: "[학생 쪽지시험 사진]" }, ...imgs.map(imgBlock)];
    if (keyImgs.length) content.push({ type: "text", text: "[정답지 사진]" }, ...keyImgs.map(imgBlock));
    content.push({ type: "text", text:
`포워드 영어학원 쪽지시험입니다.
수업: ${BOOK[book]}
시험 이름: ${String(b.title || "").slice(0, 80) || "(없음)"}
${keyText ? "정답(선생님 입력):\n" + keyText : "정답이 따로 주어지지 않았습니다."}

할 일
1. 시험지의 모든 문항을 번호 순서대로 읽고, 학생이 쓴 손글씨 답을 그대로 옮기세요.
2. 채점 기준 우선순위: ① 선생님 채점 표시(O/X·동그라미·빗금·감점 표시)가 있으면 그대로 따름 ② 정답이 주어졌으면 정답과 비교 ③ 둘 다 없으면 직접 풀어서 채점하고, 확신이 없는 문항은 note를 '확인 필요'로 시작.
3. 영작·서술형은 핵심 구조가 맞고 사소한 실수(관사·철자 1곳 등)만 있으면 △, 구조가 틀리면 X.
4. 문항마다 수업 영역(area)을 짧게 붙이세요. 같은 영역은 같은 이름으로 통일하세요.
5. good/fix는 학부모님도 읽는 리포트에 들어갑니다. 짧고 구체적으로, 해요체로 쓰세요. 칭찬만 늘어놓지 말고 실제로 틀린 포인트를 짚으세요.
6. 읽을 수 없는 답을 지어내지 마세요.
quiz_report 도구로만 답하세요.` });

    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({
        model: Deno.env.get("QUIZ_MODEL") || "claude-sonnet-5-5",
        max_tokens: 6000,
        tools: [TOOL],
        tool_choice: { type: "tool", name: "quiz_report" },
        messages: [{ role: "user", content }],
      }),
    });
    const j = await r.json();
    if (!r.ok) { console.log(JSON.stringify({ op: "quiz", err: j?.error })); return out({ error: "AI 오류: " + (j?.error?.message || r.status) }, 502); }
    const t = (j.content || []).find((c: { type: string }) => c.type === "tool_use");
    if (!t) return out({ error: "AI가 결과를 못 만들었어요" }, 502);
    console.log(JSON.stringify({ op: "quiz", by: s.uid, book, n: t.input?.items?.length, usage: j.usage }));
    return out({ ok: true, r: t.input });
  } catch (e) { return out({ error: String(e) }, 500); }
});
